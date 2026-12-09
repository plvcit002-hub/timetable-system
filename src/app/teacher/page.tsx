import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { filterItems, loadTimetable, publishedScheduleId } from "@/lib/data/timetable";
import { Empty, PageHeader } from "@/components/ui/misc";
import { PersonalTimetable } from "@/components/timetable/personal";

export const metadata = { title: "ตารางสอนของฉัน" };

export default async function TeacherHome() {
  const s = await requireRole("teacher");
  if (!s.teacherId) return <Empty title="บัญชียังไม่ได้ผูกกับข้อมูลครู">กรุณาติดต่อผู้ดูแลระบบ</Empty>;
  const sb = await createClient();
  const sid = await publishedScheduleId(sb);
  const tt = sid ? await loadTimetable(sb, sid) : null;
  const term = tt?.term ? `ภาคเรียนที่ ${tt.term.semester}/${tt.term.academic_year}` : "";
  return (
    <div>
      <PageHeader title={`ตารางสอน ${s.fullName ?? ""}`} description={term ? `${term} • ตารางที่เผยแพร่แล้ว` : undefined} />
      {!tt ? <Empty title="ยังไม่มีตารางที่เผยแพร่">ผู้ดูแลระบบจะเผยแพร่ตารางหลังตรวจสอบเรียบร้อย</Empty> : <PersonalTimetable scheduleId={sid!} view="teacher" id={s.teacherId} items={filterItems(tt.items, "teacher", s.teacherId)} slots={tt.slots} perspective="teacher" />}
    </div>
  );
}
