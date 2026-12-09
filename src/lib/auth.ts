import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";

export type Role = "admin" | "teacher" | "student";
export interface SessionProfile {
  userId: string;
  email: string | null;
  role: Role;
  fullName: string | null;
  teacherId: string | null;
  studentId: string | null;
}

/** Reads the user from Supabase Auth (verified with the auth server) and their profile row. */
export async function getSession(): Promise<SessionProfile | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const { data: p } = await supabase.from("profiles").select("role, full_name, teacher_id, student_id").eq("id", data.user.id).maybeSingle();
  if (!p) return null;
  return { userId: data.user.id, email: data.user.email ?? null, role: p.role as Role, fullName: p.full_name, teacherId: p.teacher_id, studentId: p.student_id };
}

/** For pages: redirect when not signed in or role not allowed. */
export async function requireRole(...roles: Role[]): Promise<SessionProfile> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (roles.length && !roles.includes(s.role)) redirect(homeFor(s.role));
  return s;
}

export function homeFor(role: Role) {
  return role === "admin" ? "/admin" : role === "teacher" ? "/teacher" : "/student";
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** For API routes: throws 401/403 instead of redirecting. */
export async function apiRequire(...roles: Role[]) {
  const s = await getSession();
  if (!s) throw new HttpError(401, "กรุณาเข้าสู่ระบบ");
  if (roles.length && !roles.includes(s.role)) throw new HttpError(403, "ไม่มีสิทธิ์เข้าถึงข้อมูลนี้");
  return s;
}

export function apiError(e: unknown) {
  const status = e instanceof HttpError ? e.status : 500;
  const message = e instanceof Error ? e.message : "เกิดข้อผิดพลาดที่ไม่คาดคิด";
  if (status === 500) console.error(e);
  return Response.json({ error: message }, { status });
}
