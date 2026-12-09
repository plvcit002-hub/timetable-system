import type { Model } from "./model";
import type { State } from "./state";
import type { Metrics, Scores, Weights } from "./types";

export interface Keys {
  gd: Set<number>; // group*8+day : gaps/overload + building transitions
  res: Set<number>; // meeting : room fit + time-of-day
  sec: Set<number>; // section : same-day repeats
  td: Set<number>; // teacher*8+day : daily overload
  dept: Set<string>;
}

export const emptyKeys = (): Keys => ({ gd: new Set(), res: new Set(), sec: new Set(), td: new Set(), dept: new Set() });

type Vals = { gd: Map<number, [number, number, number]>; res: Map<number, [number, number]>; sec: Map<number, number>; td: Map<number, number>; dept: Map<string, number> };

/**
 * Soft-constraint penalty bookkeeping with incremental (delta) evaluation.
 * Score_k = 100 * max(0, 1 - P_k / N_k); cost = Σ w_k * P_k / N_k.
 */
/** search cost of one unfilled must-fill window: far above any soft-score difference */
const FILL_COST = 1000;

export class Penalty {
  m: Model;
  st: State;
  w: Weights;
  N: Record<keyof Weights, number>;
  P: Record<keyof Weights, number> = { workload: 0, gap: 0, building: 0, resource: 0, distribution: 0 };
  /** hard "must fill" windows left empty (kept out of the soft scores; weighted heavily in the search cost) */
  fill = 0;
  cache: Vals = { gd: new Map(), res: new Map(), sec: new Map(), td: new Map(), dept: new Map() };
  eligible: Map<string, number[]>; // dept -> teachers taking part
  /** per group: hours a teaching day should at least have (avoids days with only one short class, e.g. only the Wednesday activity) */
  minDaily: number[];

  constructor(m: Model, st: State, w: Weights) {
    this.m = m;
    this.st = st;
    this.w = w;
    const real = m.sections.filter((s) => !s.isFixed);
    const totalHours = real.reduce((a, s) => a + s.hours, 0) || 1;
    const groupHours = real.filter((s) => s.groupIdx >= 0).reduce((a, s) => a + s.hours, 0) || 1;
    const pairs = m.groupMeetings.reduce((a, l) => a + Math.max(1, l.length - m.days.length), 0) || 1;
    const nMeet = real.reduce((a, s) => a + s.meetings.length, 0) || 1;
    this.N = { workload: totalHours * 0.4, gap: groupHours * 0.35, building: pairs * 1.5, resource: totalHours * 0.7, distribution: nMeet * 0.5 };
    const days = Math.max(1, m.days.length);
    const want = m.input.settings.minDailyHoursGroup ?? 4;
    this.minDaily = m.groupMeetings.map((list) => Math.min(want, list.reduce((a, mi) => a + m.meetings[mi].minutes, 0) / 60 / days));
    const elig = new Set<number>();
    m.sections.forEach((s) => {
      if (!s.isFixed) s.candidateTeachers.forEach((t) => elig.add(t));
    });
    m.teacherFixedLoad.forEach((h, t) => h > 0 && elig.add(t));
    this.eligible = new Map();
    for (const t of [...elig].sort((a, b) => a - b)) {
      const d = m.teacherDept[t];
      if (!this.eligible.has(d)) this.eligible.set(d, []);
      this.eligible.get(d)!.push(t);
    }
  }

  allKeys(): Keys {
    const k = emptyKeys();
    this.m.groups.forEach((_, g) => this.m.days.forEach((d) => k.gd.add(g * 8 + d)));
    this.m.meetings.forEach((mt, i) => !mt.fixed && k.res.add(i));
    this.m.sections.forEach((s, i) => !s.isFixed && k.sec.add(i));
    this.m.teachers.forEach((_, t) => this.m.days.forEach((d) => k.td.add(t * 8 + d)));
    for (const d of this.eligible.keys()) k.dept.add(d);
    return k;
  }

  initAll() {
    this.cache = { gd: new Map(), res: new Map(), sec: new Map(), td: new Map(), dept: new Map() };
    this.P = { workload: 0, gap: 0, building: 0, resource: 0, distribution: 0 };
    this.fill = 0;
    const v = this.compute(this.allKeys());
    this.commit(v);
  }

  cost(P: Record<keyof Weights, number> & { fill?: number } = { ...this.P, fill: this.fill }) {
    let c = 0;
    for (const k of ["workload", "gap", "building", "resource", "distribution"] as (keyof Weights)[]) c += (this.w[k] * P[k]) / this.N[k];
    return c + FILL_COST * (P.fill ?? 0);
  }

