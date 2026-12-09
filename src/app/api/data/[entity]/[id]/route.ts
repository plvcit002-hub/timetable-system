import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getEntity } from "@/lib/entities";
import { friendlyDbError, normalizeRecord } from "@/lib/data/crud";

type Ctx = { params: Promise<{ entity: string; id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    const s = await apiRequire("admin");
    const { entity, id } = await ctx.params;
    const def = getEntity(entity);
    if (!def) return Response.json({ error: "ไม่รู้จักประเภทข้อมูล" }, { status: 404 });
    const { record, errors } = normalizeRecord(def, await req.json(), true);
    if (errors.length) return Response.json({ error: errors.join("\n") }, { status: 400 });
    const sb = await createClient();
    if (def.key === "academic_terms" && record.is_current === true) await sb.from("academic_terms").update({ is_current: false }).neq("id", id);
    const { error } = await sb.from(def.table).update(record).eq("id", id);
    if (error) return Response.json({ error: friendlyDbError(error.message) }, { status: 400 });
    await sb.from("audit_logs").insert({ actor_id: s.userId, action: "update", entity: def.table, entity_id: id, details: record });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    const s = await apiRequire("admin");
    const { entity, id } = await ctx.params;
    const def = getEntity(entity);
    if (!def) return Response.json({ error: "ไม่รู้จักประเภทข้อมูล" }, { status: 404 });
    const sb = await createClient();
    const { error } = await sb.from(def.table).delete().eq("id", id);
    if (error) return Response.json({ error: friendlyDbError(error.message) }, { status: 400 });
    await sb.from("audit_logs").insert({ actor_id: s.userId, action: "delete", entity: def.table, entity_id: id });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
