import type { ProblemInput, SlotIn, Issue, SubjectIn, RoomIn, TeacherIn, SectionIn, GroupIn } from "./types";
import { splitBlocks, overlaps, fmtTime } from "./util";
import { DAY_NAMES_TH } from "./types";

/** Internal, index-based model built once per run. */
export interface Slot extends SlotIn {
  idx: number;
}

export interface TimeOption {
  day: number;
  slots: number[]; // slot indices
  start: number;
  end: number;
}

export interface Section {
  idx: number;
  src: SectionIn;
  subject: SubjectIn;
  groupIdx: number; // -1 when no group
  hours: number;
  size: number;
  activity: boolean;
  candidateTeachers: number[]; // teacher indices
  fixedTeacher: number; // -1 = not fixed
  candidateRooms: number[]; // room indices, best first
  meetings: number[]; // meeting indices
  isFixed: boolean; // pseudo section from out-of-scope occupancy
}

export interface Meeting {
  idx: number;
  section: number;
  no: number;
  minutes: number;
  options: TimeOption[];
  fixed?: { option: TimeOption; room: number; teacher: number };
}

export interface Model {
  input: ProblemInput;
  slots: Slot[];
  slotsByDay: Map<number, Slot[]>;
  days: number[];
  rooms: RoomIn[];
  roomBuilding: number[]; // building index per room (-1)
  teachers: TeacherIn[];
  groups: GroupIn[];
  sections: Section[];
  meetings: Meeting[];
  adjacency: Uint8Array; // sections x sections audience overlap
  nSec: number;
  teacherBlocked: Uint8Array; // T x S
  activityWindowSlot: Uint8Array; // S
  walk: number[][]; // building x building minutes
  teacherFixedLoad: number[]; // hours from out-of-scope items
  teacherDept: string[];
  issues: Issue[];
  groupMeetings: number[][];
}

const TH = (d: number) => DAY_NAMES_TH[d] ?? `วัน ${d}`;

