import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { runValidation } from "@/lib/import/service";
import { getEntity, type EntityKey } from "@/lib/entities";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    await apiRequire("admin");
    const { entity, mapping, rows, termId } = await req.json();
    if (!getEntity(entity)) return Response.json({ error: "กรุณาเลือกประเภทข้อมูล" }, { status: 400 });
    const sb = await createClient();
    const result = await runValidation(sb, entity as EntityKey, mapping ?? {}, rows ?? [], termId ?? null);
    return Response.json(result);
  } catch (e) {
    return apiError(e);
  }
}
