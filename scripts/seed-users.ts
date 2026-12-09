/**
 * Creates the three demo accounts through the Supabase Auth admin API (run locally, never in the browser).
 *   cp .env.example .env.local   # fill NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DEMO_PASSWORD
 *   npm run seed:users
 * Run it AFTER the migrations and supabase/seed.sql. Safe to re-run (existing accounts are updated).
 */
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env.local" });
config();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const password = process.env.DEMO_PASSWORD;
if (!url || !key) throw new Error("ต้องตั้งค่า NEXT_PUBLIC_SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY ใน .env.local");
if (!password || password.length < 8) throw new Error("ต้องตั้ง DEMO_PASSWORD (อย่างน้อย 8 ตัวอักษร) ใน .env.local");
const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

export const DEMO = [
  { email: "admin@demo.timetable.local", role: "admin" as const, fullName: "ผู้ดูแลระบบ (Demo)" },
  { email: "teacher@demo.timetable.local", role: "teacher" as const, teacherCode: "AUT-01" },
  { email: "student@demo.timetable.local", role: "student" as const, studentCode: "69201010101" },
];

async function main() {
  const { data: list } = await sb.auth.admin.listUsers({ perPage: 1000 });
  for (const d of DEMO) {
    let teacherId: string | null = null;
    let studentId: string | null = null;
    let fullName = "fullName" in d ? d.fullName : d.email;
    if ("teacherCode" in d) {
      const { data } = await sb.from("teachers").select("id, full_name").eq("code", d.teacherCode).maybeSingle();
      if (!data) throw new Error(`ไม่พบครูรหัส ${d.teacherCode} — รัน supabase/seed.sql ก่อน`);
      teacherId = data.id;
      fullName = data.full_name;
    }
    if ("studentCode" in d) {
      const { data } = await sb.from("students").select("id, full_name").eq("code", d.studentCode).maybeSingle();
      if (!data) throw new Error(`ไม่พบนักเรียนรหัส ${d.studentCode} — รัน supabase/seed.sql ก่อน`);
      studentId = data.id;
      fullName = data.full_name;
    }
    const app_metadata = { role: d.role, teacher_id: teacherId ?? "", student_id: studentId ?? "" };
    const existing = list?.users.find((u) => u.email === d.email);
    let id: string;
    if (existing) {
      const { error } = await sb.auth.admin.updateUserById(existing.id, { password, app_metadata, user_metadata: { full_name: fullName } });
      if (error) throw error;
      id = existing.id;
    } else {
      const { data, error } = await sb.auth.admin.createUser({ email: d.email, password, email_confirm: true, app_metadata, user_metadata: { full_name: fullName } });
      if (error) throw error;
      id = data.user.id;
    }
    const { error } = await sb.from("profiles").upsert({ id, role: d.role, full_name: fullName, teacher_id: teacherId, student_id: studentId });
    if (error) throw error;
    console.log(`✓ ${d.role.padEnd(7)} ${d.email}  (${fullName})`);
  }
  console.log("\nรหัสผ่านของทุกบัญชี = ค่า DEMO_PASSWORD ใน .env.local");
}
main().catch((e) => {
  console.error("✗", e.message ?? e);
  process.exit(1);
});
