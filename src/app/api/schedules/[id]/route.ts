import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { buildProblem, loadRaw } from "@/lib/data/problem";
import { loadConstraints, settingsFromConstraints } from "@/lib/data/settings";
import { fetchAll } from "@/lib/data/fetch-all";
import { validateSchedule } from "@/lib/scheduler/validator";
import { toMinutes } from "@/lib/scheduler/util";

export const runtime = "nodejs";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Re-validate a stored schedule against the CURRENT data (evidence before publishing). */
async function revalidate(sb: Awaited<ReturnType<typeof createClient>>, schedule: Row) {
  const [raw, constraints, items] = await Promise.all([loadRaw(sb, schedule.term_id), loadConstraints(sb), fetchAll<Row>(sb, "schedule_items", "*", (q) => q.eq("schedule_id", schedule.id))]);
  const settings = settingsFromConstraints(constraints);
  const { input } = buildProblem(raw, { termId: schedule.term_id, mode: "all" }, settings, []);
  const report = validateSchedule(
    input,
    items.map((it) => ({ sectionId: it.section_id, meetingNo: it.meeting_no, teacherId: it.teacher_id, roomId: it.classroom_id, day: it.day_of_week, start: toMinutes(it.start_time), end: toMinutes(it.end_time), slotIds: it.slot_ids ?? [] })),
  );
  return report;
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const s = await apiRequire("admin");
    const { id } = await ctx.params;
    const { action } = (await req.json()) as { action: "save" | "publish" | "archive" | "validate" };
    const sb = await createClient();
    const { data: schedule } = await sb.from("schedules").select("*").eq("id", id).maybeSingle();
    if (!schedule) return Response.json({ error: "ไม่พบตาราง" }, { status: 404 });
    if (action === "validate" || action === "publish") {
      const report = await revalidate(sb, schedule);
      const unplaced = report.violations.filter((v) => v.code === "HOURS").length;
      await sb.from("schedules").update({ hard_violations: report.hardViolations, checks: report.checks, violations: report.violations.slice(0, 300), feasible: report.hardViolations === 0 }).eq("id", id);
      if (action === "validate") return Response.json({ report });
      if (report.hardViolations > 0)
        return Response.json({ error: `ไม่สามารถเผยแพร่ได้: พบการละเมิดข้อบังคับ ${report.hardViolations} รายการ (เช่น ${report.violations[0]?.message ?? ""})`, report, unplaced }, { status: 409 });
      const { error } = await sb.from("schedules").update({ status: "published", published_by: s.userId }).eq("id", id);
      if (error) return Response.json({ error: error.message }, { status: 409 });
      await sb.from("audit_logs").insert({ actor_id: s.userId, action: "publish", entity: "schedules", entity_id: id });
      return Response.json({ ok: true, report });
    }
    const status = action === "save" ? "saved" : "archived";
    const { error } = await sb.from("schedules").update({ status }).eq("id", id);
    if (error) return Response.json({ error: error.message }, { status: 400 });
    await sb.from("audit_logs").insert({ actor_id: s.userId, action, entity: "schedules", entity_id: id });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const s = await apiRequire("admin");
    const { id } = await ctx.params;
    const sb = await createClient();
    const { data } = await sb.from("schedules").select("status").eq("id", id).maybeSingle();
    if (data?.status === "published") return Response.json({ error: "ไม่สามารถลบตารางที่เผยแพร่อยู่ ให้เผยแพร่ตารางอื่นแทนก่อน" }, { status: 409 });
    const { error } = await sb.from("schedules").delete().eq("id", id);
    if (error) return Response.json({ error: error.message }, { status: 400 });
    await sb.from("audit_logs").insert({ actor_id: s.userId, action: "delete", entity: "schedules", entity_id: id });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
