import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { filterItems, loadTimetable, publishedScheduleId } from "@/lib/data/timetable";
import { Empty, PageHeader } from "@/components/ui/misc";
import { PersonalTimetable } from "@/components/timetable/personal";

export const metadata = { title: "ตารางกลุ่มเรียน" };

export default async function StudentGroup() {
  const s = await requireRole("student");
  if (!s.studentId) return <Empty title="บัญชียังไม่ได้ผูกกับข้อมูลนักเรียน" />;
  const sb = await createClient();
  const { data: st } = await sb.from("students").select("group_id, student_groups(code, name, size)").eq("id", s.studentId).maybeSingle();
  if (!st?.group_id) return <Empty title="ยังไม่ได้กำหนดกลุ่มเรียน" />;
  const sid = await publishedScheduleId(sb);
  const tt = sid ? await loadTimetable(sb, sid) : null;
  if (!tt) return <Empty title="ยังไม่มีตารางที่เผยแพร่" />;
  const g = st.student_groups as unknown as { code: string; name: string; size: number } | null;
  return (
    <div>
      <PageHeader title={`ตารางเรียนกลุ่ม ${g?.code ?? ""}`} description={`${g?.name ?? ""} • ผู้เรียน ${g?.size ?? "-"} คน`} />
      <PersonalTimetable scheduleId={sid!} view="group" id={st.group_id} items={filterItems(tt.items, "group", st.group_id)} slots={tt.slots} perspective="group" />
    </div>
  );
}
