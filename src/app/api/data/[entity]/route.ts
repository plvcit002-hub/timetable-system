import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getEntity } from "@/lib/entities";
import { friendlyDbError, normalizeRecord } from "@/lib/data/crud";

export async function POST(req: Request, ctx: { params: Promise<{ entity: string }> }) {
  try {
    const s = await apiRequire("admin");
    const { entity } = await ctx.params;
    const def = getEntity(entity);
    if (!def) return Response.json({ error: "ไม่รู้จักประเภทข้อมูล" }, { status: 404 });
    const body = await req.json();
    const { record, errors } = normalizeRecord(def, body);
    if (errors.length) return Response.json({ error: errors.join("\n") }, { status: 400 });
    if (def.termScoped || def.key === "teacher_availability") record.term_id = body.term_id ?? null;
    if (def.termScoped && !record.term_id) return Response.json({ error: "กรุณาเลือกภาคเรียน" }, { status: 400 });
    if (def.key === "departments" && !record.code) record.code = record.name;
    if (def.key === "buildings" && !record.code) record.code = record.name;
    const sb = await createClient();
    const { data, error } = await sb.from(def.table).insert(record).select("id").single();
    if (error) return Response.json({ error: friendlyDbError(error.message) }, { status: 400 });
    await sb.from("audit_logs").insert({ actor_id: s.userId, action: "create", entity: def.table, entity_id: data.id, details: record });
    return Response.json({ id: data.id });
  } catch (e) {
    return apiError(e);
  }
}
