import { apiError, apiRequire } from "@/lib/auth";
import { createAdminClient, createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/**
 * Admin creates login accounts (Supabase Auth admin API, service role on the server only).
 * Role and links go into app_metadata, which users cannot change; a DB trigger creates the profile.
 */
export async function POST(req: Request) {
  try {
    const s = await apiRequire("admin");
    const body = (await req.json()) as { email: string; password: string; role: "admin" | "teacher" | "student"; teacherId?: string; studentId?: string; fullName?: string };
    if (!body.email || !/^\S+@\S+\.\S+$/.test(body.email)) return Response.json({ error: "อีเมลไม่ถูกต้อง" }, { status: 400 });
    if (!body.password || body.password.length < 8) return Response.json({ error: "รหัสผ่านต้องยาวอย่างน้อย 8 ตัวอักษร" }, { status: 400 });
    if (!["admin", "teacher", "student"].includes(body.role)) return Response.json({ error: "บทบาทไม่ถูกต้อง" }, { status: 400 });
    if (body.role === "teacher" && !body.teacherId) return Response.json({ error: "กรุณาเลือกครูที่จะผูกกับบัญชี" }, { status: 400 });
    if (body.role === "student" && !body.studentId) return Response.json({ error: "กรุณาเลือกนักเรียนที่จะผูกกับบัญชี" }, { status: 400 });
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email: body.email,
      password: body.password,
      email_confirm: true,
      app_metadata: { role: body.role, teacher_id: body.teacherId ?? "", student_id: body.studentId ?? "" },
      user_metadata: { full_name: body.fullName ?? body.email },
    });
    if (error) return Response.json({ error: /already/i.test(error.message) ? "อีเมลนี้มีบัญชีอยู่แล้ว" : error.message }, { status: 400 });
    // make sure profile reflects the role even if the trigger was not installed yet
    await admin.from("profiles").upsert({ id: data.user.id, role: body.role, full_name: body.fullName ?? body.email, teacher_id: body.teacherId ?? null, student_id: body.studentId ?? null });
    const sb = await createClient();
    await sb.from("audit_logs").insert({ actor_id: s.userId, action: "create_user", entity: "profiles", entity_id: data.user.id, details: { email: body.email, role: body.role } });
    return Response.json({ id: data.user.id });
  } catch (e) {
    return apiError(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const s = await apiRequire("admin");
    const { id } = await req.json();
    if (id === s.userId) return Response.json({ error: "ไม่สามารถลบบัญชีของตนเองได้" }, { status: 400 });
    const admin = createAdminClient();
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ ok: true });
  } catch (e) {
    return apiError(e);
  }
}