export function buildModel(input: ProblemInput): Model {
  const issues: Issue[] = [];
  const st = input.settings;
  // ---------- slots ----------
  const sortedSlots = [...input.slots].sort((a, b) => a.day - b.day || a.start - b.start || a.period - b.period);
  const slots: Slot[] = sortedSlots.map((s, idx) => ({ ...s, idx }));
  const slotsByDay = new Map<number, Slot[]>();
  for (const s of slots) {
    if (!slotsByDay.has(s.day)) slotsByDay.set(s.day, []);
    slotsByDay.get(s.day)!.push(s);
  }
  const days = [...slotsByDay.keys()].sort((a, b) => a - b);
  if (slots.filter((s) => s.kind === "teach").length === 0) {
    issues.push({ code: "NO_SLOTS", severity: "error", message: "ยังไม่ได้กำหนดคาบเรียน (Time Slots) ของภาคเรียนนี้", suggestion: "ไปที่ เมนูข้อมูล > คาบเวลา แล้วสร้างคาบเรียน" });
  }
  const S = slots.length;
  const activityWindowSlot = new Uint8Array(S);
  for (const s of slots) {
    if (s.day === st.activity.day && s.start >= st.activity.start && s.end <= st.activity.end && (s.kind === "teach" || s.kind === "special")) activityWindowSlot[s.idx] = 1;
  }

  // ---------- buildings / rooms ----------
  const bIndex = new Map(input.buildings.map((b, i) => [b.id, i]));
  const walk = input.buildings.map((a) =>
    input.buildings.map((b) => (a.id === b.id ? 0 : Math.ceil(Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, st.walkSpeed)))),
  );
  const rooms = [...input.rooms].sort((a, b) => a.code.localeCompare(b.code));
  const roomIndex = new Map(rooms.map((r, i) => [r.id, i]));
  const roomBuilding = rooms.map((r) => (r.buildingId ? bIndex.get(r.buildingId) ?? -1 : -1));

  // ---------- teachers ----------
  const teachers = [...input.teachers].sort((a, b) => a.code.localeCompare(b.code));
  const tIndex = new Map(teachers.map((t, i) => [t.id, i]));
  const teacherBlocked = new Uint8Array(teachers.length * S);
  teachers.forEach((t, ti) => {
    for (const w of t.unavailable) {
      for (const s of slots) if (s.day === w.day && overlaps(s.start, s.end, w.start, w.end)) teacherBlocked[ti * S + s.idx] = 1;
    }
  });
  const teacherDept = teachers.map((t) => t.departmentId ?? "-");
  const teacherFixedLoad = teachers.map(() => 0);

  // ---------- groups / subjects ----------
  const groups = [...input.groups].sort((a, b) => a.code.localeCompare(b.code));
  const gIndex = new Map(groups.map((g, i) => [g.id, i]));
  const subjects = new Map(input.subjects.map((s) => [s.id, s]));

  // ---------- audiences ----------
  const studentsOfGroup = new Map<string, string[]>();
  for (const s of input.students) {
    if (!s.groupId) continue;
    if (!studentsOfGroup.has(s.groupId)) studentsOfGroup.set(s.groupId, []);
    studentsOfGroup.get(s.groupId)!.push(s.id);
  }
  const enrolledBySection = new Map<string, string[]>();
  for (const e of input.enrollments) {
    if (!enrolledBySection.has(e.sectionId)) enrolledBySection.set(e.sectionId, []);
    enrolledBySection.get(e.sectionId)!.push(e.studentId);
  }

  const sections: Section[] = [];
  const audience: Set<string>[] = [];
  const meetings: Meeting[] = [];
  const optionCache = new Map<string, TimeOption[]>();

  const timeOptions = (minutes: number, activity: boolean): TimeOption[] => {
    const key = `${minutes}|${activity ? 1 : 0}`;
    const hit = optionCache.get(key);
    if (hit) return hit;
    const out: TimeOption[] = [];
    for (const d of days) {
      const list = slotsByDay.get(d)!;
      for (let i = 0; i < list.length; i++) {
        let total = 0;
        const idxs: number[] = [];
        for (let j = i; j < list.length; j++) {
          const s = list[j];
          const usable = activity ? activityWindowSlot[s.idx] === 1 : s.kind === "teach";
          if (!usable) break;
          if (j > i && s.start - list[j - 1].end > st.passingMinutes) break; // not contiguous
          idxs.push(s.idx);
          total += s.end - s.start;
          if (total >= minutes) {
            out.push({ day: d, slots: [...idxs], start: list[i].start, end: s.end });
            break;
          }
        }
      }
    }
    optionCache.set(key, out);
    return out;
  };

  const sortedSections = [...input.sections].sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));

  // ---------- must-fill windows (e.g. Wednesday 13:00–14:00 right before the activity) ----------
  const plan = fillPlan(input);
  issues.push(...plan.issues);

  for (const sec of sortedSections) {
    const subject = subjects.get(sec.subjectId);
    if (!subject) {
      issues.push({ code: "MISSING_SUBJECT", severity: "error", message: `กลุ่มการสอน ${sec.code} อ้างถึงรายวิชาที่ไม่มีอยู่` });
      continue;
    }
    const groupIdx = sec.groupId ? gIndex.get(sec.groupId) ?? -1 : -1;
    const group = groupIdx >= 0 ? groups[groupIdx] : null;
    const aud = new Set<string>();
    if (group) {
      aud.add("g:" + group.id);
      for (const s of studentsOfGroup.get(group.id) ?? []) aud.add("s:" + s);
    }
    const enrolled = enrolledBySection.get(sec.id) ?? [];
    for (const s of enrolled) aud.add("s:" + s);
    const size = sec.size && sec.size > 0 ? sec.size : Math.max(group?.size ?? 0, enrolled.length + (group ? 0 : 0));
    const activity = subject.learningType === "activity";
    const label = `${subject.code} ${subject.name}${group ? ` (${group.code})` : ""}`;

    // candidate teachers
    let candidateTeachers: number[] = [];
    let fixedTeacher = -1;
    if (sec.teacherId) {
      const ti = tIndex.get(sec.teacherId);
      if (ti == null) issues.push({ code: "MISSING_TEACHER", severity: "error", message: `${label}: ไม่พบครูที่กำหนด` });
      else {
        fixedTeacher = ti;
        candidateTeachers = [ti];
        const t = teachers[ti];
        if (!t.active) issues.push({ code: "TEACHER_INACTIVE", severity: "error", message: `${label}: ครู ${t.name} ไม่อยู่ในสถานะปฏิบัติงาน`, suggestion: "เปลี่ยนครูผู้สอนหรือปรับสถานะครู" });
        if (!teacherQualified(t, subject.id, group?.planCode ?? null))
          issues.push({ code: "TEACHER_NOT_QUALIFIED", severity: "error", message: `${label}: ครู ${t.name} ไม่มีคุณสมบัติสอนวิชานี้`, suggestion: `เพิ่มวิชา ${subject.code} ในรายวิชาที่ครูสอนได้ หรือเปลี่ยนครู` });
      }
    } else {
      candidateTeachers = teachers
        .map((t, i) => ({ t, i }))
        .filter(({ t }) => t.active && teacherQualified(t, subject.id, group?.planCode ?? null))
        .sort((a, b) => {
          const sameA = a.t.departmentId === subject.departmentId ? 0 : 1;
          const sameB = b.t.departmentId === subject.departmentId ? 0 : 1;
          const pa = a.t.preferences?.[subject.id] ?? 3;
          const pb = b.t.preferences?.[subject.id] ?? 3;
          return sameA - sameB || pb - pa || a.t.code.localeCompare(b.t.code);
        })
        .map(({ i }) => i);
      if (candidateTeachers.length === 0)
        issues.push({ code: "NO_TEACHER", severity: "error", message: `${label}: ไม่มีครูที่มีคุณสมบัติสอนวิชานี้`, suggestion: `กำหนดครูที่สอนวิชา ${subject.code} ได้ในเมนู ครู > รายวิชาที่สอนได้` });
    }

    // candidate rooms
    let candidateRooms: number[] = [];
    if (sec.roomId) {
      const ri = roomIndex.get(sec.roomId);
      if (ri == null) issues.push({ code: "MISSING_ROOM", severity: "error", message: `${label}: ไม่พบห้อง/พื้นที่ที่กำหนดไว้` });
      else {
        candidateRooms = [ri];
        if (rooms[ri].capacity < size) issues.push({ code: "ROOM_CAPACITY", severity: "error", message: `${label}: ห้อง ${rooms[ri].code} จุได้ ${rooms[ri].capacity} คน น้อยกว่าผู้เรียน ${size} คน`, suggestion: "เปลี่ยนห้องที่กำหนดของกลุ่มการสอน" });
      }
    } else if (subject.requiresRoom) {
      candidateRooms = rooms
        .map((r, i) => ({ r, i }))
        .filter(({ r }) => roomFits(r, subject, size))
        .sort((a, b) => a.r.capacity - b.r.capacity || a.r.code.localeCompare(b.r.code))
        .map(({ i }) => i);
      if (candidateRooms.length === 0) {
        const need = [subject.requiredRoomType ? `ประเภท ${subject.requiredRoomType}` : null, `ความจุ ≥ ${size}`, subject.requiredEquipment.length ? `อุปกรณ์ ${subject.requiredEquipment.join(", ")}` : null].filter(Boolean).join(", ");
        issues.push({ code: "NO_ROOM", severity: "error", message: `${label}: ไม่มีห้องเรียนที่เหมาะสม (${need})`, suggestion: "เพิ่มห้องที่ตรงเงื่อนไข หรือปรับเงื่อนไขห้องของรายวิชา/ลดขนาดกลุ่ม" });
      }
    }

    const hours = subject.hoursPerWeek;
    const blocks = plan.blocks.get(sec.id) ?? blocksOf(subject, activity);
    if (!activity && !subject.requiresConsecutive && subject.sessionsPerWeek > 0 && subject.hoursPerSession > 0 && Math.abs(subject.sessionsPerWeek * subject.hoursPerSession - hours) > 0.01) {
      issues.push({ code: "HOURS_INCONSISTENT", severity: "warning", message: `${subject.code}: จำนวนครั้ง × ชั่วโมงต่อครั้ง (${subject.sessionsPerWeek}×${subject.hoursPerSession}) ไม่เท่ากับชั่วโมงต่อสัปดาห์ (${hours})`, suggestion: "ระบบจะยึดชั่วโมงต่อสัปดาห์เป็นหลัก" });
    }
    const idx = sections.length;
    const section: Section = { idx, src: sec, subject, groupIdx, hours, size, activity, candidateTeachers, fixedTeacher, candidateRooms, meetings: [], isFixed: false };
    sections.push(section);
    audience.push(aud);
    blocks.forEach((h, k) => {
      const minutes = Math.round(h * 60);
      const options = timeOptions(minutes, activity);
      if (options.length === 0) {
        if (activity)
          issues.push({ code: "ACTIVITY_WINDOW", severity: "error", message: `${label}: ไม่พบคาบเรียนวัน${TH(st.activity.day)} ${fmtTime(st.activity.start)}–${fmtTime(st.activity.end)} ที่รองรับ ${h} ชั่วโมง`, suggestion: "ตรวจสอบตารางคาบเวลาให้มีคาบวันพุธ 14:00–16:00 หรือปรับชั่วโมงกิจกรรมให้ไม่เกิน 2 ชั่วโมง" });
        else
          issues.push({ code: "NO_CONSECUTIVE", severity: "error", message: `${label}: ไม่มีช่วงเวลาต่อเนื่อง ${h} ชั่วโมงในตารางคาบ`, suggestion: "ลดชั่วโมงต่อเนื่องที่ต้องการ หรือเพิ่มคาบที่ต่อเนื่องกัน (ไม่ถูกคั่นด้วยพัก)" });
      }
      const m: Meeting = { idx: meetings.length, section: idx, no: k + 1, minutes, options };
      section.meetings.push(m.idx);
      meetings.push(m);
    });
  }

  // ---------- fixed (out of scope) occupancy ----------
  for (const f of input.fixed) {
    const fSlots = slots.filter((s) => s.day === f.day && overlaps(s.start, s.end, f.start, f.end));
    if (fSlots.length === 0) continue;
    const idx = sections.length;
    const aud = new Set<string>();
    if (f.groupId) {
      aud.add("g:" + f.groupId);
      for (const s of studentsOfGroup.get(f.groupId) ?? []) aud.add("s:" + s);
    }
    for (const s of f.studentIds) aud.add("s:" + s);
    const ti = f.teacherId ? tIndex.get(f.teacherId) ?? -1 : -1;
    const ri = f.roomId ? roomIndex.get(f.roomId) ?? -1 : -1;
    const sec: Section = {
      idx,
      src: { id: "fixed:" + f.sectionId, code: "FIXED", subjectId: "", groupId: f.groupId, teacherId: f.teacherId },
      subject: { id: "", code: "FIXED", name: "fixed", departmentId: null, learningType: "theory", hoursPerWeek: 0, sessionsPerWeek: 0, hoursPerSession: 0, requiresConsecutive: false, minConsecutiveHours: 0, preferredConsecutiveHours: 0, requiredRoomType: null, requiredEquipment: [], allowedRoomCodes: [], requiresRoom: ri >= 0 },
      groupIdx: -1,
      hours: 0,
      size: 0,
      activity: false,
      candidateTeachers: ti >= 0 ? [ti] : [],
      fixedTeacher: ti,
      candidateRooms: ri >= 0 ? [ri] : [],
      meetings: [],
      isFixed: true,
    };
    const option: TimeOption = { day: f.day, slots: fSlots.map((s) => s.idx), start: f.start, end: f.end };
    const m: Meeting = { idx: meetings.length, section: idx, no: 1, minutes: f.end - f.start, options: [option], fixed: { option, room: ri, teacher: ti } };
    sec.meetings.push(m.idx);
    sections.push(sec);
    audience.push(aud);
    meetings.push(m);
  }
  // teacher fixed load (hours) from out of scope items, counted once per section
  const seenFixed = new Set<string>();
  for (const f of input.fixed) {
    if (!f.teacherId || seenFixed.has(f.sectionId + f.teacherId)) continue;
    seenFixed.add(f.sectionId + f.teacherId);
    const ti = tIndex.get(f.teacherId);
    if (ti != null) teacherFixedLoad[ti] += f.hours;
  }

  // ---------- adjacency (shared audience) ----------
  const nSec = sections.length;
  const adjacency = new Uint8Array(nSec * nSec);
  const inv = new Map<string, number[]>();
  audience.forEach((aud, i) => {
    adjacency[i * nSec + i] = 1;
    for (const k of aud) {
      if (!inv.has(k)) inv.set(k, []);
      inv.get(k)!.push(i);
    }
  });
  for (const list of inv.values()) {
    for (let a = 0; a < list.length; a++)
      for (let b = a + 1; b < list.length; b++) {
        adjacency[list[a] * nSec + list[b]] = 1;
        adjacency[list[b] * nSec + list[a]] = 1;
      }
  }

  // ---------- static capacity checks ----------
  const teachMinutesPerWeek = slots.filter((s) => s.kind === "teach").reduce((a, s) => a + s.end - s.start, 0);
  const groupMeetings: number[][] = groups.map(() => []);
  sections.forEach((s) => {
    if (s.groupIdx >= 0 && !s.isFixed) for (const m of s.meetings) groupMeetings[s.groupIdx].push(m);
  });
  groups.forEach((g, gi) => {
    const need = groupMeetings[gi].reduce((a, m) => a + meetings[m].minutes, 0);
    if (need > teachMinutesPerWeek + 1)
      issues.push({ code: "GROUP_OVERLOAD", severity: "error", message: `กลุ่ม ${g.code}: ชั่วโมงเรียนรวม ${(need / 60).toFixed(1)} ชม. มากกว่าคาบเรียนที่มีทั้งสัปดาห์ ${(teachMinutesPerWeek / 60).toFixed(1)} ชม.`, suggestion: "ลดรายวิชาของกลุ่ม หรือเพิ่มคาบเรียน" });
  });
  // teachers with fixed sections exceeding max
  const fixedDemand = teachers.map((_, i) => teacherFixedLoad[i]);
  for (const s of sections) if (!s.isFixed && s.fixedTeacher >= 0) fixedDemand[s.fixedTeacher] += s.hours;
  teachers.forEach((t, i) => {
    if (fixedDemand[i] > t.maxHours + 1e-9)
      issues.push({ code: "TEACHER_MAX_HOURS", severity: "error", message: `ครู ${t.name}: ชั่วโมงสอนที่ถูกกำหนดตายตัว ${fixedDemand[i]} ชม. เกินชั่วโมงสูงสุด ${t.maxHours} ชม.`, suggestion: "ย้ายบางกลุ่มการสอนให้ครูท่านอื่น (เว้นช่องครูว่างให้ระบบเลือก) หรือเพิ่มชั่วโมงสูงสุด" });
  });

  return { input, slots, slotsByDay, days, rooms, roomBuilding, teachers, groups, sections, meetings, adjacency, nSec, teacherBlocked, activityWindowSlot, walk, teacherFixedLoad, teacherDept, issues, groupMeetings };
}

