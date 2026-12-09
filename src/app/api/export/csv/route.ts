import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadTimetable, filterItems, type ViewKind } from "@/lib/data/timetable";
import { itemRows, toCsv } from "@/lib/export/excel";

export const runtime = "nodejs";

export async function GET(req: Request) {
  try {
    await apiRequire();
    const url = new URL(req.url);
    const sb = await createClient();
    const tt = await loadTimetable(sb, url.searchParams.get("schedule") ?? "");
    if (!tt) return Response.json({ error: "ไม่พบตาราง" }, { status: 404 });
    const view = (url.searchParams.get("view") ?? "all") as ViewKind;
    const items = filterItems(tt.items, view, url.searchParams.get("id"));
    return new Response(toCsv(itemRows(items)), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="timetable-${view}.csv"` } });
  } catch (e) {
    return apiError(e);
  }
}
