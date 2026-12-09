import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TTItem } from "./timetable";

export async function listTerms(sb: SupabaseClient) {
  const { data } = await sb.from("academic_terms").select("id, academic_year, semester, is_current").order("academic_year", { ascending: false }).order("semester", { ascending: false });
  return (data ?? []).map((t) => ({ ...t, label: `ภาคเรียนที่ ${t.semester}/${t.academic_year}${t.is_current ? " (ปัจจุบัน)" : ""}` }));
}

export async function currentTerm(sb: SupabaseClient, requested?: string | null) {
  const terms = await listTerms(sb);
  return { terms, term: terms.find((t) => t.id === requested) ?? terms.find((t) => t.is_current) ?? terms[0] ?? null };
}

/** Selector options for the timetable explorer, derived from the items themselves. */
export function explorerOptions(items: TTItem[]) {
  const uniq = (pairs: [string | null, string][]) =>
    [...new Map(pairs.filter(([id]) => !!id) as [string, string][]).entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label, "th"));
  return {
    group: uniq(items.map((i) => [i.groupId, `${i.groupCode} ${i.groupName ?? ""}`])),
    teacher: uniq(items.map((i) => [i.teacherId, `${i.teacherName} (${i.teacherCode})`])),
    room: uniq(items.map((i) => [i.roomId, `${i.roomCode} ${i.roomName ?? ""}`])),
    subject: uniq(items.map((i) => [i.subjectId, `${i.subjectCode} ${i.subjectName}`])),
    department: uniq(items.map((i) => [i.departmentId, i.departmentName ?? "-"])),
    level: uniq(items.map((i) => [i.level, i.level ?? "-"])),
  };
}