  /** compute fresh values for keys (does not store) */
  compute(keys: Keys): Vals {
    const v: Vals = { gd: new Map(), res: new Map(), sec: new Map(), td: new Map(), dept: new Map() };
    for (const k of keys.gd) v.gd.set(k, this.groupDay(Math.floor(k / 8), k % 8));
    for (const k of keys.res) v.res.set(k, this.meetingRes(k));
    for (const k of keys.sec) v.sec.set(k, this.sectionDist(k));
    for (const k of keys.td) v.td.set(k, this.teacherDay(Math.floor(k / 8), k % 8));
    for (const k of keys.dept) v.dept.set(k, this.deptWork(k));
    return v;
  }

  /** P totals if `v` replaced current cached values */
  deltaP(v: Vals) {
    const P = { ...this.P, fill: this.fill };
    for (const [k, [g, b, f]] of v.gd) {
      const o = this.cache.gd.get(k) ?? [0, 0, 0];
      P.gap += g - o[0];
      P.building += b - o[1];
      P.fill += f - o[2];
    }
    for (const [k, [r, t]] of v.res) {
      const o = this.cache.res.get(k) ?? [0, 0];
      P.resource += r - o[0];
      P.distribution += t - o[1];
    }
    for (const [k, x] of v.sec) P.distribution += x - (this.cache.sec.get(k) ?? 0);
    for (const [k, x] of v.td) P.distribution += x - (this.cache.td.get(k) ?? 0);
    for (const [k, x] of v.dept) P.workload += x - (this.cache.dept.get(k) ?? 0);
    return P;
  }

  commit(v: Vals) {
    const { fill, ...P } = this.deltaP(v);
    this.P = P;
    this.fill = fill;
    for (const [k, x] of v.gd) this.cache.gd.set(k, x);
    for (const [k, x] of v.res) this.cache.res.set(k, x);
    for (const [k, x] of v.sec) this.cache.sec.set(k, x);
    for (const [k, x] of v.td) this.cache.td.set(k, x);
    for (const [k, x] of v.dept) this.cache.dept.set(k, x);
  }

  // ---------------- components ----------------
  groupDayMeetings(g: number, day: number) {
    const st = this.st;
    const list: { mi: number; start: number; end: number; slots: number[] }[] = [];
    for (const mi of this.m.groupMeetings[g]) {
      const o = st.option(mi);
      if (o && o.day === day) list.push({ mi, start: o.start, end: o.end, slots: o.slots });
    }
    return list.sort((a, b) => a.start - b.start);
  }

  /** required windows on this day not covered by any class of the group */
  missingFill(g: number, day: number, list: { start: number; end: number }[]) {
    if (!this.m.groupMeetings[g]?.length) return 0;
    let miss = 0;
    for (const w of this.m.input.settings.mustFill ?? []) if (w.day === day && !list.some((x) => x.start <= w.start && x.end >= w.end)) miss++;
    return miss;
  }
  groupDay(g: number, day: number): [number, number, number] {
    const list = this.groupDayMeetings(g, day);
    if (list.length === 0) return [0, 0, this.missingFill(g, day, list)];
    const set = this.m.input.settings;
    let gapMin = 0;
    let total = 0;
    let bld = 0;
    const daySlots = this.m.slotsByDay.get(day) ?? [];
    for (let i = 0; i < list.length; i++) {
      total += list[i].end - list[i].start;
      if (i > 0) {
        const a = list[i - 1];
        const b = list[i];
        for (const s of daySlots) if (s.kind === "teach" && s.start >= a.end && s.end <= b.start) gapMin += s.end - s.start;
        const ba = this.st.building(a.mi);
        const bb = this.st.building(b.mi);
        if (ba >= 0 && bb >= 0 && ba !== bb) bld += 1 + this.m.walk[ba][bb] / 10;
      }
    }
    const over = Math.max(0, total - set.maxDailyHoursGroup * 60) / 60;
    // light day: a day that has classes but fewer hours than the group's daily minimum (e.g. Wednesday with only the activity)
    const light = Math.max(0, (this.minDaily[g] ?? 0) - total / 60);
    return [gapMin / 60 + 2 * over + 1.5 * light, bld, this.missingFill(g, day, list)];
  }

