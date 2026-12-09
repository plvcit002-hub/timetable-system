import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { generateSectionsFromPlans } from "@/lib/import/service";

export async function POST(req: Request) {
  try {
    await apiRequire("admin");
    const { termId } = await req.json();
    const sb = await createClient();
    const n = await generateSectionsFromPlans(sb, termId || undefined);
    return Response.json({ created: n });
  } catch (e) {
    return apiError(e);
  }
}
