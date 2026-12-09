import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadTimetable, publishedScheduleId, studentItems } from "@/lib/data/timetable";
import { Empty, PageHeader } from "@/components/ui/misc";
import { PersonalTimetable } from "@/components/timetable/personal";

export const metadata = { title: "ตารางเรียนของฉัน" };

export default async function StudentHome() {
  const s = await requireRole("student");
  if (!s.studentId) return <Empty title="บัญชียังไม่ได้ผูกกับข้อมูลนักเรียน">กรุณาติดต่อผู้ดูแลระบบ</Empty>;
  const sb = await createClient();
  const sid = await publishedScheduleId(sb);
  const tt = sid ? await loadTimetable(sb, sid) : null;
  if (!tt) return <Empty title="ยังไม่มีตารางที่เผยแพร่" />;
  const r = await studentItems(sb, tt.items, s.studentId);
  if (!r) return <Empty title="ไม่พบข้อมูลนักเรียน" />;
  const g = r.student.student_groups;
  return (
    <div>
      <PageHeader title={`ตารางเรียน ${r.student.full_name}`} description={`รหัส ${r.student.code}${g ? ` • กลุ่ม ${g.code} ${g.name ?? ""}` : ""} • ภาคเรียนที่ ${tt.term?.semester}/${tt.term?.academic_year}`} />
      <PersonalTimetable scheduleId={sid!} view="student" id={s.studentId} items={r.items} slots={tt.slots} perspective="student" />
    </div>
  );
}