  meetingRes(mi: number): [number, number] {
    const o = this.st.option(mi);
    if (!o) return [0, 0];
    const mt = this.m.meetings[mi];
    const sec = this.m.sections[mt.section];
    const h = mt.minutes / 60;
    let res = 0;
    const r = this.st.room[mi];
    if (r >= 0) {
      const room = this.m.rooms[r];
      // waste relative to the smallest suitable room (0 when the tightest room is used)
      const minCap = sec.candidateRooms.length ? this.m.rooms[sec.candidateRooms[0]].capacity : room.capacity;
      res = (1 - Math.min(1, Math.max(minCap, sec.size) / Math.max(1, room.capacity))) * h;
      if (sec.subject.learningType === "theory" && !sec.subject.requiredRoomType && room.roomType !== "theory") res += 0.5 * h;
    }
    const set = this.m.input.settings;
    const outside = Math.max(0, set.preferredStart - o.start) + Math.max(0, o.end - set.preferredEnd);
    return [res, outside / 60];
  }

  sectionDist(si: number): number {
    const days = new Map<number, number>();
    for (const mi of this.m.sections[si].meetings) {
      const o = this.st.option(mi);
      if (o) days.set(o.day, (days.get(o.day) ?? 0) + 1);
    }
    let p = 0;
    for (const c of days.values()) if (c > 1) p += c - 1;
    return p;
  }

  teacherDay(t: number, day: number): number {
    let min = 0;
    for (const si of this.st.teacherSections[t]) {
      for (const mi of this.m.sections[si].meetings) {
        const o = this.st.option(mi);
        if (o && o.day === day) min += o.end - o.start;
      }
    }
    return Math.max(0, min / 60 - this.m.input.settings.maxDailyHoursTeacher);
  }

  deptWork(d: string): number {
    const ts = this.eligible.get(d) ?? [];
    if (!ts.length) return 0;
    let load = 0;
    let target = 0;
    for (const t of ts) {
      load += this.st.load[t];
      target += this.target(t);
    }
    const k = target > 0 ? load / target : 0;
    let p = 0;
    for (const t of ts) {
      const L = this.st.load[t];
      const T = this.m.teachers[t];
      p += Math.abs(L - this.target(t) * k);
      p += 2 * Math.max(0, T.minHours - L);
      p += 3 * Math.max(0, L - T.maxHours);
    }
    return p;
  }

  target(t: number) {
    const T = this.m.teachers[t];
    return T.targetHours > 0 ? T.targetHours : T.maxHours > 0 ? (T.minHours + T.maxHours) / 2 : 1;
  }

  // ---------------- reporting ----------------
  scores(): Scores {
    const s = (k: keyof Weights) => Math.round(1000 * Math.max(0, 1 - this.P[k] / this.N[k])) / 10;
    const sc = { workload: s("workload"), gap: s("gap"), building: s("building"), resource: s("resource"), distribution: s("distribution"), overall: 0 };
    const tw = Object.values(this.w).reduce((a, b) => a + b, 0) || 1;
    sc.overall = Math.round((10 * (this.w.workload * sc.workload + this.w.gap * sc.gap + this.w.building * sc.building + this.w.resource * sc.resource + this.w.distribution * sc.distribution)) / tw) / 10;
    return sc;
  }

  metrics(): Metrics {
    let gapH = 0;
    let trans = 0;
    let walk = 0;
    let days = 0;
    this.m.groups.forEach((_, g) => {
      for (const d of this.m.days) {
        const list = this.groupDayMeetings(g, d);
        if (list.length) days++;
        const daySlots = this.m.slotsByDay.get(d) ?? [];
        for (let i = 1; i < list.length; i++) {
          for (const s of daySlots) if (s.kind === "teach" && s.start >= list[i - 1].end && s.end <= list[i].start) gapH += (s.end - s.start) / 60;
          const a = this.st.building(list[i - 1].mi);
          const b = this.st.building(list[i].mi);
          if (a >= 0 && b >= 0 && a !== b) {
            trans++;
            walk += this.m.walk[a][b];
          }
        }
      }
    });
    let fit = 0;
    let n = 0;
    this.m.meetings.forEach((mt, mi) => {
      const r = this.st.room[mi];
      if (mt.fixed || r < 0) return;
      fit += Math.min(1, this.m.sections[mt.section].size / Math.max(1, this.m.rooms[r].capacity));
      // avgRoomFit = seats used / seats offered
      n++;
    });
    let rep = 0;
    for (const [, v] of this.cache.sec) rep += v;
    let over = 0;
    for (const [, v] of this.cache.td) if (v > 0) over++;
    return { totalGapHours: Math.round(gapH * 10) / 10, buildingTransitions: trans, totalWalkMinutes: walk, avgRoomFit: n ? Math.round((1000 * fit) / n) / 10 : 0, sameDayRepeats: rep, teacherOverloadDays: over, groupDaysWithClasses: days };
  }
}
