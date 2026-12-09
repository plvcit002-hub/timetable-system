import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { filterItems, loadTimetable, studentItems, type Timetable, type ViewKind } from "../data/timetable";
import { gridPage, matrixPage, type PdfMeta, type PdfPage } from "../pdf/model";
import { getAppSettings } from "../data/settings";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface ExportRequest {
  scheduleId: string;
  view: ViewKind;
  ids: string[]; // entity ids; one page each. Empty + batch => all entities of the view (optionally within department)
  departmentId?: string | null;
  batch?: boolean;
}

export async function buildPages(sb: SupabaseClient, req: ExportRequest): Promise<{ pages: PdfPage[]; tt: Timetable; fileBase: string }> {
  const tt = await loadTimetable(sb, req.scheduleId);
  if (!tt) throw new Error("ไม่พบตาราง หรือไม่มีสิทธิ์เข้าถึง");
  const app = await getAppSettings(sb);
  const [depts, groups, teachers, rooms, subjects] = await Promise.all([
    sb.from("departments").select("id, name"),
    sb.from("student_groups").select("id, code, name, size, department_id, level"),
    sb.from("teachers").select("id, code, full_name, department_id"),
    sb.from("classrooms").select("id, code, name, capacity, buildings(name)"),
    sb.from("subjects").select("id, code, name"),
  ]);
  const deptName = new Map((depts.data ?? []).map((d: Row) => [d.id, d.name]));
  const termLabel = tt.term ? `ภาคเรียนที่ ${tt.term.semester}/${tt.term.academic_year}` : "";
  const meta = (departmentId?: string | null): PdfMeta => ({ institution: app.institutionName, termLabel, generatedAt: new Date(), departmentName: departmentId ? deptName.get(departmentId) : undefined });
  const items = tt.items;
  const pages: PdfPage[] = [];
  let ids = req.ids;
  const inDept = (d?: string | null) => !req.departmentId || d === req.departmentId;
  if (req.batch && !ids.length) {
    if (req.view === "group") ids = (groups.data ?? []).filter((g: Row) => inDept(g.department_id) && items.some((i) => i.groupId === g.id)).map((g: Row) => g.id);
    if (req.view === "teacher") ids = (teachers.data ?? []).filter((t: Row) => inDept(t.department_id) && items.some((i) => i.teacherId === t.id)).map((t: Row) => t.id);
    if (req.view === "room") ids = (rooms.data ?? []).filter((r: Row) => items.some((i) => i.roomId === r.id)).map((r: Row) => r.id);
    if (req.view === "department") ids = (depts.data ?? []).filter((d: Row) => items.some((i) => i.departmentId === d.id)).map((d: Row) => d.id);
  }
  let fileBase = "timetable";
  switch (req.view) {
    case "group":
      for (const id of ids) {
        const g = (groups.data ?? []).find((x: Row) => x.id === id);
        if (!g) continue;
        pages.push(gridPage("group", `${g.code} ${g.name}`, filterItems(items, "group", id), tt.slots, meta(g.department_id), [`ผู้เรียน ${g.size} คน`]));
        fileBase = ids.length > 1 ? "timetable-groups" : `timetable-group-${g.code}`;
      }
      break;
    case "teacher":
      for (const id of ids) {
        const t = (teachers.data ?? []).find((x: Row) => x.id === id);
        if (!t) continue;
        pages.push(gridPage("teacher", `${t.full_name} (${t.code})`, filterItems(items, "teacher", id), tt.slots, meta(t.department_id)));
        fileBase = ids.length > 1 ? "timetable-teachers" : `timetable-teacher-${t.code}`;
      }
      break;
    case "room":
      for (const id of ids) {
        const r = (rooms.data ?? []).find((x: Row) => x.id === id) as Row | undefined;
        if (!r) continue;
        const its = filterItems(items, "room", id);
        const slotsTeach = tt.slots.filter((s) => s.kind === "teach").reduce((a, s) => a + (s.end - s.start) / 60, 0);
        const used = its.reduce((a, i) => a + (i.end - i.start) / 60, 0);
        pages.push(gridPage("room", `${r.code} ${r.name}`, its, tt.slots, meta(null), [`${(r as Row).buildings?.name ?? ""}`, `ความจุ ${r.capacity} คน`, `ใช้งาน ${slotsTeach ? Math.round((100 * used) / slotsTeach) : 0}%`]));
        fileBase = ids.length > 1 ? "timetable-rooms" : `timetable-room-${r.code}`;
      }
      break;
    case "subject":
      for (const id of ids) {
        const s = (subjects.data ?? []).find((x: Row) => x.id === id);
        if (!s) continue;
        pages.push(gridPage("subject", `${s.code} ${s.name}`, filterItems(items, "subject", id), tt.slots, meta(null)));
        fileBase = `timetable-subject-${s.code}`;
      }
      break;
    case "department":
      for (const id of ids) {
        pages.push(matrixPage(`ตารางรวมแผนก${String(deptName.get(id) ?? "").replace(/^แผนก/, "")}`, "group", filterItems(items, "department", id), tt.slots, meta(id)));
        fileBase = ids.length > 1 ? "timetable-departments" : "timetable-department";
      }
      break;
    case "student":
      for (const id of ids) {
        const r = await studentItems(sb, items, id);
        if (!r) continue;
        const g = r.student.student_groups;
        pages.push(gridPage("student", `${r.student.full_name} (${r.student.code})`, r.items, tt.slots, meta(g?.department_id), g ? [`กลุ่ม ${g.code}`] : []));
        fileBase = `timetable-student-${r.student.code}`;
      }
      break;
    case "level":
      for (const id of ids) pages.push(matrixPage(`ตารางรวมระดับชั้น ${id}`, "group", filterItems(items, "level", id), tt.slots, meta(null)));
      fileBase = "timetable-level";
      break;
    case "all":
    default:
      pages.push(matrixPage("ตารางรวมทั้งสถานศึกษา (รายกลุ่มเรียน)", "group", items, tt.slots, meta(null)));
      pages.push(matrixPage("ตารางรวมทั้งสถานศึกษา (รายครู)", "teacher", items, tt.slots, meta(null)));
      fileBase = "timetable-all";
  }
  if (!pages.length) throw new Error("ไม่มีข้อมูลตารางสำหรับรายการที่เลือก");
  return { pages, tt, fileBase };
}

export function parseExportQuery(url: URL): ExportRequest {
  const scheduleId = url.searchParams.get("schedule") ?? "";
  const view = (url.searchParams.get("view") ?? "all") as ViewKind;
  const ids = (url.searchParams.get("ids") ?? url.searchParams.get("id") ?? "").split(",").filter(Boolean);
  return { scheduleId, view, ids, departmentId: url.searchParams.get("department"), batch: url.searchParams.get("batch") === "1" };
}
