import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { commitImport } from "@/lib/import/service";
import { getEntity, type EntityKey } from "@/lib/entities";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const s = await apiRequire("admin");
    const { entity, mapping, rows, termId, skipInvalid, fileName, storagePath } = await req.json();
    if (!getEntity(entity)) return Response.json({ error: "กรุณาเลือกประเภทข้อมูล" }, { status: 400 });
    const sb = await createClient();
    const out = await commitImport(sb, s.userId, entity as EntityKey, mapping ?? {}, rows ?? [], termId ?? null, { skipInvalid: !!skipInvalid, fileName, storagePath });
    if (out.blocked) return Response.json({ error: out.blocked, validation: out.validation }, { status: 409 });
    return Response.json({ result: out.result, summary: out.validation.summary });
  } catch (e) {
    return apiError(e);
  }
}
