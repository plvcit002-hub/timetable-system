import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { defaultTimeSlots } from "@/lib/domain/derive";

/** Generate a standard week of periods (replaces the term's existing slots). */
export async function POST(req: Request) {
  try {
    await apiRequire("admin");
    const { termId, days, startHour, periodsMorning, periodsAfternoon, minutes, lunchMinutes } = await req.json();
    if (!termId) return Response.json({ error: "กรุณาเลือกภาคเรียน" }, { status: 400 });
    const sb = await createClient();
    const { count } = await sb.from("schedules").select("id", { count: "exact", head: true }).eq("term_id", termId);
    let slots = defaultTimeSlots(days ?? [1, 2, 3, 4, 5]);
    if (startHour != null) {
      const ds: number[] = days ?? [1, 2, 3, 4, 5];
      const len = Number(minutes ?? 60);
      const lunch = Number(lunchMinutes ?? 60);
      const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      slots = [];
      for (const d of ds) {
        let t = Number(startHour) * 60;
        let p = 1;
        for (let i = 0; i < Number(periodsMorning ?? 4); i++, p++, t += len) slots.push({ day: d, period: p, start: fmt(t), end: fmt(t + len), kind: "teach" });
        slots.push({ day: d, period: 45, start: fmt(t), end: fmt(t + lunch), kind: "break", label: "พักกลางวัน" });
        t += lunch;
        for (let i = 0; i < Number(periodsAfternoon ?? 4); i++, p++, t += len) slots.push({ day: d, period: p, start: fmt(t), end: fmt(t + len), kind: "teach" });
      }
    }
    const { error: delErr } = await sb.from("time_slots").delete().eq("term_id", termId);
    if (delErr) return Response.json({ error: delErr.message }, { status: 400 });
    const { error } = await sb.from("time_slots").insert(slots.map((s) => ({ term_id: termId, day_of_week: s.day, period_no: s.period, start_time: s.start, end_time: s.end, kind: s.kind, label: s.label ?? null })));
    if (error) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ created: slots.length, warning: count ? "ภาคเรียนนี้มีตารางที่สร้างไว้แล้ว ควรจัดตารางใหม่หลังเปลี่ยนคาบเวลา" : null });
  } catch (e) {
    return apiError(e);
  }
}
