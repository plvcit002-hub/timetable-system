import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "./fetch-all";
import { toMinutes } from "../scheduler/util";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface TTItem {
  id: string;
  sectionId: string;
  meetingNo: number;
  day: number;
  start: number;
  end: number;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  learningType: "theory" | "practice" | "activity";
  category: string | null;
  hoursPerWeek: number;
  groupId: string | null;
  groupCode: string | null;
  groupName: string | null;
  level: string | null;
  departmentId: string | null;
  departmentName: string | null;
  teacherId: string | null;
  teacherCode: string | null;
  teacherName: string | null;
  teacherDepartmentId: string | null;
  roomId: string | null;
  roomCode: string | null;
  roomName: string | null;
  buildingId: string | null;
  buildingName: string | null;
}

export interface TTSlot {
  id: string;
  day: number;
  period: number;
  start: number;
  end: number;
  kind: string;
  label: string | null;
}

export interface Timetable {
  schedule: Row;
  term: Row | null;
  items: TTItem[];
  slots: TTSlot[];
}

export async function loadTimetable(sb: SupabaseClient, scheduleId: string): Promise<Timetable | null> {
  const { data: schedule } = await sb.from("schedules").select("*").eq("id", scheduleId).maybeSingle();
  if (!schedule) return null;
  const [term, rawItems, slots] = await Promise.all([
    sb.from("academic_terms").select("*").eq("id", schedule.term_id).maybeSingle(),
    fetchAll<Row>(
      sb,
      "schedule_items",
      "id, section_id, meeting_no, day_of_week, start_time, end_time, teacher_id, classroom_id, course_sections(id, group_id, subject_id, subjects(id, code, name, learning_type, category, hours_per_week), student_groups(id, code, name, level, department_id, departments(name))), teachers(id, code, full_name, department_id), classrooms(id, code, name, building_id, buildings(name))",
      (q) => q.eq("schedule_id", scheduleId),
    ),
    fetchAll<Row>(sb, "time_slots", "*", (q) => q.eq("term_id", schedule.term_id)),
  ]);
  const items: TTItem[] = rawItems.map((r) => {
    const cs = r.course_sections ?? {};
    const sub = cs.subjects ?? {};
    const g = cs.student_groups ?? null;
    return {
      id: r.id,
      sectionId: r.section_id,
      meetingNo: r.meeting_no,
      day: r.day_of_week,
      start: toMinutes(r.start_time),
      end: toMinutes(r.end_time),
      subjectId: sub.id,
      subjectCode: sub.code,
      subjectName: sub.name,
      learningType: sub.learning_type,
      category: sub.category,
      hoursPerWeek: Number(sub.hours_per_week ?? 0),
      groupId: g?.id ?? null,
      groupCode: g?.code ?? null,
      groupName: g?.name ?? null,
      level: g?.level ?? null,
      departmentId: g?.department_id ?? null,
      departmentName: g?.departments?.name ?? null,
      teacherId: r.teachers?.id ?? null,
      teacherCode: r.teachers?.code ?? null,
      teacherName: r.teachers?.full_name ?? null,
      teacherDepartmentId: r.teachers?.department_id ?? null,
      roomId: r.classrooms?.id ?? null,
      roomCode: r.classrooms?.code ?? null,
      roomName: r.classrooms?.name ?? null,
      buildingId: r.classrooms?.building_id ?? null,
      buildingName: r.classrooms?.buildings?.name ?? null,
    };
  });
  items.sort((a, b) => a.day - b.day || a.start - b.start);
  return {
    schedule,
    term: term.data,
    items,
    slots: slots
      .map((s) => ({ id: s.id, day: s.day_of_week, period: s.period_no, start: toMinutes(s.start_time), end: toMinutes(s.end_time), kind: s.kind, label: s.label }))
      .sort((a, b) => a.day - b.day || a.start - b.start),
  };
}

export type ViewKind = "group" | "teacher" | "room" | "department" | "subject" | "level" | "all" | "student";

export function filterItems(items: TTItem[], view: ViewKind, id: string | null): TTItem[] {
  if (!id || view === "all") return items;
  switch (view) {
    case "group":
      return items.filter((i) => i.groupId === id);
    case "teacher":
      return items.filter((i) => i.teacherId === id);
    case "room":
      return items.filter((i) => i.roomId === id);
    case "department":
      return items.filter((i) => i.departmentId === id || (!i.departmentId && i.teacherDepartmentId === id));
    case "subject":
      return items.filter((i) => i.subjectId === id);
    case "level":
      return items.filter((i) => i.level === id);
    default:
      return items;
  }
}

/** Current published schedule id for a term (or the current term). */
export async function publishedScheduleId(sb: SupabaseClient, termId?: string | null): Promise<string | null> {
  let tid = termId;
  if (!tid) {
    const { data } = await sb.from("academic_terms").select("id").eq("is_current", true).maybeSingle();
    tid = data?.id;
  }
  let q = sb.from("schedules").select("id, term_id").eq("status", "published").order("published_at", { ascending: false }).limit(1);
  if (tid) q = q.eq("term_id", tid);
  const { data } = await q;
  return data?.[0]?.id ?? null;
}

/** A student's personal timetable: their group's sections plus individually enrolled sections. RLS limits students to themselves. */
export async function studentItems(sb: SupabaseClient, items: TTItem[], studentId: string) {
  const [{ data: st }, { data: enr }] = await Promise.all([
    sb.from("students").select("id, code, full_name, group_id, level, student_groups(code, name, department_id)").eq("id", studentId).maybeSingle(),
    sb.from("enrollments").select("section_id").eq("student_id", studentId),
  ]);
  if (!st) return null;
  const sections = new Set((enr ?? []).map((e) => e.section_id as string));
  return { student: st as Row, items: items.filter((i) => (st.group_id && i.groupId === st.group_id) || sections.has(i.sectionId)) };
}