export function teacherQualified(t: TeacherIn, subjectId: string, planCode: string | null): boolean {
  if (!t.subjectIds.includes(subjectId)) return false;
  const plans = t.planRestrictions?.[subjectId];
  if (!plans || plans.length === 0 || !planCode) return true;
  return plans.includes(planCode);
}

export function roomFits(r: RoomIn, subject: SubjectIn, size: number): boolean {
  if (!r.active) return false;
  if (r.capacity < size) return false;
  if (subject.requiredRoomType && r.roomType !== subject.requiredRoomType) return false;
  for (const e of subject.requiredEquipment) if (!r.equipment.map((x) => x.toLowerCase()).includes(e.toLowerCase())) return false;
  if (subject.allowedRoomCodes.length && !subject.allowedRoomCodes.includes(r.code)) return false;
  if (r.allowedSubjectCodes.length && !r.allowedSubjectCodes.includes(subject.code)) return false;
  return true;
}


/** Meeting lengths of a subject (shared by the model and the validator). */
export function blocksOf(subject: SubjectIn, activity = subject.learningType === "activity"): number[] {
  return splitBlocks(subject.hoursPerWeek, {
    requiresConsecutive: subject.requiresConsecutive || (subject.learningType === "practice" && subject.minConsecutiveHours > 1),
    minConsecutive: subject.minConsecutiveHours,
    preferredConsecutive: subject.preferredConsecutiveHours,
    sessionsPerWeek: subject.sessionsPerWeek,
    hoursPerSession: subject.hoursPerSession,
    activity,
  });
}

