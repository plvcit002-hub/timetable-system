import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Teachers submit "not available" requests (pending until an admin approves). RLS enforces ownership. */
export async function POST(req: Request) {
  try {
    const s = await apiRequire("teacher");
    if (!s.teacherId) return Response.json({ error: "บัญชีนี้ยังไม่ได้ผูกกับข้อมูลครู" }, { status: 400 });
    const b = await req.json();
    const day = Number(b.day_of_week);
    if (!(day >= 1 && day <= 7)) return Response.json({ error: "กรุณาเลือกวัน" }, { status: 400 });
    if (!/^\d{2}:\d{2}$/.test(b.start_time) || !/^\d{2}:\d{2}$/.test(b.end_time) || b.end_time <= b.start_time) return Response.json({ error: "ช่วงเวลาไม่ถูกต้อง" }, { status: 400 });
    const sb = await createClient();
    const { data: term } = await sb.from("academic_terms").select("id").eq("is_current", true).maybeSingle();
    const { error } = await sb.from("teacher_availability").insert({ teacher_id: s.teacherId, term_id: term?.id ?? null, day_of_week: day, start_time: b.start_time, end_time: b.end_time, reason: String(b.reason ?? "").slice(0, 300), status: "pending", created_by: s.userId });
    if (error) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(req: Request) {
  try {
    await apiRequire("teacher");
    const { id } = await req.json();
    const sb = await createClient();
    const { error, count } = await sb.from("teacher_availability").delete({ count: "exact" }).eq("id", id);
    if (error) return Response.json({ error: error.message }, { status: 400 });
    if (!count) return Response.json({ error: "ลบได้เฉพาะคำขอที่ยังรออนุมัติของตนเอง" }, { status: 403 });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
