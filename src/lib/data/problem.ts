import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "./fetch-all";
import type { FixedItemIn, ProblemInput, SectionIn, Settings, SlotKind, LearningType } from "../scheduler/types";
import { toMinutes, overlaps } from "../scheduler/util";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface Scope {
  termId: string;
  mode: "all" | "department" | "group" | "teacher" | "subject";
  departmentIds?: string[];
  levels?: string[];
  groupIds?: string[];
  subjectIds?: string[];
  teacherIds?: string[];
  learningTypes?: LearningType[];
  categories?: string[];
  buildingIds?: string[];
  roomIds?: string[];
  days?: number[];
  timeFrom?: string;
  timeTo?: string;
  hoursMin?: number;
  hoursMax?: number;
  onlyConsecutive?: boolean;
  onlySpecial?: boolean;
}

export interface RawData {
  slots: Row[];
  buildings: Row[];
  rooms: Row[];
  teachers: Row[];
  quals: Row[];
  avail: Row[];
  groups: Row[];
  students: Row[];
  enrollments: Row[];
  subjects: Row[];
  subjectRooms: Row[];
  sections: Row[];
  departments: Row[];
}

export async function loadRaw(sb: SupabaseClient, termId: string): Promise<RawData> {
  const [slots, buildings, rooms, teachers, quals, avail, groups, students, subjects, subjectRooms, sections, departments] = await Promise.all([
    fetchAll<Row>(sb, "time_slots", "*", (q) => q.eq("term_id", termId)),
    fetchAll<Row>(sb, "buildings", "*"),
    fetchAll<Row>(sb, "classrooms", "*"),
    fetchAll<Row>(sb, "teachers", "*"),
    fetchAll<Row>(sb, "teacher_subjects", "*"),
    fetchAll<Row>(sb, "teacher_availability", "*", (q) => q.eq("status", "approved").eq("kind", "unavailable")),
    fetchAll<Row>(sb, "student_groups", "*"),
    fetchAll<Row>(sb, "students", "id, code, group_id"),
    fetchAll<Row>(sb, "subjects", "*"),
    fetchAll<Row>(sb, "subject_rooms", "subject_id, classroom_id"),
    fetchAll<Row>(sb, "course_sections", "*", (q) => q.eq("term_id", termId)),
    fetchAll<Row>(sb, "departments", "*"),
  ]);
  const secIds = new Set(sections.map((s) => s.id));
  const enrollments = (await fetchAll<Row>(sb, "enrollments", "student_id, section_id")).filter((e) => secIds.has(e.section_id));
  return { slots, buildings, rooms, teachers, quals, avail: avail.filter((a) => !a.term_id || a.term_id === termId), groups, students, enrollments, subjects, subjectRooms, sections, departments };
}

/** Which sections fall inside the scope (filters). */
export function sectionInScope(sec: Row, raw: RawData, scope: Scope): boolean {
  const sub = raw.subjects.find((s) => s.id === sec.subject_id);
  const grp = sec.group_id ? raw.groups.find((g) => g.id === sec.group_id) : null;
  if (!sub) return false;
  const has = (a?: unknown[]) => Array.isArray(a) && a.length > 0;
  if (has(scope.departmentIds) && !scope.departmentIds!.includes(grp?.department_id ?? sub.department_id)) return false;
  if (has(scope.levels) && !scope.levels!.includes(grp?.level ?? "")) return false;
  if (has(scope.groupIds) && !scope.groupIds!.includes(sec.group_id)) return false;
  if (has(scope.subjectIds) && !scope.subjectIds!.includes(sub.id)) return false;
  if (has(scope.learningTypes) && !scope.learningTypes!.includes(sub.learning_type)) return false;
  if (has(scope.categories) && !scope.categories!.includes(sub.category)) return false;
  if (has(scope.teacherIds)) {
    const quals = raw.quals.filter((q) => q.subject_id === sub.id).map((q) => q.teacher_id);
    const t = sec.teacher_id ? [sec.teacher_id] : quals;
    if (!t.some((x: string) => scope.teacherIds!.includes(x))) return false;
  }
  if (scope.hoursMin != null && Number(sub.hours_per_week) < scope.hoursMin) return false;
  if (scope.hoursMax != null && Number(sub.hours_per_week) > scope.hoursMax) return false;
  if (scope.onlyConsecutive && !sub.requires_consecutive) return false;
  if (scope.onlySpecial && !sub.special_conditions && sub.learning_type !== "activity") return false;
  return true;
}

/** The published timetable of the term (baseline for out-of-scope sections). */
export async function loadPublishedItems(sb: SupabaseClient, termId: string) {
  const { data: sched } = await sb.from("schedules").select("id").eq("term_id", termId).eq("status", "published").maybeSingle();
  if (!sched) return { scheduleId: null as string | null, items: [] as Row[] };
  const items = await fetchAll<Row>(sb, "schedule_items", "*", (q) => q.eq("schedule_id", sched.id));
  return { scheduleId: sched.id as string, items };
}

