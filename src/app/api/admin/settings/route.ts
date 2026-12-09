import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function PATCH(req: Request) {
  try {
    await apiRequire("admin");
    const body = (await req.json()) as Record<string, string>;
    const sb = await createClient();
    for (const key of ["institution_name", "institution_short"]) {
      if (body[key] == null) continue;
      const { error } = await sb.from("app_settings").upsert({ key, value: String(body[key]).slice(0, 200), updated_at: new Date().toISOString() });
      if (error) return Response.json({ error: error.message }, { status: 400 });
    }
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
