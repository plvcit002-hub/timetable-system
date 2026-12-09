import { createClient } from "@/lib/supabase/server";
import { currentTerm } from "@/lib/data/common";
import { PageHeader } from "@/components/ui/misc";
import { ImportWizard } from "./wizard";

export const metadata = { title: "นำเข้าข้อมูล" };

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ entity?: string }> }) {
  const sp = await searchParams;
  const sb = await createClient();
  const { terms, term } = await currentTerm(sb);
  const { data: jobs } = await sb.from("import_jobs").select("id, entity, file_name, total_rows, inserted_rows, updated_rows, skipped_rows, created_at").order("created_at", { ascending: false }).limit(10);
  return (
    <div>
      <PageHeader title="นำเข้าข้อมูล (Import Wizard)" description="รองรับ CSV, Excel (.xlsx) และ JSON — อัปโหลดหลายไฟล์พร้อมกันได้ ระบบตรวจสอบทุกแถวก่อนบันทึก" />
      <ImportWizard terms={terms.map((t) => ({ id: t.id, label: t.label }))} defaultTerm={term?.id ?? null} initialEntity={sp.entity ?? null} jobs={jobs ?? []} />
    </div>
  );
}
