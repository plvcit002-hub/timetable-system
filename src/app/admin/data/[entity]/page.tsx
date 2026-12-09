import { notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getEntity, ENTITIES, type EntityKey } from "@/lib/entities";
import { fetchAll } from "@/lib/data/fetch-all";
import { currentTerm } from "@/lib/data/common";
import { PageHeader } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { DataManager } from "./manager";
import { Upload, ArrowLeft } from "lucide-react";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const LABEL_SELECT: Partial<Record<EntityKey, string>> = {
  teachers: "id, code, full_name",
  students: "id, code, full_name",
  subjects: "id, code, name",
  student_groups: "id, code, name",
  classrooms: "id, code, name",
  departments: "id, code, name",
  buildings: "id, code, name",
};

export default async function EntityPage({ params, searchParams }: { params: Promise<{ entity: string }>; searchParams: Promise<{ term?: string }> }) {
  const { entity } = await params;
  const sp = await searchParams;
  const def = getEntity(entity);
  if (!def) notFound();
  const sb = await createClient();
  const { terms, term } = await currentTerm(sb, sp.term);
  const termFiltered = def.termScoped;
  const rows = await fetchAll<Row>(sb, def.table, "*", (q) => {
    let qq = q;
    if (termFiltered && term) qq = qq.eq("term_id", term.id);
    return qq.order(def.orderBy, { ascending: true });
  });
  // reference options for selects and labels
  const refs: Record<string, { id: string; label: string }[]> = {};
  for (const f of def.fields.filter((f) => f.type === "ref")) {
    const target = f.ref!.entity;
    if (target === "course_sections") {
      const secs = await fetchAll<Row>(sb, "course_sections", "id, section_code, subjects(code, name), student_groups(code)", (q) => (term ? q.eq("term_id", term.id) : q));
      refs[f.key] = secs.map((s) => ({ id: s.id, label: `${s.subjects?.code} ${s.subjects?.name} • ${s.student_groups?.code ?? "-"} • ตอน ${s.section_code}` }));
      continue;
    }
    const sel = LABEL_SELECT[target] ?? "id, code, name";
    const list = await fetchAll<Row>(sb, ENTITIES[target].table, sel, (q) => q.order("code"));
    refs[f.key] = list.map((r) => ({ id: r.id, label: `${r.code ?? ""} ${r.full_name ?? r.name ?? ""}`.trim() }));
  }
  return (
    <div>
      <PageHeader
        title={def.label}
        description={def.description}
        actions={
          <>
            <Button variant="ghost" asChild>
              <Link href="/admin/data">
                <ArrowLeft /> ข้อมูลทั้งหมด
              </Link>
            </Button>
            {def.importable && (
              <Button variant="outline" asChild>
                <Link href={`/admin/import?entity=${def.key}`}>
                  <Upload /> นำเข้าจากไฟล์
                </Link>
              </Button>
            )}
          </>
        }
      />
      <DataManager entity={def.key} rows={rows} refs={refs} terms={terms.map((t) => ({ id: t.id, label: t.label }))} termId={term?.id ?? null} />
    </div>
  );
}
