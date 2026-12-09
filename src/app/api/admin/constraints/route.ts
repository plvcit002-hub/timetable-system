import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Update weights / params / toggles of the constraint registry. Core hard constraints cannot be disabled. */
const LOCKED = new Set(["no_overlap", "room_capacity", "room_suitability", "teacher_qualification", "teacher_unavailability", "blocked_time", "activity_window", "consecutive_practice", "teacher_max_hours", "hours_complete"]);

export async function PATCH(req: Request) {
  try {
    const s = await apiRequire("admin");
    const { updates } = (await req.json()) as { updates: { key: string; enabled?: boolean; is_hard?: boolean; weight?: number; params?: Record<string, unknown> }[] };
    const sb = await createClient();
    for (const u of updates) {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (u.weight != null) {
        if (!(u.weight >= 0 && u.weight <= 100)) return Response.json({ error: "น้ำหนักต้องอยู่ระหว่าง 0–100" }, { status: 400 });
        patch.weight = u.weight;
      }
      if (u.params) patch.params = u.params;
      if (!LOCKED.has(u.key)) {
        if (u.enabled != null) patch.enabled = u.enabled;
        if (u.is_hard != null && u.key === "travel_time") patch.is_hard = u.is_hard;
      }
      const { error } = await sb.from("scheduling_constraints").update(patch).eq("key", u.key);
      if (error) return Response.json({ error: error.message }, { status: 400 });
    }
    await sb.from("audit_logs").insert({ actor_id: s.userId, action: "update", entity: "scheduling_constraints", details: { updates } });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
