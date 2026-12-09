import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loadTimetable, publishedScheduleId } from "@/lib/data/timetable";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, PageHeader, Stat } from "@/components/ui/misc";
import { SimpleBar } from "@/components/charts";
import { Scale, TrendingUp, User } from "lucide-react";

export const metadata = { title: "ภาระงานในแผนก" };

export default async function Workload() {
  const s = await requireRole("teacher");
  if (!s.teacherId) return <Empty title="บัญชียังไม่ได้ผูกกับข้อมูลครู" />;
  const sb = await createClient();
  const { data: me } = await sb.from("teachers").select("department_id, departments(name)").eq("id", s.teacherId).maybeSingle();
  const { data: peers } = await sb.from("teachers").select("id, code, full_name").eq("department_id", me?.department_id ?? "");
  const sid = await publishedScheduleId(sb);
  const tt = sid ? await loadTimetable(sb, sid) : null;
  if (!tt) return <Empty title="ยังไม่มีตารางที่เผยแพร่" />;
  const hours = new Map<string, number>();
  for (const i of tt.items) if (i.teacherId) hours.set(i.teacherId, (hours.get(i.teacherId) ?? 0) + (i.end - i.start) / 60);
  const rows = (peers ?? []).map((p) => ({ name: p.id === s.teacherId ? `${p.code} (ฉัน)` : p.code, hours: hours.get(p.id) ?? 0 })).sort((a, b) => b.hours - a.hours);
  const vals = rows.map((r) => r.hours);
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
  const sd = vals.length ? Math.sqrt(vals.reduce((a, b) => a + (b - avg) ** 2, 0) / vals.length) : 0;
  const mine = hours.get(s.teacherId) ?? 0;
  return (
    <div>
      <PageHeader title="ภาระงานสอนในแผนก" description={`${(me?.departments as { name?: string } | null)?.name ?? ""} • เปรียบเทียบจากตารางที่เผยแพร่ (แสดงเฉพาะรหัสครู)`} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="ภาระงานของฉัน" value={`${mine} ชม.`} icon={User} />
        <Stat label="ค่าเฉลี่ยแผนก" value={`${avg.toFixed(1)} ชม.`} icon={TrendingUp} tone="slate" />
        <Stat label="ส่วนเบี่ยงเบนมาตรฐาน" value={sd.toFixed(2)} icon={Scale} tone={sd <= 3 ? "success" : "warning"} hint={sd <= 3 ? "กระจายภาระงานสมดุล" : "ภาระงานยังต่างกันมาก"} />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>ชั่วโมงสอนต่อสัปดาห์ของครูในแผนก</CardTitle>
        </CardHeader>
        <CardContent>
          <SimpleBar data={rows} dataKey="hours" nameKey="name" unit=" ชม." />
        </CardContent>
      </Card>
    </div>
  );
}
