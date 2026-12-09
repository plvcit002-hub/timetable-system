import { notFound } from "next/navigation";
import { CheckCircle2, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { loadTimetable } from "@/lib/data/timetable";
import { explorerOptions } from "@/lib/data/common";
import { PageHeader, ScoreRing, Alert } from "@/components/ui/misc";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TimetableExplorer } from "@/components/timetable/explorer";
import { ScheduleActions } from "@/components/schedule/actions";
import { WorkloadChart } from "@/components/charts";
import { cn, thDate } from "@/lib/utils";

export default async function ScheduleDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await createClient();
  const tt = await loadTimetable(sb, id);
  if (!tt) notFound();
  const s = tt.schedule;
  const { data: depts } = await sb.from("departments").select("id, name");
  const dn = new Map((depts ?? []).map((d) => [d.id, d.name]));
  const before = new Map(((s.workload_before ?? []) as { teacherId: string; hours: number }[]).map((w) => [w.teacherId, w.hours]));
  const workload = ((s.workload_after ?? []) as { teacherId: string; code: string; name: string; departmentId: string; hours: number; maxHours: number }[])
    .filter((w) => w.hours > 0 || (before.get(w.teacherId) ?? 0) > 0)
    .map((w) => ({ name: w.code, full: w.name, dept: dn.get(w.departmentId) ?? "-", before: before.get(w.teacherId) ?? 0, after: w.hours, max: w.maxHours }));
  const scoreItems: [string, number][] = [
    ["Workload Balance Score", s.scores?.workload],
    ["Gap Time Score", s.scores?.gap],
    ["Building Transition Score", s.scores?.building],
    ["Resource Efficiency", s.scores?.resource],
    ["Distribution Quality", s.scores?.distribution],
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={s.name} description={`สร้างเมื่อ ${thDate(s.created_at)} • seed ${s.seed}${s.published_at ? ` • เผยแพร่ ${thDate(s.published_at)}` : ""}`} actions={<ScheduleActions id={s.id} status={s.status} feasible={s.feasible} />} />
      {s.reason && <Alert tone={s.feasible ? "success" : "danger"}>{s.reason}</Alert>}
      <div className="grid gap-4 lg:grid-cols-[240px_1fr]">
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-6">
            <ScoreRing value={Number(s.overall_score)} size={130} label="Overall Quality Score" />
            <Badge variant={s.feasible ? "success" : "danger"}>{s.feasible ? "Hard Constraints ผ่าน 100%" : `ละเมิด ${s.hard_violations + s.unplaced_count} รายการ`}</Badge>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>คะแนน Soft Constraint และตัวชี้วัด</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {scoreItems.map(([l, v]) => (
              <div key={l} className="rounded-lg border p-3">
                <div className="text-xs text-muted">{l}</div>
                <div className="text-2xl font-bold text-primary-dark">{v ?? "-"}</div>
              </div>
            ))}
            <div className="rounded-lg bg-slate-50 p-3 text-sm">คาบว่างรวม {s.metrics?.totalGapHours} ชม.</div>
            <div className="rounded-lg bg-slate-50 p-3 text-sm">เปลี่ยนอาคาร {s.metrics?.buildingTransitions} ครั้ง ({s.metrics?.totalWalkMinutes} นาที)</div>
            <div className="rounded-lg bg-slate-50 p-3 text-sm">อัตราใช้ที่นั่ง {s.metrics?.avgRoomFit}%</div>
            <div className="rounded-lg bg-slate-50 p-3 text-sm">วิชาเดียวกันซ้ำวัน {s.metrics?.sameDayRepeats}</div>
            <div className="rounded-lg bg-slate-50 p-3 text-sm">วันครูสอนเกินกำหนด {s.metrics?.teacherOverloadDays}</div>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>หลักฐานการตรวจสอบ Hard Constraints</CardTitle>
          <CardDescription>ตรวจด้วยตัวตรวจสอบอิสระ (ไม่ใช้โค้ดเดียวกับตัวจัดตาราง) กด &quot;ตรวจซ้ำ&quot; เพื่อตรวจกับข้อมูลล่าสุด</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {((s.checks ?? []) as { code: string; label: string; checked: number; failed: number }[]).map((k) => (
              <div key={k.code} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm", k.failed ? "border-red-200 bg-red-50" : "border-green-200 bg-green-50/50")}>
                {k.failed ? <XCircle className="h-4 w-4 text-danger" /> : <CheckCircle2 className="h-4 w-4 text-success" />}
                <span className="flex-1">{k.label}</span>
                <span className="text-xs text-muted">{k.failed ? `ผิด ${k.failed}/${k.checked}` : `ตรวจ ${k.checked}`}</span>
              </div>
            ))}
          </div>
          {[...((s.unplaced ?? []) as { message: string; suggestion?: string }[]), ...((s.violations ?? []) as { message: string; suggestion?: string }[])].length > 0 && (
            <Alert tone="danger" title="รายการที่ต้องแก้ไข" className="mt-4">
              <ul className="list-disc space-y-1 pl-5">
                {[...(s.unplaced ?? []), ...(s.violations ?? [])].slice(0, 50).map((v: { message: string; suggestion?: string }, i: number) => (
                  <li key={i}>
                    {v.message}
                    {v.suggestion && <span className="text-slate-600"> → {v.suggestion}</span>}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>ภาระงานครู: ก่อน vs หลังจัดตาราง</CardTitle>
          <CardDescription>&quot;ก่อน&quot; = มอบหมายแบบเติมทีละคนจนเต็ม (ไม่ปรับสมดุล) • &quot;หลัง&quot; = ผลจากระบบ</CardDescription>
        </CardHeader>
        <CardContent>
          <WorkloadChart data={workload} />
        </CardContent>
      </Card>
      <TimetableExplorer scheduleId={s.id} items={tt.items} slots={tt.slots} options={explorerOptions(tt.items)} />
    </div>
  );
}
