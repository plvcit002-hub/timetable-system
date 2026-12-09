import { createClient } from "@/lib/supabase/server";
import { currentTerm } from "@/lib/data/common";
import { loadConstraints, settingsFromConstraints } from "@/lib/data/settings";
import { fetchAll } from "@/lib/data/fetch-all";
import { PageHeader } from "@/components/ui/misc";
import { GenerateWizard } from "./wizard";

export const metadata = { title: "จัดตารางอัตโนมัติ" };
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function GeneratePage() {
  const sb = await createClient();
  const { terms, term } = await currentTerm(sb);
  const [departments, groups, subjects, teachers, buildings, rooms, constraints] = await Promise.all([
    fetchAll<Row>(sb, "departments", "id, name", (q) => q.order("name")),
    fetchAll<Row>(sb, "student_groups", "id, code, name, level, department_id", (q) => q.order("code")),
    fetchAll<Row>(sb, "subjects", "id, code, name, category, learning_type", (q) => q.order("code")),
    fetchAll<Row>(sb, "teachers", "id, code, full_name, department_id", (q) => q.order("code")),
    fetchAll<Row>(sb, "buildings", "id, name", (q) => q.order("name")),
    fetchAll<Row>(sb, "classrooms", "id, code, name, building_id", (q) => q.order("code")),
    loadConstraints(sb),
  ]);
  const settings = settingsFromConstraints(constraints);
  const opt = (rows: Row[], label: (r: Row) => string) => rows.map((r) => ({ id: r.id as string, label: label(r) }));
  return (
    <div>
      <PageHeader title="จัดตารางสอนอัตโนมัติ" description="กำหนดขอบเขตและตัวกรอง → ตรวจสรุป → ประมวลผล → เปรียบเทียบตัวเลือก → บันทึก/เผยแพร่" />
      <GenerateWizard
        terms={terms.map((t) => ({ id: t.id, label: t.label }))}
        defaultTerm={term?.id ?? ""}
        options={{
          departments: opt(departments, (r) => r.name),
          levels: [...new Set(groups.map((g) => g.level).filter(Boolean))].sort().map((l) => ({ id: l, label: l })),
          groups: opt(groups, (r) => `${r.code} ${r.name}`),
          subjects: opt(subjects, (r) => `${r.code} ${r.name}`),
          teachers: opt(teachers, (r) => `${r.code} ${r.full_name}`),
          categories: [...new Set(subjects.map((s) => s.category).filter(Boolean))].sort().map((c) => ({ id: c, label: c })),
          buildings: opt(buildings, (r) => r.name),
          rooms: opt(rooms, (r) => `${r.code} ${r.name}`),
        }}
        defaults={{ seed: settings.seed, candidates: settings.candidates, weights: settings.weights }}
        constraints={constraints.map((c) => ({ key: c.key, name: c.name, is_hard: c.is_hard, enabled: c.enabled, weight: Number(c.weight) }))}
      />
    </div>
  );
}
