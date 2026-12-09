import { buildModel, type Model, type TimeOption } from "./model";
import { State } from "./state";
import { Penalty, emptyKeys, type Keys } from "./penalty";
import { createRng, type Rng, fmtTime } from "./util";
import { validateSchedule } from "./validator";
import type { CandidateResult, Issue, ProblemInput, ProgressFn, ScheduledItem, TeacherLoad } from "./types";
import { DAY_NAMES_TH } from "./types";

export interface GenerateResult {
  ok: boolean;
  precheck: Issue[];
  candidates: CandidateResult[];
  bestIndex: number;
  reason: string;
  summary: { sections: number; meetings: number; teachers: number; rooms: number; groups: number; slots: number; fixedItems: number };
}

/**
 * Hybrid CSP + metaheuristic solver:
 *  1. Static pre-check (domains, capacities, special windows)
 *  2. Workload-balanced teacher assignment (greedy, most-constrained first)
 *  3. Iterative forward search with conflict-directed repair (min-conflicts) to satisfy all hard constraints
 *  4. Simulated annealing on weighted soft constraints, moves never break hard constraints
 *  5. Independent validator re-checks every hard constraint on the output
 * Deterministic for a given seed and input (iteration-based budgets).
 */
export function generate(input: ProblemInput, onProgress: ProgressFn = () => {}): GenerateResult {
  onProgress({ stage: "analyze", percent: 2, message: "กำลังวิเคราะห์ข้อมูล" });
  const model = buildModel(input);
  const real = model.sections.filter((s) => !s.isFixed);
  const summary = {
    sections: real.length,
    meetings: real.reduce((a, s) => a + s.meetings.length, 0),
    teachers: model.teachers.length,
    rooms: model.rooms.length,
    groups: model.groups.length,
    slots: model.slots.filter((s) => s.kind === "teach").length,
    fixedItems: model.sections.length - real.length,
  };
  onProgress({ stage: "precheck", percent: 5, message: "กำลังตรวจสอบข้อจำกัด" });
  const errors = model.issues.filter((i) => i.severity === "error");
  if (errors.length) {
    onProgress({ stage: "failed", percent: 100, message: `พบข้อผิดพลาดของข้อมูล ${errors.length} รายการ ต้องแก้ไขก่อนจัดตาราง` });
    return { ok: false, precheck: model.issues, candidates: [], bestIndex: -1, reason: "ข้อมูลไม่ผ่านการตรวจสอบเบื้องต้น", summary };
  }
  if (summary.meetings === 0) {
    onProgress({ stage: "failed", percent: 100, message: "ไม่มีกลุ่มการสอนในขอบเขตที่เลือก" });
    return { ok: false, precheck: [{ code: "EMPTY", severity: "error", message: "ไม่มีกลุ่มการสอน (รายวิชา–กลุ่มเรียน) ตามตัวกรองที่เลือก", suggestion: "ปรับตัวกรอง หรือเพิ่มข้อมูลกลุ่มการสอนในภาคเรียนนี้" }], candidates: [], bestIndex: -1, reason: "ไม่มีข้อมูล", summary };
  }

  const n = Math.max(1, Math.min(10, input.settings.candidates || 1));
  const started = Date.now();
  const candidates: CandidateResult[] = [];
  for (let c = 0; c < n; c++) {
    const seed = (input.settings.seed + c * 7919) >>> 0;
    const remaining = input.settings.timeLimitMs - (Date.now() - started);
    const budget = Math.max(2000, remaining / (n - c));
    const span = 90 / n;
    const base = 5 + c * span;
    const prog = (stage: Parameters<ProgressFn>[0]["stage"], frac: number, message: string) =>
      onProgress({ stage, percent: Math.min(97, Math.round(base + frac * span)), message: n > 1 ? `ตัวเลือกที่ ${c + 1}/${n}: ${message}` : message, candidate: c + 1 });
    candidates.push(solveCandidate(buildModel(input), c + 1, seed, budget, prog));
  }
  onProgress({ stage: "score", percent: 98, message: "กำลังประเมินคะแนนและเปรียบเทียบตัวเลือก" });
  let best = 0;
  candidates.forEach((r, i) => {
    const b = candidates[best];
    const key = (x: CandidateResult) => [x.feasible ? 0 : 1, x.validation.hardViolations + x.unplaced.length, -x.scores.overall];
    const [a1, a2, a3] = key(r);
    const [b1, b2, b3] = key(b);
    if (a1 < b1 || (a1 === b1 && (a2 < b2 || (a2 === b2 && a3 < b3)))) best = i;
  });
  const bc = candidates[best];
  const reason = bc.feasible
    ? `เลือกตัวเลือกที่ ${bc.candidateNo} (seed ${bc.seed}) เพราะไม่มีการละเมิดข้อบังคับ และได้คะแนนคุณภาพรวมสูงสุด ${bc.scores.overall} คะแนน` +
      (candidates.length > 1 ? ` จาก ${candidates.length} ตัวเลือก (${candidates.map((x) => `#${x.candidateNo}: ${x.feasible ? x.scores.overall : "ไม่ผ่าน"}`).join(", ")})` : "")
    : `ไม่พบตารางที่ผ่านข้อบังคับครบทุกข้อ ตัวเลือกที่ดีที่สุดยังจัดไม่ได้ ${bc.unplaced.length} คาบ และมีการละเมิด ${bc.validation.hardViolations} รายการ`;
  const ok = candidates.some((x) => x.feasible);
  onProgress({ stage: ok ? "done" : "failed", percent: 100, message: ok ? "ประมวลผลสำเร็จ" : "ไม่สามารถหาตารางที่เป็นไปได้ โปรดดูสาเหตุและคำแนะนำ" });
  return { ok, precheck: model.issues, candidates, bestIndex: best, reason, summary };
}

type Prog = (stage: Parameters<ProgressFn>[0]["stage"], frac: number, message: string) => void;

function solveCandidate(m: Model, candidateNo: number, seed: number, budgetMs: number, prog: Prog): CandidateResult {
  const t0 = Date.now();
  const rng = createRng(seed);
  const set = m.input.settings;
  const st = new State(m);
  // fixed (out-of-scope) items first
  m.meetings.forEach((mt) => {
    if (!mt.fixed) return;
    if (mt.fixed.teacher >= 0) st.setTeacher(mt.section, mt.fixed.teacher);
    st.assign(mt.idx, 0, mt.fixed.room);
  });
  prog("balance", 0.02, "กำลังปรับสมดุลภาระงานครู (มอบหมายครู)");
  const workloadBefore = naiveLoads(m);
  assignTeachers(m, st, rng);
  const pen = new Penalty(m, st, set.weights);
  pen.initAll();

  prog("search", 0.05, "กำลังค้นหาตารางที่เหมาะสม (จัดคาบตามข้อบังคับ)");
  const cIter = construct(m, st, pen, rng, t0, budgetMs * 0.5, (f) => prog("search", 0.05 + f * 0.35, "กำลังค้นหาตารางที่เหมาะสม (จัดคาบตามข้อบังคับ)"));
  pen.initAll();

  prog("balance", 0.42, "กำลังปรับปรุงคุณภาพตาราง (ลดคาบว่าง ลดการเปลี่ยนอาคาร ปรับสมดุลภาระงาน)");
  const sa = anneal(m, st, pen, rng, t0, budgetMs, (f) => prog("balance", 0.42 + f * 0.48, "กำลังปรับปรุงคุณภาพตาราง (ลดคาบว่าง ลดการเปลี่ยนอาคาร ปรับสมดุลภาระงาน)"));
  pen.initAll();
  if (pen.fill > 0) {
    repairFill(m, st, pen);
    pen.initAll();
  }

  prog("verify", 0.93, "กำลังตรวจสอบการซ้อนทับ (ตรวจสอบอิสระ)");
  const items: ScheduledItem[] = [];
  const unplaced: Issue[] = [];
  m.meetings.forEach((mt, mi) => {
    if (mt.fixed) return;
    const sec = m.sections[mt.section];
    const o = st.option(mi);
    const ti = st.teacher[mt.section];
    if (!o) {
      unplaced.push(diagnose(m, st, mi));
      return;
    }
    items.push({
      sectionId: sec.src.id,
      meetingNo: mt.no,
      teacherId: ti >= 0 ? m.teachers[ti].id : null,
      roomId: st.room[mi] >= 0 ? m.rooms[st.room[mi]].id : null,
      day: o.day,
      start: o.start,
      end: o.end,
      slotIds: o.slots.map((s) => m.slots[s].id),
    });
  });
  const validation = validateSchedule(m.input, items);
  prog("score", 0.98, "กำลังประเมินคะแนน");
  const teacherAssignment: Record<string, string | null> = {};
  m.sections.forEach((s, si) => {
    if (!s.isFixed) teacherAssignment[s.src.id] = st.teacher[si] >= 0 ? m.teachers[st.teacher[si]].id : null;
  });
  const workloadAfter: TeacherLoad[] = m.teachers.map((t, i) => ({ teacherId: t.id, code: t.code, name: t.name, departmentId: t.departmentId, hours: st.load[i], minHours: t.minHours, maxHours: t.maxHours, targetHours: t.targetHours }));
  const elapsed = Date.now() - t0;
  return {
    candidateNo,
    seed,
    items,
    teacherAssignment,
    unplaced,
    scores: pen.scores(),
    metrics: pen.metrics(),
    workloadBefore,
    workloadAfter,
    validation,
    feasible: unplaced.length === 0 && validation.hardViolations === 0,
    stats: { constructionIterations: cIter.iterations, saIterations: sa.iterations, timeMs: elapsed, stoppedByTime: cIter.stoppedByTime || sa.stoppedByTime },
  };
}

/** Loads under a naive assignment (fixed teacher or the first listed qualified teacher). */
function naiveLoads(m: Model): TeacherLoad[] {
  // "fill-first": each section goes to the first listed qualified teacher who still has capacity
  const load = m.teachers.map((_, i) => m.teacherFixedLoad[i]);
  for (const s of m.sections) {
    if (s.isFixed) continue;
    let t = s.fixedTeacher;
    if (t < 0) t = s.candidateTeachers.find((c) => load[c] + s.hours <= m.teachers[c].maxHours) ?? s.candidateTeachers[0] ?? -1;
    if (t >= 0) load[t] += s.hours;
  }
  return m.teachers.map((t, i) => ({ teacherId: t.id, code: t.code, name: t.name, departmentId: t.departmentId, hours: load[i], minHours: t.minHours, maxHours: t.maxHours, targetHours: t.targetHours }));
}

function targetOf(m: Model, t: number) {
  const T = m.teachers[t];
  return T.targetHours > 0 ? T.targetHours : T.maxHours > 0 ? (T.minHours + T.maxHours) / 2 : 1;
}

/** Greedy balanced assignment: most constrained sections first, teacher with lowest projected load/target ratio. */
function assignTeachers(m: Model, st: State, rng: Rng) {
  const order = m.sections
    .filter((s) => !s.isFixed)
    .map((s) => ({ s, r: rng.next() }))
    .sort((a, b) => a.s.candidateTeachers.length - b.s.candidateTeachers.length || b.s.hours - a.s.hours || a.r - b.r)
    .map((x) => x.s);
  for (const s of order) {
    if (s.fixedTeacher >= 0) {
      st.setTeacher(s.idx, s.fixedTeacher);
      continue;
    }
    let best = -1;
    let bestScore = Infinity;
    for (const t of s.candidateTeachers) {
      const T = m.teachers[t];
      const after = st.load[t] + s.hours;
      const over = Math.max(0, after - T.maxHours);
      const pref = T.preferences?.[s.subject.id] ?? 3;
      const deptPenalty = T.departmentId === s.subject.departmentId ? 0 : 0.15;
      const score = over * 100 + after / targetOf(m, t) + deptPenalty + (5 - pref) * 0.03 + rng.next() * 1e-3;
      if (score < bestScore) {
        bestScore = score;
        best = t;
      }
    }
    if (best >= 0) st.setTeacher(s.idx, best);
  }
}

function keysForMeeting(m: Model, st: State, mi: number, k: Keys = emptyKeys()) {
  const mt = m.meetings[mi];
  const sec = m.sections[mt.section];
  const o = st.option(mi);
  k.res.add(mi);
  k.sec.add(mt.section);
  if (o) {
    if (sec.groupIdx >= 0) k.gd.add(sec.groupIdx * 8 + o.day);
    const t = st.teacher[mt.section];
    if (t >= 0) k.td.add(t * 8 + o.day);
  }
  return k;
}

/** Choose a free room for option o; prefer the building of neighbouring classes of the same audience. */
function pickRoom(m: Model, st: State, mi: number, o: TimeOption, rng: Rng | null, prefer?: number): number | null {
  const sec = m.sections[m.meetings[mi].section];
  if (!sec.subject.requiresRoom) return -1;
  const S = st.S;
  const free: number[] = [];
  for (const r of sec.candidateRooms) {
    let ok = true;
    for (const s of o.slots) {
      const occ = st.roomAt[r * S + s];
      if (occ >= 0 && occ !== mi) {
        ok = false;
        break;
      }
    }
    if (ok) free.push(r);
  }
  if (!free.length) return null;
  const want = new Set<number>();
  if (prefer != null && prefer >= 0) want.add(prefer);
  for (const nb of st.neighbours(mi, o)) {
    if (m.adjacency[sec.idx * m.nSec + m.meetings[nb.mi].section]) {
      const b = st.building(nb.mi);
      if (b >= 0) want.add(b);
    }
  }
  if (want.size === 0 && sec.groupIdx >= 0) {
    // building used most by the group so far
    const cnt = new Map<number, number>();
    for (const x of m.groupMeetings[sec.groupIdx]) {
      const b = st.building(x);
      if (b >= 0) cnt.set(b, (cnt.get(b) ?? 0) + 1);
    }
    let bb = -1;
    let bc = 0;
    for (const [b, c] of cnt) if (c > bc) (bb = b), (bc = c);
    if (bb >= 0) want.add(bb);
  }
  const inWant = free.filter((r) => want.has(m.roomBuilding[r]));
  const pool = inWant.length ? inWant : free;
  // smallest adequate room first; small random choice among the first two for diversity
  if (rng && pool.length > 1 && rng.next() < 0.15) return pool[1];
  return pool[0];
}

function construct(m: Model, st: State, pen: Penalty, rng: Rng, t0: number, budgetMs: number, report: (f: number) => void) {
  const set = m.input.settings;
  const todo = m.meetings.filter((mt) => !mt.fixed);
  const total = todo.length;
  const prio = new Float64Array(m.meetings.length);
  for (const mt of todo) {
    const sec = m.sections[mt.section];
    const dom = Math.max(1, mt.options.length) * Math.max(1, sec.candidateRooms.length || 1) * Math.max(1, sec.candidateTeachers.length);
    prio[mt.idx] = (sec.activity ? 1e6 : 0) + mt.minutes * 10 + 1e5 / dom + rng.next();
  }
  const unassigned = new Set(todo.map((mt) => mt.idx));
  const conflictCount = new Int32Array(m.meetings.length);
  const maxIter = total * 40 + 2000;
  let it = 0;
  let stoppedByTime = false;
  let bestLeft = Infinity;
  let bestSnap = st.snapshot();
  while (unassigned.size && it < maxIter) {
    it++;
    if ((it & 63) === 0) {
      if (Date.now() - t0 > budgetMs) {
        stoppedByTime = true;
        break;
      }
      report(1 - unassigned.size / total);
    }
    let mi = -1;
    let bp = -Infinity;
    for (const x of unassigned) if (prio[x] > bp) (bp = prio[x]), (mi = x);
    const mt = m.meetings[mi];
    const sec = m.sections[mt.section];
    let placed = placeBest(m, st, pen, mi, rng);
    if (!placed && sec.fixedTeacher < 0 && sec.candidateTeachers.length > 1) placed = tryOtherTeacher(m, st, pen, mi, rng);
    if (placed) {
      unassigned.delete(mi);
    } else {
      // conflict-directed repair: choose placement that displaces the fewest (least-troublesome) meetings
      const ti = st.teacher[mt.section];
      let best: { o: number; r: number; c: number[]; score: number } | null = null;
      for (let oi = 0; oi < mt.options.length; oi++) {
        const o = mt.options[oi];
        const roomList = sec.subject.requiresRoom ? sec.candidateRooms.slice(0, 10) : [-1];
        for (const r of roomList) {
          const c = st.conflicts(mi, o, r, ti, set.travelHard);
          if (!c) continue;
          let score = rng.next() * 0.5;
          for (const x of c) score += 1 + conflictCount[x] * 0.5 + (m.sections[m.meetings[x].section].activity ? 50 : 0);
          if (!best || score < best.score) best = { o: oi, r, c, score };
        }
      }
      if (!best) {
        prio[mi] = -1e9; // statically impossible; give up on it
        unassigned.delete(mi);
        continue;
      }
      for (const x of best.c) {
        st.unassign(x);
        unassigned.add(x);
        conflictCount[x]++;
      }
      st.assign(mi, best.o, best.r);
      unassigned.delete(mi);
      prio[mi] += 1000;
    }
    const left = unassigned.size;
    if (left < bestLeft) {
      bestLeft = left;
      bestSnap = st.snapshot();
    }
  }
  // keep the most complete assignment found
  let assignedNow = 0;
  for (const mt of todo) if (st.opt[mt.idx] >= 0) assignedNow++;
  if (total - assignedNow > bestLeft) st.restore(bestSnap);
  report(1);
  return { iterations: it, stoppedByTime };
}

/** place meeting at the feasible option with the lowest soft-cost delta. */
function placeBest(m: Model, st: State, pen: Penalty, mi: number, rng: Rng): boolean {
  const mt = m.meetings[mi];
  const ti = st.teacher[mt.section];
  const set = m.input.settings;
  let best: { oi: number; r: number; cost: number } | null = null;
  const base = pen.cost();
  for (let oi = 0; oi < mt.options.length; oi++) {
    const o = mt.options[oi];
    const r = pickRoom(m, st, mi, o, null);
    if (r === null) continue;
    const c = st.conflicts(mi, o, r, ti, set.travelHard);
    if (!c || c.length) continue;
    st.assign(mi, oi, r);
    const keys = keysForMeeting(m, st, mi);
    const cost = pen.cost(pen.deltaP(pen.compute(keys))) - base + rng.next() * 0.02;
    st.unassign(mi);
    if (!best || cost < best.cost) best = { oi, r, cost };
  }
  if (!best) return false;
  st.assign(mi, best.oi, best.r);
  pen.commit(pen.compute(keysForMeeting(m, st, mi)));
  return true;
}

function teacherFitsSection(m: Model, st: State, si: number, t2: number, ignore: number): boolean {
  const sec = m.sections[si];
  const T = m.teachers[t2];
  if (st.load[t2] + sec.hours > T.maxHours + 1e-9) return false;
  for (const mi of sec.meetings) {
    if (mi === ignore) continue;
    const o = st.option(mi);
    if (!o) continue;
    for (const s of o.slots) {
      if (m.teacherBlocked[t2 * st.S + s]) return false;
      const occ = st.teacherAt[t2 * st.S + s];
      if (occ >= 0 && occ !== mi) return false;
    }
  }
  return true;
}

function tryOtherTeacher(m: Model, st: State, pen: Penalty, mi: number, rng: Rng): boolean {
  const si = m.meetings[mi].section;
  const sec = m.sections[si];
  const cur = st.teacher[si];
  const cands = sec.candidateTeachers.filter((t) => t !== cur).sort((a, b) => st.load[a] / targetOf(m, a) - st.load[b] / targetOf(m, b));
  for (const t2 of cands) {
    if (!teacherFitsSection(m, st, si, t2, mi)) continue;
    st.setTeacher(si, t2);
    if (placeBest(m, st, pen, mi, rng)) {
      pen.initAll();
      return true;
    }
    st.setTeacher(si, cur);
  }
  return false;
}

/** Last resort for must-fill windows still empty after annealing: move a short class of that group into the window
 *  (trying every room, and every qualified teacher of the section if its own teacher is busy). */
function repairFill(m: Model, st: State, pen: Penalty) {
  const set = m.input.settings;
  /** does meeting x currently fill a must-fill window for its own group? */
  const coversWindow = (x: number) => {
    const o = st.option(x);
    return !!o && m.sections[m.meetings[x].section].groupIdx >= 0 && (set.mustFill ?? []).some((w) => o.day === w.day && o.start <= w.start && o.end >= w.end);
  };
  for (const w of set.mustFill ?? []) {
    m.groups.forEach((_, g) => {
      const has = m.groupMeetings[g].some((mi) => {
        const o = st.option(mi);
        return o && o.day === w.day && o.start <= w.start && o.end >= w.end;
      });
      if (has || !m.groupMeetings[g].length) return;
      for (const mi of m.groupMeetings[g]) {
        const mt = m.meetings[mi];
        const sec = m.sections[mt.section];
        if (sec.activity || mt.minutes > w.end - w.start) continue;
        const oi = mt.options.findIndex((o) => o.day === w.day && o.start <= w.start && o.end >= w.end);
        if (oi < 0) continue;
        const o = mt.options[oi];
        const oldO = st.opt[mi];
        const oldR = st.room[mi];
        const oldT = st.teacher[mt.section];
        st.unassign(mi);
        const teachers = [oldT, ...(sec.fixedTeacher >= 0 ? [] : sec.candidateTeachers.filter((t) => t !== oldT))];
        let done = false;
        for (const t of teachers) {
          if (t !== oldT) {
            if (!teacherFitsSection(m, st, mt.section, t, mi)) continue;
            st.setTeacher(mt.section, t);
          }
          const rooms = sec.candidateRooms.length ? sec.candidateRooms : [-1];
          for (const r of rooms) {
            const c = st.conflicts(mi, o, r, t, set.travelHard);
            if (c && !c.length) {
              st.assign(mi, oi, r);
              done = true;
              break;
            }
          }
          // re-room: classes in the way that themselves fill a window may move to another free room at the same time
          for (const r of done ? [] : rooms) {
            const c = st.conflicts(mi, o, r, t, set.travelHard);
            if (!c || !c.length || c.length > 2) continue;
            const snap = st.snapshot();
            let ok = true;
            for (const x of c) {
              const xo = st.opt[x];
              const xt = st.teacher[m.meetings[x].section];
              const xs = m.sections[m.meetings[x].section];
              const xr = st.room[x];
              st.unassign(x);
              const alt = (xs.candidateRooms.length ? xs.candidateRooms : []).find((r2) => r2 !== r && r2 !== xr && (() => {
                const cc = st.conflicts(x, m.meetings[x].options[xo], r2, xt, set.travelHard);
                return !!cc && !cc.length;
              })());
              if (alt === undefined) {
                ok = false;
                break;
              }
              st.assign(x, xo, alt);
            }
            const c2 = ok ? st.conflicts(mi, o, r, t, set.travelHard) : null;
            if (ok && c2 && !c2.length) {
              st.assign(mi, oi, r);
              done = true;
              break;
            }
            st.restore(snap);
          }
          // bump: move the classes in the way somewhere else, then take the window
          for (const r of done ? [] : rooms) {
            const c = st.conflicts(mi, o, r, t, set.travelHard);
            if (!c || !c.length || c.length > 3 || c.some((x) => m.sections[m.meetings[x].section].activity || coversWindow(x))) continue;
            const snap = st.snapshot();
            for (const x of c) st.unassign(x);
            const c2 = st.conflicts(mi, o, r, t, set.travelHard);
            if (c2 && !c2.length) {
              st.assign(mi, oi, r);
              pen.initAll();
              if (c.every((x) => placeBest(m, st, pen, x, createRng(x + 1)))) {
                done = true;
                break;
              }
            }
            st.restore(snap);
            pen.initAll();
          }
          if (done) break;
          if (t !== oldT) st.setTeacher(mt.section, oldT);
        }
        if (done) return;
        if (oldO >= 0) st.assign(mi, oldO, oldR);
      }
    });
  }
  pen.initAll();
}

function anneal(m: Model, st: State, pen: Penalty, rng: Rng, t0: number, budgetMs: number, report: (f: number) => void) {
  const set = m.input.settings;
  const movable = m.meetings.filter((mt) => !mt.fixed && st.opt[mt.idx] >= 0).map((mt) => mt.idx);
  const multiTeacher = m.sections.filter((s) => !s.isFixed && s.fixedTeacher < 0 && s.candidateTeachers.length > 1).map((s) => s.idx);
  if (!movable.length) return { iterations: 0, stoppedByTime: false };
  const N = set.iterations > 0 ? set.iterations : Math.min(1_500_000, Math.max(100_000, movable.length * 1500));
  const T0 = 0.5;
  const Tend = 0.002;
  let cur = pen.cost();
  let bestCost = cur;
  let bestSnap = st.snapshot();
  let stoppedByTime = false;
  let it = 0;
  const groupByLen = new Map<string, number[]>();
  for (const mi of movable) {
    const sec = m.sections[m.meetings[mi].section];
    if (sec.groupIdx < 0 || sec.activity) continue;
    const k = `${sec.groupIdx}|${m.meetings[mi].minutes}`;
    if (!groupByLen.has(k)) groupByLen.set(k, []);
    groupByLen.get(k)!.push(mi);
  }
  const swapPools = [...groupByLen.values()].filter((l) => l.length > 1);

  const accept = (delta: number, T: number) => delta <= 0 || rng.next() < Math.exp(-delta / T);

  for (it = 0; it < N; it++) {
    if ((it & 1023) === 0) {
      if (Date.now() - t0 > budgetMs) {
        stoppedByTime = true;
        break;
      }
      report(it / N);
    }
    const T = T0 * Math.pow(Tend / T0, it / N);
    const r = rng.next();
    if (r < 0.6 || (r >= 0.85 && !multiTeacher.length) || (r >= 0.75 && r < 0.85 && !swapPools.length)) {
      // move meeting to a new time (+room)
      const mi = rng.pick(movable);
      const mt = m.meetings[mi];
      if (mt.options.length < 2) continue;
      const oi = rng.int(mt.options.length);
      if (oi === st.opt[mi]) continue;
      const o = mt.options[oi];
      const oldO = st.opt[mi];
      const oldR = st.room[mi];
      const ti = st.teacher[mt.section];
      const keys = keysForMeeting(m, st, mi);
      st.unassign(mi);
      const room = pickRoom(m, st, mi, o, rng, oldR >= 0 ? m.roomBuilding[oldR] : -1);
      const c = room === null ? null : st.conflicts(mi, o, room, ti, set.travelHard);
      if (room === null || !c || c.length) {
        st.assign(mi, oldO, oldR);
        continue;
      }
      st.assign(mi, oi, room);
      keysForMeeting(m, st, mi, keys);
      const v = pen.compute(keys);
      const nc = pen.cost(pen.deltaP(v));
      if (accept(nc - cur, T)) {
        pen.commit(v);
        cur = nc;
      } else {
        st.assign(mi, oldO, oldR);
      }
    } else if (r < 0.75) {
      // change room only
      const mi = rng.pick(movable);
      const mt = m.meetings[mi];
      const sec = m.sections[mt.section];
      if (sec.candidateRooms.length < 2 || st.room[mi] < 0) continue;
      const nr = rng.pick(sec.candidateRooms);
      const oldR = st.room[mi];
      if (nr === oldR) continue;
      const oldO = st.opt[mi];
      const o = st.option(mi)!;
      const c = st.conflicts(mi, o, nr, st.teacher[mt.section], set.travelHard);
      if (!c || c.length) continue;
      const keys = keysForMeeting(m, st, mi);
      st.assign(mi, oldO, nr);
      const v = pen.compute(keys);
      const nc = pen.cost(pen.deltaP(v));
      if (accept(nc - cur, T)) {
        pen.commit(v);
        cur = nc;
      } else st.assign(mi, oldO, oldR);
    } else if (r < 0.85) {
      // swap two same-length meetings of one group
      const pool = rng.pick(swapPools);
      const a = rng.pick(pool);
      const b = rng.pick(pool);
      if (a === b) continue;
      const oa = st.opt[a], ra = st.room[a], ob = st.opt[b], rb = st.room[b];
      const ma = m.meetings[a], mb = m.meetings[b];
      const optA = st.option(a)!, optB = st.option(b)!;
      // option indices are shared only if meetings share the same option list (same minutes & type)
      if (ma.options !== mb.options) continue;
      const keys = keysForMeeting(m, st, a);
      keysForMeeting(m, st, b, keys);
      st.unassign(a);
      st.unassign(b);
      const rA = pickRoom(m, st, a, optB, null, ra >= 0 ? m.roomBuilding[ra] : -1);
      let ok = rA !== null;
      let c = ok ? st.conflicts(a, optB, rA!, st.teacher[ma.section], set.travelHard) : null;
      if (ok && c && c.length === 0) {
        st.assign(a, ob, rA!);
        const rB = pickRoom(m, st, b, optA, null, rb >= 0 ? m.roomBuilding[rb] : -1);
        c = rB === null ? null : st.conflicts(b, optA, rB, st.teacher[mb.section], set.travelHard);
        if (rB !== null && c && c.length === 0) {
          st.assign(b, oa, rB);
        } else ok = false;
      } else ok = false;
      if (!ok) {
        st.unassign(a);
        st.unassign(b);
        st.assign(a, oa, ra);
        st.assign(b, ob, rb);
        continue;
      }
      keysForMeeting(m, st, a, keys);
      keysForMeeting(m, st, b, keys);
      const v = pen.compute(keys);
      const nc = pen.cost(pen.deltaP(v));
      if (accept(nc - cur, T)) {
        pen.commit(v);
        cur = nc;
      } else {
        st.unassign(a);
        st.unassign(b);
        st.assign(a, oa, ra);
        st.assign(b, ob, rb);
      }
    } else {
      // reassign teacher of a section (workload balance)
      const si = rng.pick(multiTeacher);
      const sec = m.sections[si];
      const cur_t = st.teacher[si];
      const t2 = rng.pick(sec.candidateTeachers);
      if (t2 === cur_t) continue;
      if (sec.meetings.some((mi) => st.opt[mi] < 0)) continue;
      if (!teacherFitsSection(m, st, si, t2, -1)) continue;
      const keys = emptyKeys();
      const addTeacherKeys = (t: number) => {
        if (t < 0) return;
        for (const d of m.days) keys.td.add(t * 8 + d);
        keys.dept.add(m.teacherDept[t]);
      };
      addTeacherKeys(cur_t);
      addTeacherKeys(t2);
      st.setTeacher(si, t2);
      const v = pen.compute(keys);
      const nc = pen.cost(pen.deltaP(v));
      if (accept(nc - cur, T)) {
        pen.commit(v);
        cur = nc;
      } else st.setTeacher(si, cur_t);
    }
    if (cur < bestCost - 1e-9) {
      bestCost = cur;
      bestSnap = st.snapshot();
    }
  }
  st.restore(bestSnap);
  return { iterations: it, stoppedByTime };
}

function diagnose(m: Model, st: State, mi: number): Issue {
  const mt = m.meetings[mi];
  const sec = m.sections[mt.section];
  const g = sec.groupIdx >= 0 ? m.groups[sec.groupIdx] : null;
  const label = `${sec.subject.code} ${sec.subject.name}${g ? ` กลุ่ม ${g.code}` : ""} ครั้งที่ ${mt.no} (${mt.minutes / 60} ชม.)`;
  const ti = st.teacher[mt.section];
  const reasons: string[] = [];
  if (!mt.options.length) reasons.push("ไม่มีช่วงเวลาต่อเนื่องที่ยาวพอ");
  if (sec.subject.requiresRoom && !sec.candidateRooms.length) reasons.push("ไม่มีห้องที่ตรงเงื่อนไข");
  if (ti >= 0) {
    const blocked = mt.options.filter((o) => o.slots.some((s) => m.teacherBlocked[ti * st.S + s])).length;
    if (mt.options.length && blocked === mt.options.length) reasons.push(`ครู ${m.teachers[ti].name} ไม่สะดวกสอนทุกช่วงเวลาที่เป็นไปได้`);
    else if (blocked) reasons.push(`ครู ${m.teachers[ti].name} ไม่สะดวก ${blocked} จาก ${mt.options.length} ช่วงเวลา`);
  } else reasons.push("ไม่มีครูผู้สอนที่ว่าง/มีคุณสมบัติ");
  if (!reasons.length || reasons.every((r) => r.includes("จาก"))) reasons.push("ทุกช่วงเวลาที่เหลือชนกับคาบของครู ห้อง หรือกลุ่มเรียนเดียวกัน");
  const day = DAY_NAMES_TH;
  void day;
  void fmtTime;
  return {
    code: "UNSCHEDULED",
    severity: "error",
    message: `จัดไม่ได้: ${label} — ${reasons.join("; ")}`,
    suggestion: "เพิ่มครูที่สอนวิชานี้ได้ ลดเวลาที่ครูไม่สะดวก เพิ่มห้องที่เหมาะสม หรือลดชั่วโมงเรียนของกลุ่ม",
    refs: { sectionId: sec.src.id, meetingNo: mt.no },
  };
}
