import type { TTItem, TTSlot, ViewKind } from "../data/timetable";
import { DAY_NAMES_TH } from "../scheduler/types";
import { fmtTime } from "../scheduler/util";

/** Layout-independent description of one PDF page. */
export interface GridCell {
  day: number;
  start: number;
  end: number;
  lines: string[];
  kind: "theory" | "practice" | "activity";
}
export interface PdfPage {
  layout: "grid" | "matrix";
  title: string;
  subtitle: string[];
  columns: { start: number; end: number; label: string; kind: string }[];
  days: number[];
  cells: GridCell[];
  /** matrix layout: one row per entity */
  matrixRows?: { label: string; cells: GridCell[] }[];
  legendHeader: string[];
  legend: string[][];
  legendWidths: number[]; // relative widths
  note?: string;
}

export interface PdfMeta {
  institution: string;
  termLabel: string;
  departmentName?: string;
  generatedAt: Date;
  scheduleName?: string;
}

const TYPE_LABEL: Record<string, string> = { theory: "ท", practice: "ป", activity: "กิจกรรม" };

export function columnsFromSlots(slots: TTSlot[], items: TTItem[]) {
  const map = new Map<string, { start: number; end: number; kind: string; period: number }>();
  for (const s of slots) {
    if (s.kind === "blocked" && !items.some((i) => i.start < s.end && s.start < i.end)) continue;
    const k = `${s.start}-${s.end}`;
    const prev = map.get(k);
    if (!prev || (prev.kind !== "teach" && s.kind === "teach")) map.set(k, { start: s.start, end: s.end, kind: s.kind, period: s.period });
  }
  const cols = [...map.values()].sort((a, b) => a.start - b.start);
  // drop overlapping duplicates (different day structures): keep first non-overlapping sequence
  const out: typeof cols = [];
  for (const c of cols) if (!out.length || c.start >= out[out.length - 1].end) out.push(c);
  let n = 0;
  return out.map((c) => ({ start: c.start, end: c.end, kind: c.kind, label: c.kind === "teach" ? `คาบ ${++n}\n${fmtTime(c.start)}-${fmtTime(c.end)}` : c.kind === "break" ? "พัก" : `${fmtTime(c.start)}-${fmtTime(c.end)}` }));
}

export function daysFromSlots(slots: TTSlot[]) {
  return [...new Set(slots.filter((s) => s.kind === "teach").map((s) => s.day))].sort((a, b) => a - b);
}

export function hoursOf(items: TTItem[]) {
  return items.reduce((a, i) => a + (i.end - i.start) / 60, 0);
}

function uniqueBy<T>(arr: T[], key: (t: T) => string) {
  const m = new Map<string, T>();
  for (const a of arr) if (!m.has(key(a))) m.set(key(a), a);
  return [...m.values()];
}

/** Single-entity weekly grid (group / teacher / room / subject / student). */
export function gridPage(view: ViewKind, entityLabel: string, items: TTItem[], slots: TTSlot[], meta: PdfMeta, extra: string[] = []): PdfPage {
  const columns = columnsFromSlots(slots, items);
  const days = daysFromSlots(slots);
  const cells: GridCell[] = items.map((i) => {
    const who = view === "teacher" ? `กลุ่ม ${i.groupCode ?? "-"}` : view === "room" ? `${i.groupCode ?? ""} ${i.teacherName ?? ""}`.trim() : i.teacherName ?? "-";
    const where = view === "room" ? "" : `${i.roomCode ?? "-"}${i.buildingName ? " • " + i.buildingName : ""}`;
    return { day: i.day, start: i.start, end: i.end, kind: i.learningType, lines: [i.subjectCode, i.subjectName, who, where].filter(Boolean) };
  });
  const subjects = uniqueBy(items, (i) => `${i.subjectId}|${i.groupId}|${i.teacherId}`).sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));
  const legend = subjects.map((s) => {
    const mine = items.filter((x) => x.subjectId === s.subjectId && x.groupId === s.groupId && x.teacherId === s.teacherId);
    const when = mine.map((x) => `${DAY_NAMES_TH[x.day].slice(0, 3)} ${fmtTime(x.start)}-${fmtTime(x.end)}`).join(", ");
    const rooms = [...new Set(mine.map((x) => `${x.roomCode ?? "-"}${x.buildingName ? " (" + x.buildingName + ")" : ""}`))].join(", ");
    return [s.subjectCode, s.subjectName, `${TYPE_LABEL[s.learningType] ?? ""} ${hoursOf(mine)}`, view === "teacher" ? `${s.groupCode ?? "-"} ${s.groupName ?? ""}` : s.teacherName ?? "-", rooms, when];
  });
  const viewTitle: Record<string, string> = { group: "ตารางเรียนกลุ่ม", teacher: "ตารางสอนครู", room: "ตารางการใช้ห้อง", subject: "ตารางรายวิชา", student: "ตารางเรียนนักเรียน" };
  return {
    layout: "grid",
    title: `${viewTitle[view] ?? "ตาราง"} ${entityLabel}`,
    subtitle: [meta.institution, [meta.departmentName ? `แผนก${meta.departmentName.replace(/^แผนก/, "")}` : null, meta.termLabel, `รวม ${hoursOf(items)} ชั่วโมง/สัปดาห์`, ...extra].filter(Boolean).join("   •   ")],
    columns,
    days,
    cells,
    legendHeader: ["รหัสวิชา", "ชื่อรายวิชา", "ประเภท/ชม.", view === "teacher" ? "กลุ่มเรียน" : "ครูผู้สอน", "ห้อง (อาคาร)", "วัน-เวลา"],
    legend,
    legendWidths: [1.1, 2.6, 0.9, 1.9, 2.0, 2.6],
  };
}