export function buildProblem(raw: RawData, scope: Scope, settings: Settings, baseline: Row[]): { input: ProblemInput; inScope: Row[]; outOfScope: Row[]; baselineUsed: Row[]; warnings: string[] } {
  const warnings: string[] = [];
  const inScope = raw.sections.filter((s) => sectionInScope(s, raw, scope));
  const inIds = new Set(inScope.map((s) => s.id));
  const outOfScope = raw.sections.filter((s) => !inIds.has(s.id));
  const subById = new Map(raw.subjects.map((s) => [s.id, s]));
  const roomCode = new Map(raw.rooms.map((r) => [r.id, r.code]));
  const has = (a?: unknown[]) => Array.isArray(a) && a.length > 0;

  const tFrom = scope.timeFrom ? toMinutes(scope.timeFrom) : null;
  const tTo = scope.timeTo ? toMinutes(scope.timeTo) : null;
  const slots = raw.slots.map((s) => {
    let kind = s.kind as SlotKind;
    const start = toMinutes(s.start_time);
    const end = toMinutes(s.end_time);
    // restricting days / time only narrows where in-scope classes may go
    if (kind === "teach" && ((has(scope.days) && !scope.days!.includes(s.day_of_week)) || (tFrom != null && start < tFrom) || (tTo != null && end > tTo))) {
      const isActivity = s.day_of_week === settings.activity.day && start >= settings.activity.start && end <= settings.activity.end;
      if (!isActivity) kind = "blocked";
    }
    return { id: s.id, day: s.day_of_week, period: s.period_no, start, end, kind, label: s.label ?? undefined };
  });

  const roomAllowed = (r: Row) => (!has(scope.roomIds) || scope.roomIds!.includes(r.id)) && (!has(scope.buildingIds) || scope.buildingIds!.includes(r.building_id));

  const sections: SectionIn[] = inScope.map((s) => ({ id: s.id, code: `${subById.get(s.subject_id)?.code ?? "?"}-${raw.groups.find((g) => g.id === s.group_id)?.code ?? s.section_code}`, subjectId: s.subject_id, groupId: s.group_id, teacherId: s.teacher_id, roomId: s.classroom_id, size: s.expected_size ?? undefined }));

  // out-of-scope sections keep their published placement as fixed occupancy
  const outIds = new Set(outOfScope.map((s) => s.id));
  const baselineUsed = baseline.filter((it) => outIds.has(it.section_id));
  if (outOfScope.length && !baselineUsed.length && baseline.length === 0)
    warnings.push(`มีกลุ่มการสอนนอกขอบเขต ${outOfScope.length} รายการ แต่ยังไม่มีตารางที่เผยแพร่ ระบบจึงไม่ทราบเวลาที่ครู/ห้อง/กลุ่มเหล่านั้นใช้อยู่`);
  const enrolledBy = new Map<string, string[]>();
  for (const e of raw.enrollments) (enrolledBy.get(e.section_id) ?? enrolledBy.set(e.section_id, []).get(e.section_id)!).push(e.student_id);
  const fixed: FixedItemIn[] = baselineUsed.map((it) => {
    const sec = outOfScope.find((s) => s.id === it.section_id)!;
    return { sectionId: it.section_id, hours: Number(subById.get(sec.subject_id)?.hours_per_week ?? 0), teacherId: it.teacher_id, roomId: it.classroom_id, groupId: sec.group_id, studentIds: enrolledBy.get(sec.id) ?? [], day: it.day_of_week, start: toMinutes(it.start_time), end: toMinutes(it.end_time) };
  });

  const input: ProblemInput = {
    slots,
    buildings: raw.buildings.map((b) => ({ id: b.id, code: b.code, name: b.name, x: Number(b.pos_x), y: Number(b.pos_y) })),
    rooms: raw.rooms.map((r) => ({ id: r.id, code: r.code, name: r.name, buildingId: r.building_id, roomType: r.room_type, capacity: r.capacity, equipment: r.equipment ?? [], allowedSubjectCodes: r.allowed_subject_codes ?? [], active: r.is_active && roomAllowed(r) })),
    teachers: raw.teachers.map((t) => {
      const q = raw.quals.filter((x) => x.teacher_id === t.id);
      return {
        id: t.id,
        code: t.code,
        name: t.full_name,
        departmentId: t.department_id,
        minHours: Number(t.min_hours),
        maxHours: Number(t.max_hours),
        targetHours: Number(t.target_hours) || 0,
        active: t.status === "active",
        subjectIds: q.map((x) => x.subject_id),
        planRestrictions: Object.fromEntries(q.map((x) => [x.subject_id, x.plan_codes ?? []])),
        preferences: Object.fromEntries(q.map((x) => [x.subject_id, x.preference ?? 3])),
        unavailable: raw.avail.filter((a) => a.teacher_id === t.id).map((a) => ({ day: a.day_of_week, start: toMinutes(a.start_time), end: toMinutes(a.end_time) })),
      };
    }),
    groups: raw.groups.map((g) => ({ id: g.id, code: g.code, name: g.name, departmentId: g.department_id, level: g.level, size: g.size, planCode: g.plan_code })),
    subjects: raw.subjects.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      departmentId: s.department_id,
      learningType: s.learning_type,
      hoursPerWeek: Number(s.hours_per_week),
      sessionsPerWeek: s.sessions_per_week,
      hoursPerSession: Number(s.hours_per_session),
      requiresConsecutive: s.requires_consecutive,
      minConsecutiveHours: Number(s.min_consecutive_hours),
      theoryHours: Number(s.theory_hours ?? 0),
      preferredConsecutiveHours: Number(s.preferred_consecutive_hours),
      requiredRoomType: s.required_room_type,
      requiredEquipment: s.required_equipment ?? [],
      allowedRoomCodes: raw.subjectRooms.filter((x) => x.subject_id === s.id).map((x) => roomCode.get(x.classroom_id)).filter(Boolean) as string[],
      requiresRoom: s.requires_room,
    })),
    sections,
    students: raw.students.map((s) => ({ id: s.id, code: s.code, groupId: s.group_id })),
    enrollments: raw.enrollments.map((e) => ({ studentId: e.student_id, sectionId: e.section_id })),
    fixed,
    settings,
  };
  void overlaps;
  return { input, inScope, outOfScope, baselineUsed, warnings };
}
