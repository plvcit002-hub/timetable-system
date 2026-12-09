import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { Empty, PageHeader } from "@/components/ui/misc";
import { AvailabilityForm } from "./form";

export const metadata = { title: "แจ้งเวลาไม่สะดวก" };

export default async function Availability() {
  const s = await requireRole("teacher");
  if (!s.teacherId) return <Empty title="บัญชียังไม่ได้ผูกกับข้อมูลครู" />;
  const sb = await createClient();
  const { data } = await sb.from("teacher_availability").select("id, day_of_week, start_time, end_time, reason, status, kind, created_at").eq("teacher_id", s.teacherId).order("day_of_week").order("start_time");
  return (
    <div>
      <PageHeader title="แจ้งช่วงเวลาที่ไม่สะดวกสอน" description="คำขอจะมีผลเมื่อผู้ดูแลระบบอนุมัติ และใช้ในการจัดตารางครั้งถัดไป" />
      <AvailabilityForm rows={data ?? []} />
    </div>
  );
}
