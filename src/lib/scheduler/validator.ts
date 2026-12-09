import type { CheckSummary, Issue, ProblemInput, ScheduledItem, ValidationReport } from "./types";
import { DAY_NAMES_TH } from "./types";
import { fmtTime, overlaps, splitBlocks } from "./util";
import { fillPlan } from "./model";
import { roomFits, teacherQualified } from "./model";

/**
 * Independent hard-constraint validator. It does NOT reuse solver internals: it works on plain
 * items (section, teacher, room, day, start, end) so it can also audit schedules loaded from the DB
 * or edited by hand. Any violation => the schedule must not be published.
 */
export function validateSchedule(input: ProblemInput, items: ScheduledItem[]): ValidationReport {
  const st = input.settings;
  const violations: Issue[] = [];
  const checks = new Map<string, CheckSummary>();
  const LABELS: Record<string, string> = {
    TEACHER_CONFLICT: "ครูสอนซ้อนเวลา",
    ROOM_CONFLICT: "ห้องเรียนถูกใช้ซ้อนเวลา",
    GROUP_CONFLICT: "กลุ่มเรียนมีวิชาชนกัน",
    STUDENT_CONFLICT: "นักเรียนรายบุคคลมีวิชาชนกัน",
    HOURS: "จำนวนชั่วโมงครบตามรายวิชา",
    ROOM_CAPACITY: "ความจุห้องเพียงพอ",
    ROOM_SUITABILITY: "ประเภท/อุปกรณ์ห้องเหมาะสม",
    TEACHER_QUALIFIED: "ครูมีคุณสมบัติสอนวิชา",
    TEACHER_UNAVAILABLE: "ไม่จัดในเวลาที่ครูไม่สะดวก",
    BLOCKED_TIME: "ไม่จัดในเวลาห้าม/พัก",
    ACTIVITY_WINDOW: "กิจกรรมเสริมหลักสูตร พุธ 14:00–16:00",
    CONSECUTIVE: "วิชาปฏิบัติเรียนต่อเนื่อง",
    SAME_TEACHER: "ครูคนเดิมตลอดรายวิชา",
    TEACHER_MAX_HOURS: "ชั่วโมงสอนไม่เกินสูงสุด",
    TRAVEL_TIME: "เวลาเดินระหว่างอาคารเพียงพอ",
    MUST_FILL: "คาบก่อนกิจกรรม (พุธ 13:00–14:00) ต้องมีเรียน",
  };
  const check = (code: string, failed: boolean) => {
    if (!checks.has(code)) checks.set(code, { code, label: LABELS[code] ?? code, checked: 0, failed: 0 });
    const c = checks.get(code)!;
    c.checked++;
    if (failed) c.failed++;
  };
  Object.keys(LABELS).forEach((k) => checks.set(k, { code: k, label: LABELS[k], checked: 0, failed: 0 }));
  const push = (code: string, message: string, suggestion?: string, refs?: Issue["refs"]) => violations.push({ code, severity: "error", message, suggestion, refs });

  const sections = new Map(input.sections.map((s) => [s.id, s]));
  const fill = fillPlan(input);
  const subjects = new Map(input.subjects.map((s) => [s.id, s]));
  const teachers = new Map(input.teachers.map((t) => [t.id, t]));
  const rooms = new Map(input.rooms.map((r) => [r.id, r]));
  const groups = new Map(input.groups.map((g) => [g.id, g]));
  const buildings = new Map(input.buildings.map((b) => [b.id, b]));
  const studentsOfGroup = new Map<string, Set<string>>();
  for (const s of input.students) if (s.groupId) (studentsOfGroup.get(s.groupId) ?? studentsOfGroup.set(s.groupId, new Set()).get(s.groupId)!).add(s.id);
  const enrolled = new Map<string, Set<string>>();
  for (const e of input.enrollments) (enrolled.get(e.sectionId) ?? enrolled.set(e.sectionId, new Set()).get(e.sectionId)!).add(e.studentId);

  const when = (it: { day: number; start: number; end: number }) => `วัน${DAY_NAMES_TH[it.day]} ${fmtTime(it.start)}–${fmtTime(it.end)}`;
  const secLabel = (sid: string) => {
    const s = sections.get(sid);
    const sub = s && subjects.get(s.subjectId);
    const g = s?.groupId ? groups.get(s.groupId) : null;
    return `${sub?.code ?? "?"} ${sub?.name ?? ""}${g ? ` (${g.code})` : ""}`;
  };

  // include out-of-scope fixed items for clash detection
  type Any = { sectionId: string; teacherId: string | null; roomId: string | null; day: number; start: number; end: number; groupId: string | null; students: Set<string>; fixed: boolean };
  const all: Any[] = items.map((it) => {
    const s = sections.get(it.sectionId);
    const stu = new Set<string>([...(s?.groupId ? studentsOfGroup.get(s.groupId) ?? [] : []), ...(enrolled.get(it.sectionId) ?? [])]);
    return { sectionId: it.sectionId, teacherId: it.teacherId, roomId: it.roomId, day: it.day, start: it.start, end: it.end, groupId: s?.groupId ?? null, students: stu, fixed: false };
  });
  for (const f of input.fixed) {
    const stu = new Set<string>([...(f.groupId ? studentsOfGroup.get(f.groupId) ?? [] : []), ...f.studentIds]);
    all.push({ sectionId: f.sectionId, teacherId: f.teacherId, roomId: f.roomId, day: f.day, start: f.start, end: f.end, groupId: f.groupId, students: stu, fixed: true });
  }

  // ---- pairwise clashes (sorted sweep per day) ----
  const byDay = new Map<number, Any[]>();
  for (const a of all) (byDay.get(a.day) ?? byDay.set(a.day, []).get(a.day)!).push(a);
  let pairChecks = 0;
  for (const [, list] of byDay) {
    list.sort((a, b) => a.start - b.start);
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let j = i + 1; j < list.length && list[j].start < a.end; j++) {
        const b = list[j];
        if (a.fixed && b.fixed) continue;
        if (!overlaps(a.start, a.end, b.start, b.end)) continue;
        pairChecks++;
        if (a.teacherId && a.teacherId === b.teacherId) {
          check("TEACHER_CONFLICT", true);
          push("TEACHER_CONFLICT", `ครู ${teachers.get(a.teacherId)?.name ?? a.teacherId} สอนซ้อนกัน: ${secLabel(a.sectionId)} และ ${secLabel(b.sectionId)} ${when(a)}`, "ย้ายคาบใดคาบหนึ่งหรือเปลี่ยนครู");
        }
        if (a.roomId && a.roomId === b.roomId) {
          check("ROOM_CONFLICT", true);
          push("ROOM_CONFLICT", `ห้อง ${rooms.get(a.roomId)?.code ?? a.roomId} ถูกใช้ซ้อนกัน: ${secLabel(a.sectionId)} และ ${secLabel(b.sectionId)} ${when(a)}`, "ย้ายห้องหรือเวลา");
        }
        if (a.groupId && a.groupId === b.groupId) {
          check("GROUP_CONFLICT", true);
          push("GROUP_CONFLICT", `กลุ่ม ${groups.get(a.groupId)?.code} เรียนสองวิชาพร้อมกัน: ${secLabel(a.sectionId)} และ ${secLabel(b.sectionId)} ${when(a)}`);
        } else if (a.sectionId === b.sectionId) {
          check("GROUP_CONFLICT", true);
          push("GROUP_CONFLICT", `${secLabel(a.sectionId)} มีคาบซ้อนกันเอง ${when(a)}`);
        } else {
          let shared = 0;
          for (const s of a.students) if (b.students.has(s)) shared++;
          if (shared) {
            check("STUDENT_CONFLICT", true);
            push("STUDENT_CONFLICT", `นักเรียน ${shared} คน มีวิชาชนกัน: ${secLabel(a.sectionId)} และ ${secLabel(b.sectionId)} ${when(a)}`);
          }
        }
      }
    }
  }
  const nonClash = Math.max(items.length, pairChecks);
  for (const k of ["TEACHER_CONFLICT", "ROOM_CONFLICT", "GROUP_CONFLICT", "STUDENT_CONFLICT"]) checks.get(k)!.checked += nonClash;

  // ---- per item checks ----
  const slotsByDay = new Map<number, typeof input.slots>();
  for (const s of input.slots) (slotsByDay.get(s.day) ?? slotsByDay.set(s.day, []).get(s.day)!).push(s);
  for (const l of slotsByDay.values()) l.sort((a, b) => a.start - b.start);

  for (const it of items) {
    const sec = sections.get(it.sectionId);
    const sub = sec && subjects.get(sec.subjectId);
    if (!sec || !sub) continue;
    const group = sec.groupId ? groups.get(sec.groupId) : undefined;
    const size = sec.size && sec.size > 0 ? sec.size : Math.max(group?.size ?? 0, enrolled.get(sec.id)?.size ?? 0);
    const label = `${secLabel(sec.id)} ${when(it)}`;
    // room
    if (it.roomId) {
      const r = rooms.get(it.roomId);
      const capFail = !r || r.capacity < size;
      check("ROOM_CAPACITY", capFail);
      if (capFail) push("ROOM_CAPACITY", `${label}: ห้อง ${r?.code ?? "?"} จุ ${r?.capacity ?? 0} คน ไม่พอสำหรับ ${size} คน`, "เปลี่ยนเป็นห้องที่ใหญ่ขึ้น");
      if (!sec.roomId) {
        const suitFail = !r || !roomFits({ ...r, capacity: Number.MAX_SAFE_INTEGER }, sub, 0);
        check("ROOM_SUITABILITY", suitFail);
        if (suitFail) push("ROOM_SUITABILITY", `${label}: ห้อง ${r?.code ?? "?"} ไม่ตรงประเภท/อุปกรณ์/รายการห้องที่วิชากำหนด`);
      }
    } else if (sub.requiresRoom && !sec.roomId) {
      check("ROOM_SUITABILITY", true);
      push("ROOM_SUITABILITY", `${label}: ยังไม่ได้กำหนดห้อง`);
    }
    // teacher
    const t = it.teacherId ? teachers.get(it.teacherId) : undefined;
    const qFail = !t || !teacherQualified(t, sub.id, group?.planCode ?? null) || !t.active;
    check("TEACHER_QUALIFIED", qFail);
    if (qFail) push("TEACHER_QUALIFIED", `${label}: ครู ${t?.name ?? "(ไม่มี)"} ไม่มีคุณสมบัติ/ไม่อยู่ในสถานะสอน`);
    if (t) {
      const bad = t.unavailable.find((w) => w.day === it.day && overlaps(w.start, w.end, it.start, it.end));
      check("TEACHER_UNAVAILABLE", !!bad);
      if (bad) push("TEACHER_UNAVAILABLE", `${label}: ครู ${t.name} แจ้งไม่สะดวก ${fmtTime(bad.start)}–${fmtTime(bad.end)}`, "ย้ายคาบไปช่วงที่ครูสะดวก");
    }
    // school time / blocked periods: [start,end] must be covered by usable contiguous slots
    const activity = sub.learningType === "activity";
    const daySlots = slotsByDay.get(it.day) ?? [];
    let cursor = it.start;
    let blocked = false;
    for (const s of daySlots) {
      if (s.end <= cursor || s.start >= it.end) continue;
      const usable = s.kind === "teach" || (activity && s.kind === "special");
      if (!usable) {
        blocked = true;
        break;
      }
      if (s.start > cursor + st.passingMinutes) break;
      cursor = Math.max(cursor, s.end);
    }
    if (cursor < it.end) blocked = true;
    check("BLOCKED_TIME", blocked);
    if (blocked) push("BLOCKED_TIME", `${label}: อยู่นอกคาบเรียน หรือคร่อมช่วงพัก/ช่วงเวลาห้ามจัด`);
    // Wednesday activity window
    if (activity) {
      const bad = it.day !== st.activity.day || it.start < st.activity.start || it.end > st.activity.end;
      check("ACTIVITY_WINDOW", bad);
      if (bad) push("ACTIVITY_WINDOW", `${label}: วิชากิจกรรมเสริมหลักสูตรต้องอยู่วัน${DAY_NAMES_TH[st.activity.day]} ${fmtTime(st.activity.start)}–${fmtTime(st.activity.end)} เท่านั้น`, "ย้ายไปวันพุธ 14:00–16:00");
    } else if (st.activity.reserveForAll && it.day === st.activity.day && overlaps(it.start, it.end, st.activity.start, st.activity.end)) {
      check("ACTIVITY_WINDOW", true);
      push("ACTIVITY_WINDOW", `${label}: ช่วงวันพุธ 14:00–16:00 สงวนไว้สำหรับกิจกรรมเสริมหลักสูตร`);
    }
  }

  // ---- per section checks ----
  const bySection = new Map<string, ScheduledItem[]>();
  for (const it of items) (bySection.get(it.sectionId) ?? bySection.set(it.sectionId, []).get(it.sectionId)!).push(it);
  for (const sec of input.sections) {
    const sub = subjects.get(sec.subjectId);
    if (!sub) continue;
    const list = bySection.get(sec.id) ?? [];
    const minutes = list.reduce((a, x) => a + (x.end - x.start), 0);
    const need = Math.round(sub.hoursPerWeek * 60);
    const hFail = minutes < need;
    check("HOURS", hFail);
    if (hFail) push("HOURS", `${secLabel(sec.id)}: จัดได้ ${(minutes / 60).toFixed(1)} จาก ${sub.hoursPerWeek} ชั่วโมง/สัปดาห์`, "ตรวจสอบสาเหตุที่จัดไม่ได้ในรายงาน");
    const teachersUsed = new Set(list.map((x) => x.teacherId));
    const sameFail = teachersUsed.size > 1;
    check("SAME_TEACHER", sameFail);
    if (sameFail) push("SAME_TEACHER", `${secLabel(sec.id)}: มีครูหลายคนในรายวิชาเดียวกัน`);
    const consecutive = sub.requiresConsecutive;
    if (consecutive && list.length) {
      const expected = splitBlocks(sub.hoursPerWeek, { requiresConsecutive: true, minConsecutive: sub.minConsecutiveHours, preferredConsecutive: sub.preferredConsecutiveHours, sessionsPerWeek: sub.sessionsPerWeek, hoursPerSession: sub.hoursPerSession, activity: false });
      const minBlock = Math.min(sub.minConsecutiveHours || 1, ...expected) * 60;
      // a section split for a must-fill window may have exactly one separate theory piece of the window's length
      let allowShort = fill.blocks.has(sec.id) ? 1 : 0;
      for (const x of [...list].sort((a, b) => a.end - a.start - (b.end - b.start))) {
        let fail = x.end - x.start < minBlock - 1;
        if (fail && allowShort > 0 && Math.abs(x.end - x.start - fill.fillLen) < 1) {
          allowShort--;
          fail = false;
        }
        check("CONSECUTIVE", fail);
        if (fail) push("CONSECUTIVE", `${secLabel(sec.id)} ${when(x)}: ต้องเรียนต่อเนื่องอย่างน้อย ${minBlock / 60} ชั่วโมงต่อครั้ง`);
      }
    }
  }

  // ---- must-fill windows: every group with classes has a class covering the window ----
  for (const w of st.mustFill ?? []) {
    const groupIds = new Set(input.sections.map((x) => x.groupId).filter((x): x is string => !!x));
    for (const gid of groupIds) {
      const ok = all.some((a) => a.groupId === gid && a.day === w.day && a.start <= w.start && a.end >= w.end);
      check("MUST_FILL", !ok);
      if (!ok) push("MUST_FILL", `กลุ่ม ${groups.get(gid)?.code ?? gid}: วัน${DAY_NAMES_TH[w.day]} ${fmtTime(w.start)}–${fmtTime(w.end)} ต้องมีคาบเรียน (ห้ามว่างก่อนคาบกิจกรรม)`, "ย้ายวิชาทฤษฎี 1 ชั่วโมงของกลุ่มนี้มาลงช่วงนี้", { groupId: gid });
    }
  }

  // ---- teacher max hours ----
  const load = new Map<string, number>();
  const seen = new Set<string>();
  for (const it of items) {
    if (!it.teacherId || seen.has(it.sectionId)) continue;
    seen.add(it.sectionId);
    const sec = sections.get(it.sectionId);
    const sub = sec && subjects.get(sec.subjectId);
    load.set(it.teacherId, (load.get(it.teacherId) ?? 0) + (sub?.hoursPerWeek ?? 0));
  }
  const seenF = new Set<string>();
  for (const f of input.fixed) {
    if (!f.teacherId || seenF.has(f.sectionId)) continue;
    seenF.add(f.sectionId);
    load.set(f.teacherId, (load.get(f.teacherId) ?? 0) + f.hours);
  }
  for (const [tid, h] of load) {
    const t = teachers.get(tid);
    if (!t) continue;
    const fail = h > t.maxHours + 1e-9;
    check("TEACHER_MAX_HOURS", fail);
    if (fail) push("TEACHER_MAX_HOURS", `ครู ${t.name}: ${h} ชม./สัปดาห์ เกินสูงสุด ${t.maxHours} ชม.`, "ย้ายกลุ่มการสอนให้ครูท่านอื่น");
  }

  // ---- travel time between buildings ----
  if (st.travelHard) {
    const audienceKey = (a: Any) => (a.groupId ? ["g:" + a.groupId] : [...a.students].map((s) => "s:" + s));
    const timeline = new Map<string, Any[]>();
    for (const a of all) for (const k of audienceKey(a)) (timeline.get(k + "|" + a.day) ?? timeline.set(k + "|" + a.day, []).get(k + "|" + a.day)!).push(a);
    for (const [, list] of timeline) {
      list.sort((x, y) => x.start - y.start);
      for (let i = 1; i < list.length; i++) {
        const a = list[i - 1];
        const b = list[i];
        const ra = a.roomId ? rooms.get(a.roomId) : null;
        const rb = b.roomId ? rooms.get(b.roomId) : null;
        const ba = ra?.buildingId ? buildings.get(ra.buildingId) : null;
        const bb = rb?.buildingId ? buildings.get(rb.buildingId) : null;
        if (!ba || !bb || ba.id === bb.id) continue;
        const gap = b.start - a.end;
        if (gap > 60) continue;
        const walk = Math.ceil(Math.hypot(ba.x - bb.x, ba.y - bb.y) / Math.max(1, st.walkSpeed));
        const fail = walk > gap + st.passingMinutes;
        check("TRAVEL_TIME", fail);
        if (fail) push("TRAVEL_TIME", `${secLabel(a.sectionId)} → ${secLabel(b.sectionId)}: ต้องเดินจาก ${ba.name} ไป ${bb.name} ${walk} นาที แต่มีเวลา ${gap + st.passingMinutes} นาที`);
      }
    }
  }

  return { violations, checks: [...checks.values()], hardViolations: violations.length };
}