/**
 * Must-fill windows can only be covered by a class no longer than the window. For each group that has no such
 * short class, split one subject deterministically:
 *  1. a theory-only subject: one session is split (e.g. 2 h -> 1 h + 1 h)
 *  2. otherwise a subject with theory hours: its theory hour is taught on its own and the rest stays one
 *     consecutive practical block that still meets the subject's minimum (e.g. 1T+2P = 3 h -> 1 h + 2 h)
 * Returns the replaced block lists (by section id) and an error per group where neither is possible.
 */
export function fillPlan(input: ProblemInput): { fillLen: number; blocks: Map<string, number[]>; issues: Issue[] } {
  const st = input.settings;
  const out = { fillLen: 0, blocks: new Map<string, number[]>(), issues: [] as Issue[] };
  if (!st.mustFill?.length) return out;
  const fillLen = Math.min(...st.mustFill.map((w) => w.end - w.start));
  out.fillLen = fillLen;
  const piece = fillLen / 60;
  const subjects = new Map(input.subjects.map((s) => [s.id, s]));
  const byGroup = new Map<string, SectionIn[]>();
  const sorted = [...input.sections].sort((a, b) => a.code.localeCompare(b.code) || a.id.localeCompare(b.id));
  for (const sec of sorted) if (sec.groupId && subjects.has(sec.subjectId)) (byGroup.get(sec.groupId) ?? byGroup.set(sec.groupId, []).get(sec.groupId)!).push(sec);
  // Candidate ways to obtain a short class per group, then choose so that groups do not all depend on the same
  // teacher (all groups must be taught at the same time in the window): greedy matching on qualified teachers.
  type Opt = { sec: SectionIn | null; blocks: number[] | null; pool: string[]; rooms: string[]; kind: number; code: string };
  const groupOpts: { gid: string; opts: Opt[] }[] = [];
  const poolOf = (secs: SectionIn[], g: GroupIn | undefined) =>
    [...new Set(secs.flatMap((sec) => (sec.teacherId ? [sec.teacherId] : input.teachers.filter((t) => t.active && teacherQualified(t, sec.subjectId, g?.planCode ?? null)).map((t) => t.id))))].sort();
  const roomsOf = (secs: SectionIn[], g: GroupIn | undefined) =>
    [...new Set(secs.flatMap((sec) => (sec.roomId ? [sec.roomId] : input.rooms.filter((r) => r.active && roomFits(r, subjects.get(sec.subjectId)!, sec.size ?? g?.size ?? 0)).map((r) => r.id))))].sort();
  for (const [gid, list] of byGroup) {
    const g = input.groups.find((x) => x.id === gid);
    const regular = list.filter((sec) => subjects.get(sec.subjectId)!.learningType !== "activity");
    if (!regular.length) continue;
    const natural = regular.filter((sec) => blocksOf(subjects.get(sec.subjectId)!).some((h) => h * 60 <= fillLen));
    if (natural.length) {
    }
    const opts: Opt[] = natural.length ? [{ sec: null, blocks: null, pool: poolOf(natural, g), rooms: roomsOf(natural, g), kind: 0, code: "" }] : [];
    for (const sec of regular) {
      const s = subjects.get(sec.subjectId)!;
      if (s.learningType === "theory" && !s.requiresConsecutive) {
        const bl = blocksOf(s);
        const k = bl.findIndex((h) => h > piece);
        if (k >= 0) opts.push({ sec, blocks: [...bl.slice(0, k), piece, bl[k] - piece, ...bl.slice(k + 1)], pool: poolOf([sec], g), rooms: roomsOf([sec], g), kind: 1, code: sec.code });
        continue;
      }
      const T = s.theoryHours ?? 0;
      if (T < piece || s.hoursPerWeek - piece <= 0) continue;
      const rest = blocksOf({ ...s, hoursPerWeek: s.hoursPerWeek - piece });
      if (rest.some((h) => h < (s.minConsecutiveHours || 1))) continue;
      opts.push({ sec, blocks: [piece, ...rest], pool: poolOf([sec], g), rooms: roomsOf([sec], g), kind: 2, code: sec.code });
    }
    if (!opts.length) {
      out.issues.push({ code: "MUST_FILL", severity: "error", message: `กลุ่ม ${g?.code ?? gid}: ไม่มีวิชาที่แบ่งคาบ ${piece} ชั่วโมงได้ สำหรับเติมช่วง ${st.mustFill.map((w) => `วัน${TH(w.day)} ${fmtTime(w.start)}–${fmtTime(w.end)}`).join(", ")}`, suggestion: "เพิ่มวิชาที่มีชั่วโมงทฤษฎีให้กลุ่มนี้ หรือปิดเงื่อนไข “คาบก่อนกิจกรรมต้องมีเรียน” ในหน้าตั้งค่าเงื่อนไข" });
      continue;
    }
    groupOpts.push({ gid, opts });
  }
  // Every group is taught in the window at the same time, so the chosen classes need distinct teachers and rooms:
  // depth-first search (most constrained group first) for a choice with a distinct teacher and room per group.
  for (const go of groupOpts) go.opts.sort((a, b) => a.kind - b.kind || b.pool.length - a.pool.length || a.code.localeCompare(b.code));
  groupOpts.sort((a, b) => a.opts.length - b.opts.length || Math.min(...a.opts.map((o) => o.pool.length + o.rooms.length)) - Math.min(...b.opts.map((o) => o.pool.length + o.rooms.length)) || a.gid.localeCompare(b.gid));
  const usedT = new Set<string>();
  const usedR = new Set<string>();
  const pick: (Opt | null)[] = groupOpts.map(() => null);
  let nodes = 0;
  const dfs = (i: number): boolean => {
    if (i === groupOpts.length) return true;
    if (++nodes > 200_000) return false;
    for (const o of groupOpts[i].opts) {
      const t = o.pool.find((x) => !usedT.has(x));
      if (t === undefined) continue;
      for (const r of o.rooms.length ? o.rooms : [""]) {
        if (r && usedR.has(r)) continue;
        usedT.add(t);
        if (r) usedR.add(r);
        pick[i] = o;
        if (dfs(i + 1)) return true;
        usedT.delete(t);
        if (r) usedR.delete(r);
        break; // rooms of one option are interchangeable for later groups only through usedR; one try keeps it fast
      }
    }
    pick[i] = null;
    return false;
  };
  if (!dfs(0)) {
    // no perfect assignment: keep the first (preferred) option of every group; the search still tries its best
    groupOpts.forEach((go, i) => (pick[i] = pick[i] ?? go.opts[0]));
  }
  pick.forEach((o) => {
    if (o?.sec && o.blocks) out.blocks.set(o.sec.id, o.blocks);
  });
  return out;
}
