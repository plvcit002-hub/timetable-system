"use client";
import { useRouter } from "next/navigation";
import { Select, Label } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";

type Opt = { id: string; label: string };
export function ReportFilters({ values, terms, schedules, departments, groups, teachers }: { values: Record<string, string>; terms: Opt[]; schedules: Opt[]; departments: Opt[]; groups: Opt[]; teachers: Opt[] }) {
  const router = useRouter();
  const go = (k: string, v: string) => {
    const p = new URLSearchParams({ ...values, [k]: v });
    for (const [kk, vv] of [...p.entries()]) if (!vv) p.delete(kk);
    if (k === "term") p.delete("schedule");
    router.push(`/admin/reports?${p}`);
  };
  const F = ({ k, label, opts, all }: { k: string; label: string; opts: Opt[]; all?: string }) => (
    <div className="space-y-1">
      <Label className="text-xs">{label}</Label>
      <Select className="h-9" value={values[k]} onChange={(e) => go(k, e.target.value)}>
        {all && <option value="">{all}</option>}
        {opts.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
  return (
    <Card>
      <CardContent className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <F k="term" label="ปีการศึกษา/ภาคเรียน" opts={terms} />
        <F k="schedule" label="ตาราง" opts={schedules} />
        <F k="department" label="แผนก" opts={departments} all="ทุกแผนก" />
        <F k="group" label="กลุ่มเรียน" opts={groups} all="ทุกกลุ่ม" />
        <F k="teacher" label="ครู" opts={teachers} all="ทุกคน" />
      </CardContent>
    </Card>
  );
}
