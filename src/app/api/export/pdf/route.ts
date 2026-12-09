import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { buildPages, parseExportQuery } from "@/lib/export/pages";
import { renderPdf, type Paper } from "@/lib/pdf/render";

export const runtime = "nodejs";
export const maxDuration = 60;

/** GET /api/export/pdf?schedule=..&view=group|teacher|room|subject|department|level|all&ids=a,b&batch=1&paper=auto|A4|A3 */
export async function GET(req: Request) {
  try {
    await apiRequire();
    const url = new URL(req.url);
    const r = parseExportQuery(url);
    if (!r.scheduleId) return Response.json({ error: "ต้องระบุตาราง" }, { status: 400 });
    const sb = await createClient(); // RLS: non-admins can only read published timetables
    const { pages, fileBase } = await buildPages(sb, r);
    const paper = (url.searchParams.get("paper") ?? "auto") as Paper;
    const buf = await renderPdf(pages, { paper: ["A4", "A3", "auto"].includes(paper) ? paper : "auto", generatedAt: new Date(), title: pages[0].title });
    return new Response(new Uint8Array(buf), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `${url.searchParams.get("download") === "0" ? "inline" : "attachment"}; filename="${fileBase}.pdf"` },
    });
  } catch (e) {
    return apiError(e);
  }
}
