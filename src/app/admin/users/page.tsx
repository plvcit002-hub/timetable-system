import { createClient } from "@/lib/supabase/server";
import { fetchAll } from "@/lib/data/fetch-all";
import { PageHeader } from "@/components/ui/misc";
import { UsersManager } from "./manager";

export const metadata = { title: "บัญชีผู้ใช้" };
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function UsersPage() {
  const sb = await createClient();
  const [profiles, teachers, students] = await Promise.all([
    fetchAll<Row>(sb, "profiles", "id, role, full_name, teacher_id, student_id, created_at", (q) => q.order("created_at", { ascending: false })),
    fetchAll<Row>(sb, "teachers", "id, code, full_name, email", (q) => q.order("code")),
    fetchAll<Row>(sb, "students", "id, code, full_name, email", (q) => q.order("code")),
  ]);
  return (
    <div>
      <PageHeader title="บัญชีผู้ใช้และสิทธิ์" description="สร้างบัญชีเข้าระบบสำหรับผู้ดูแล ครู และนักเรียน — บทบาทกำหนดโดยผู้ดูแลเท่านั้น ผู้ใช้เปลี่ยนเองไม่ได้" />
      <UsersManager profiles={profiles} teachers={teachers} students={students} />
    </div>
  );
}
