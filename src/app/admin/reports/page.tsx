import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { loadTimetable, publishedScheduleId } from "@/lib/data/timetable";
import { computeAnalytics } from "@/lib/data/analytics";
import { currentTerm } from "@/lib/data/common";
import { PageHeader, Empty, Stat, ScoreRing } from "@/components/ui/misc";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { WorkloadChart, SimpleBar } from "@/components/charts";
import { ReportFilters } from "./filters";
import { DAY_TH, cn } from "@/lib/utils";

export const metadata = { title: "รายงานและวิเคราะห์" };

export default async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const sb = await createClient();
  const { terms, term } = await currentTerm(sb, sp.term);
  const id = sp.schedule ?? (await publishedScheduleId(sb, term?.id));
  const { data: schedules } = await sb.from("schedules").select("id, name, status, term_id").neq("status", "archived").order("created_at", { ascending: false }).limit(50);
  if (!id) return <Empty title="ยังไม่มีตารางสำหรับสร้างรายงาน">จัดตารางและเผยแพร่ก่อน</Empty>;
  const tt = await loadTimetable(sb, id);
  if (!tt) return <Empty title="ไม่พบตาราง" />;
  const [{ data: depts }, { count: roomCount }, { data: groups }, { data: teachers }] = await Promise.all([
    sb.from("departments").select("id, name").order("name"),
    sb.from("classrooms").select("id", { count: "exact", head: true }),
    sb.from("student_groups").select("id, code, name").order("code"),
    sb.from("teachers").select("id, code, full_name").order("code"),
  ]);
  const dn = new Map((depts ?? []).map((d) => [d.id, d.name]));
  let items = tt.items;
  if (sp.department) items = items.filter((i) => i.departmentId === sp.department || i.teacherDepartmentId === sp.department);
  if (sp.group) items = items.filter((i) => i.groupId === sp.group);
  if (sp.teacher) items = items.filter((i) => i.teacherId === sp.teacher);
  const a = computeAnalytics(items, tt.slots, roomCount ?? 0);
  const s = tt.schedule;
  const before = new Map(((s.workload_before ?? []) as { teacherId: string; hours: number }[]).map((w) => [w.teacherId, w.hours]));
  const wl = ((s.workload_after ?? []) as { teacherId: string; code: string; name: string; departmentId: string; hours: number }[])
    .filter((w) => (!sp.department || w.departmentId === sp.department) && (!sp.teacher || w.teacherId === sp.teacher))
    .filter((w) => w.hours > 0 || (before.get(w.teacherId) ?? 0) > 0)
    .map((w) => ({ name: w.code, full: w.name, dept: dn.get(w.departmentId) ?? "-", before: before.get(w.teacherId) ?? 0, after: w.hours }));
  const checks = (s.checks ?? []) as { checked: number; failed: number }[];
  const checked = checks.reduce((x, c) => x + c.checked, 0);
  const failed = checks.reduce((x, c) => x + c.failed, 0);
  const hardScore = checked ? Math.round((1000 * (checked - failed)) / checked) / 10 : 100;
  const maxT = a.teachers[0];
  const minT = a.teachers[a.teachers.length - 1];
  const maxHeat = Math.max(1, ...a.heat.map((h) => h.roomsInUse));
  const days = [...new Set(a.heat.map((h) => h.day))].sort();
  const periods = [...new Set(a.heat.map((h) => h.period))].sort((x, y) => x - y);
  return (
    <div className="space-y-6">
      <PageHeader
        title="รายงานและวิเคราะห์ประสิทธิภาพ"
        description={tt.schedule.name}
        actions={
          <Button variant="outline" asChild>
            <Link href={`/api/export/xlsx?schedule=${id}&view=teacher`}>
              <FileSpreadsheet /> ส่งออกรายงาน Excel
            </Link>
          </Button>
        }
      />
      <ReportFilters
        values={{ term: term?.id ?? "", schedule: id, department: sp.department ?? "", group: sp.group ?? "", teacher: sp.teacher ?? "" }}
        terms={terms.map((t) => ({ id: t.id, label: t.label }))}
        schedules={(schedules ?? []).map((x) => ({ id: x.id, label: `${x.name}${x.status === "published" ? " (เผยแพร่)" : ""}` }))}
        departments={(depts ?? []).map((d) => ({ id: d.id, label: d.name }))}
        groups={(groups ?? []).map((g) => ({ id: g.id, label: `${g.code} ${g.name}` }))}
        teachers={(teachers ?? []).map((t) => ({ id: t.id, label: `${t.code} ${t.full_name}` }))}
      />

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-800">12.4 คุณภาพตาราง (Schedule Quality)</h2>
        <div className="grid gap-4 md:grid-cols-[200px_1fr]">
          <Card>
            <CardContent className="flex justify-center p-5">
              <ScoreRing value={Number(s.overall_score)} size={120} label="Overall Quality" />
            </CardContent>
          </Card>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="จำนวนข้อผิดพลาด (Hard)" value={s.hard_violations + s.unplaced_count} tone={s.hard_violations + s.unplaced_count ? "danger" : "success"} />
            <Stat label="ข้อจำกัดที่ผ่าน" value={`${(checked - failed).toLocaleString()}/${checked.toLocaleString()}`} tone="success" />
            <Stat label="Hard Constraint Score" value={hardScore} tone={hardScore === 100 ? "success" : "danger"} />
            <Stat label="Soft Constraint Score" value={Number(s.overall_score).toFixed(1)} />
            <Stat label="Workload Balance Score" value={s.scores?.workload} />
            <Stat label="Building Transition Score" value={s.scores?.building} />
            <Stat label="Gap Time Score" value={s.scores?.gap} />
            <Stat label="Resource / Distribution" value={`${s.scores?.resource} / ${s.scores?.distribution}`} />
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-800">12.1 ภาระงานครู (Teacher Workload)</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="ภาระงานสูงสุด" value={maxT ? `${maxT.hours} ชม.` : "-"} hint={maxT?.name} tone="warning" />
          <Stat label="ภาระงานต่ำสุด" value={minT ? `${minT.hours} ชม.` : "-"} hint={minT?.name} tone="slate" />
          <Stat label="ความแตกต่าง (สูงสุด−ต่ำสุด)" value={maxT && minT ? `${maxT.hours - minT.hours} ชม.` : "-"} />
          <Stat label="จำนวนครูที่มีคาบสอน" value={a.teachers.length} />
        </div>
        <Card>
          <CardHeader>
            <CardTitle>เปรียบเทียบก่อนและหลังการจัดตาราง</CardTitle>
          </CardHeader>
          <CardContent>
            <WorkloadChart data={wl} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>ชั่วโมงสอนเฉลี่ยรายแผนก</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-primary-50 text-left text-primary-dark">
                <tr>
                  <th className="px-3 py-2">แผนก</th>
                  <th className="px-3 py-2">จำนวนครู</th>
                  <th className="px-3 py-2">เฉลี่ย (ชม.)</th>
                  <th className="px-3 py-2">สูงสุด</th>
                  <th className="px-3 py-2">ต่ำสุด</th>
                  <th className="px-3 py-2">ส่วนต่าง</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {a.deptStats.map((d) => (
                  <tr key={d.dept}>
                    <td className="px-3 py-2">{dn.get(d.dept) ?? d.dept}</td>
                    <td className="px-3 py-2">{d.count}</td>
                    <td className="px-3 py-2 font-semibold">{d.avg}</td>
                    <td className="px-3 py-2">{d.max}</td>
                    <td className="px-3 py-2">{d.min}</td>
                    <td className="px-3 py-2">{d.spread}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-800">12.2 การใช้ห้องเรียน (Classroom Utilization)</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="ห้องที่ถูกใช้งาน" value={`${a.roomsUsed}/${roomCount ?? 0}`} />
          <Stat label="อัตราการใช้ห้องเฉลี่ย" value={`${a.rooms.length ? (a.rooms.reduce((x, r) => x + r.utilization, 0) / a.rooms.length).toFixed(1) : 0}%`} />
          <Stat label="ใช้มากที่สุด" value={a.rooms[0] ? `${a.rooms[0].utilization}%` : "-"} hint={a.rooms[0] ? `${a.rooms[0].code} ${a.rooms[0].name}` : ""} />
          <Stat label="ใช้น้อยที่สุด" value={a.rooms.at(-1) ? `${a.rooms.at(-1)!.utilization}%` : "-"} hint={a.rooms.at(-1) ? `${a.rooms.at(-1)!.code} ${a.rooms.at(-1)!.name}` : ""} />
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>อัตราการใช้ห้อง (%)</CardTitle>
            </CardHeader>
            <CardContent>
              <SimpleBar data={a.rooms} dataKey="utilization" nameKey="code" unit="%" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>จำนวนห้องที่ใช้งานในแต่ละคาบ</CardTitle>
              <CardDescription>ช่องสีอ่อน = ช่วงเวลาที่มีการใช้งานน้อย/ว่าง</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-center text-xs">
                <thead>
                  <tr>
                    <th className="p-1"></th>
                    {periods.map((p) => (
                      <th key={p} className="p-1 text-muted">
                        คาบ {p}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {days.map((d) => (
                    <tr key={d}>
                      <td className="p-1 text-left font-medium">{DAY_TH[d]}</td>
                      {periods.map((p) => {
                        const h = a.heat.find((x) => x.day === d && x.period === p);
                        const v = h?.roomsInUse ?? 0;
                        return (
                          <td key={p} className="p-0.5">
                            <div className={cn("rounded py-2 font-semibold", v === 0 && "text-slate-400")} style={{ background: `rgba(249,115,22,${0.08 + (0.85 * v) / maxHeat})`, color: v / maxHeat > 0.55 ? "white" : undefined }}>
                              {v}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-800">12.3 ประสิทธิภาพตารางเรียนของผู้เรียน</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="คาบว่างเฉลี่ย/วัน" value={(a.groups.reduce((x, g) => x + g.gapPerDay, 0) / Math.max(1, a.groups.length)).toFixed(2)} hint="ชั่วโมงต่อกลุ่มต่อวัน" />
          <Stat label="เปลี่ยนอาคารรวม" value={a.groups.reduce((x, g) => x + g.transitions, 0)} hint="ครั้ง/สัปดาห์" />
          <Stat label="เวลารอเรียนเฉลี่ย" value={`${Math.round(a.groups.reduce((x, g) => x + g.avgWaitMin, 0) / Math.max(1, a.groups.length))} นาที`} />
          <Stat label="ความต่อเนื่องเฉลี่ย" value={`${(a.groups.reduce((x, g) => x + g.continuity, 0) / Math.max(1, a.groups.length)).toFixed(1)}%`} />
        </div>
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-sm">
            <thead className="bg-primary-50 text-left text-primary-dark">
              <tr>
                <th className="px-3 py-2">กลุ่มเรียน</th>
                <th className="px-3 py-2">วันที่มีเรียน</th>
                <th className="px-3 py-2">คาบว่างรวม (ชม.)</th>
                <th className="px-3 py-2">คาบว่าง/วัน</th>
                <th className="px-3 py-2">เปลี่ยนอาคาร</th>
                <th className="px-3 py-2">รอเรียนเฉลี่ย (นาที)</th>
                <th className="px-3 py-2">เรียนสูงสุด/วัน</th>
                <th className="px-3 py-2">คะแนนความต่อเนื่อง</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {a.groups.map((g) => (
                <tr key={g.id}>
                  <td className="px-3 py-2">
                    {g.code} <span className="text-muted">{g.name}</span>
                  </td>
                  <td className="px-3 py-2">{g.days}</td>
                  <td className="px-3 py-2">{g.gapHours}</td>
                  <td className="px-3 py-2">{g.gapPerDay}</td>
                  <td className="px-3 py-2">{g.transitions}</td>
                  <td className="px-3 py-2">{g.avgWaitMin}</td>
                  <td className="px-3 py-2">{g.maxDailyHours}</td>
                  <td className="px-3 py-2 font-semibold text-primary-dark">{g.continuity}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>
    </div>
  );
}
