import { createClient } from "@/lib/supabase/server";
import { loadConstraints, getAppSettings } from "@/lib/data/settings";
import { currentTerm } from "@/lib/data/common";
import { PageHeader } from "@/components/ui/misc";
import { SettingsForm } from "./form";

export const metadata = { title: "ตั้งค่าเงื่อนไข" };

export default async function SettingsPage() {
  const sb = await createClient();
  const [constraints, app, { terms, term }] = await Promise.all([loadConstraints(sb), getAppSettings(sb), currentTerm(sb)]);
  const { count } = term ? await sb.from("time_slots").select("id", { count: "exact", head: true }).eq("term_id", term.id) : { count: 0 };
  return (
    <div>
      <PageHeader title="ตั้งค่าเงื่อนไขการจัดตาราง" description="ข้อบังคับ (Hard) ระบบตรวจเสมอ • เงื่อนไขเพิ่มประสิทธิภาพ (Soft) ปรับน้ำหนักได้ • เพิ่มเงื่อนไขใหม่ได้ในตาราง scheduling_constraints" />
      <SettingsForm constraints={constraints} institution={app.institutionName} terms={terms.map((t) => ({ id: t.id, label: t.label }))} termId={term?.id ?? ""} slotCount={count ?? 0} />
    </div>
  );
}
