import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadTimetable, filterItems, type ViewKind } from "@/lib/data/timetable";
import { timetableWorkbook } from "@/lib/export/excel";

export const runtime = "nodejs";

/** GET /api/export/xlsx?schedule=..&view=group|teacher|room|all */
export async function GET(req: Request) {
  try {
    await apiRequire();
    const url = new URL(req.url);
    const id = url.searchParams.get("schedule") ?? "";
    const view = (url.searchParams.get("view") ?? "group") as ViewKind;
    const sb = await createClient();
    const tt = await loadTimetable(sb, id);
    if (!tt) return Response.json({ error: "ไม่พบตาราง" }, { status: 404 });
    const only = url.searchParams.get("id");
    const keyOf = (i: (typeof tt.items)[number]) => (view === "teacher" ? i.teacherId : view === "room" ? i.roomId : i.groupId);
    const labelOf = (i: (typeof tt.items)[number]) => (view === "teacher" ? `${i.teacherCode} ${i.teacherName}` : view === "room" ? `${i.roomCode}` : `${i.groupCode}`);
    const ids = [...new Set(tt.items.map(keyOf).filter(Boolean))] as string[];
    const sheets = ids
      .filter((x) => !only || x === only)
      .map((x) => ({ name: labelOf(tt.items.find((i) => keyOf(i) === x)!), items: filterItems(tt.items, view, x) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const s = tt.schedule;
    const before = new Map(((s.workload_before ?? []) as { teacherId: string; hours: number }[]).map((w) => [w.teacherId, w.hours]));
    const { data: depts } = await sb.from("departments").select("id, name");
    const dn = new Map((depts ?? []).map((d) => [d.id, d.name]));
    const workload = ((s.workload_after ?? []) as { teacherId: string; code: string; name: string; departmentId: string; hours: number; minHours: number; maxHours: number }[]).map((w) => ({ code: w.code, name: w.name, dept: dn.get(w.departmentId) ?? "", before: before.get(w.teacherId) ?? 0, after: w.hours, min: w.minHours, max: w.maxHours }));
    const buf = await timetableWorkbook(tt, sheets, workload);
    return new Response(new Uint8Array(buf), {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="timetable-${view}.xlsx"` },
    });
  } catch (e) {
    return apiError(e);
  }
}