/** Many entities on one page: rows = groups (or teachers/rooms), columns = day × period. */
export function matrixPage(title: string, rowsBy: "group" | "teacher" | "room", items: TTItem[], slots: TTSlot[], meta: PdfMeta): PdfPage {
  const columns = columnsFromSlots(slots, items).filter((c) => c.kind === "teach");
  const days = daysFromSlots(slots);
  const keyOf = (i: TTItem) => (rowsBy === "group" ? i.groupCode ?? "-" : rowsBy === "teacher" ? `${i.teacherCode ?? "-"}` : i.roomCode ?? "-");
  const labelOf = (i: TTItem) => (rowsBy === "group" ? `${i.groupCode ?? "-"}` : rowsBy === "teacher" ? `${i.teacherCode ?? ""} ${i.teacherName ?? ""}` : `${i.roomCode ?? ""}`);
  const groups = new Map<string, { label: string; cells: GridCell[] }>();
  for (const i of [...items].sort((a, b) => keyOf(a).localeCompare(keyOf(b)))) {
    const k = keyOf(i);
    if (!groups.has(k)) groups.set(k, { label: labelOf(i), cells: [] });
    groups.get(k)!.cells.push({ day: i.day, start: i.start, end: i.end, kind: i.learningType, lines: [i.subjectCode, rowsBy === "group" ? `${i.roomCode ?? "-"} • ${i.teacherCode ?? "-"}` : `${i.groupCode ?? "-"} • ${i.roomCode ?? "-"}`] });
  }
  const subjects = uniqueBy(items, (i) => i.subjectId).sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));
  const teachers = uniqueBy(items.filter((i) => i.teacherId), (i) => i.teacherId!).sort((a, b) => (a.teacherCode ?? "").localeCompare(b.teacherCode ?? ""));
  const legend: string[][] = [];
  const n = Math.max(subjects.length, rowsBy === "group" ? teachers.length : 0);
  for (let k = 0; k < n; k++) {
    const s = subjects[k];
    const t = rowsBy === "group" ? teachers[k] : undefined;
    legend.push([s?.subjectCode ?? "", s?.subjectName ?? "", t?.teacherCode ?? "", t?.teacherName ?? ""]);
  }
  return {
    layout: "matrix",
    title,
    subtitle: [meta.institution, [meta.departmentName ? `แผนก${meta.departmentName.replace(/^แผนก/, "")}` : null, meta.termLabel, `${groups.size} ${rowsBy === "group" ? "กลุ่มเรียน" : rowsBy === "teacher" ? "ครู" : "ห้อง"}`, `${items.length} คาบเรียน`].filter(Boolean).join("   •   ")],
    columns,
    days,
    cells: [],
    matrixRows: [...groups.values()],
    legendHeader: ["รหัสวิชา", "ชื่อรายวิชา", rowsBy === "group" ? "รหัสครู" : "", rowsBy === "group" ? "ชื่อครู" : ""],
    legend,
    legendWidths: [1, 3, 0.8, 2],
    note: rowsBy === "group" ? "ในแต่ละช่อง: รหัสวิชา / ห้อง • รหัสครู   (สีฟ้า = ทฤษฎี, สีส้ม = ปฏิบัติ, สีเขียว = กิจกรรมเสริมหลักสูตร)" : "ในแต่ละช่อง: รหัสวิชา / กลุ่ม • ห้อง   (สีฟ้า = ทฤษฎี, สีส้ม = ปฏิบัติ, สีเขียว = กิจกรรมเสริมหลักสูตร)",
  };
}
