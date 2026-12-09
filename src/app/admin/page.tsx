import Link from "next/link";
import { Users, GraduationCap, BookOpen, DoorOpen, UserRound, Layers, CheckCircle2, Circle, Wand2, Upload, CalendarRange, AlertTriangle } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { currentTerm } from "@/lib/data/common";
import { PageHeader, Stat, Alert, ScoreRing } from "@/components/ui/misc";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { thDate } from "@/lib/utils";

export const metadata = { title: "แดชบอร์ดผู้ดูแลระบบ" };

export default async function AdminDashboard() {
  const sb = await createClient();
  const { term } = await currentTerm(sb);
  const count = async (t: string, f?: (q: any) => any) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    let q = sb.from(t).select("id", { count: "exact", head: true });
    if (f) q = f(q);
    return (await q).count ?? 0;
  };
  const [teachers, students, groups, subjects, rooms, sections, slots, pending] = await Promise.all([
    count("teachers"),
    count("students"),
    count("student_groups"),
    count("subjects"),
    count("classrooms"),
    term ? count("course_sections", (q) => q.eq("term_id", term.id)) : 0,
    term ? count("time_slots", (q) => q.eq("term_id", term.id)) : 0,
    count("teacher_availability", (q) => q.eq("status", "pending")),
  ]);
  const { data: published } = term ? await sb.from("schedules").select("id, name, overall_score, published_at, scores").eq("term_id", term.id).eq("status", "published").maybeSingle() : { data: null };
  const { data: runs } = await sb.from("schedule_runs").select("id, status, started_at, duration_ms, reason, summary").order("started_at", { ascending: false }).limit(5);
  const { data: drafts } = term ? await sb.from("schedules").select("id", { count: "exact" }).eq("term_id", term.id).in("status", ["draft", "saved"]) : { data: [] };
  const steps = [
    { label: "นำเข้าข้อมูล", done: teachers > 0 && subjects > 0 && rooms > 0 && groups > 0, href: "/admin/import" },
    { label: "ตรวจสอบข้อมูล / คาบเวลา", done: slots > 0 && sections > 0, href: "/admin/data/course_sections" },
    { label: "กำหนดตัวกรองและเงื่อนไข", done: (runs ?? []).length > 0, href: "/admin/settings" },
    { label: "จัดตารางอัตโนมัติ", done: (runs ?? []).length > 0, href: "/admin/generate" },
    { label: "ตรวจข้อบังคับ / พรีวิว / บันทึก", done: (drafts ?? []).length > 0 || !!published, href: "/admin/schedules" },
    { label: "เผยแพร่", done: !!published, href: "/admin/schedules" },
    { label: "ส่งออก PDF", done: !!published, href: "/admin/timetable" },
  ];
  return (
    <div>
      <PageHeader
        title="แดชบอร์ด"
        description={term ? `ภาคเรียนที่ ${term.semester}/${term.academic_year}` : "ยังไม่มีภาคเรียน — เริ่มจากการนำเข้าข้อมูล"}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/admin/import">
                <Upload /> นำเข้าข้อมูล
              </Link>
            </Button>
            <Button asChild>
              <Link href="/admin/generate">
                <Wand2 /> จัดตารางอัตโนมัติ
              </Link>
            </Button>
          </>
        }
      />
      {pending > 0 && (
        <Alert tone="warning" title={`มีคำขอเวลาไม่สะดวกจากครู ${pending} รายการ รออนุมัติ`} className="mb-4">
          <Link className="underline" href="/admin/data/teacher_availability">
            ไปที่หน้าอนุมัติ
          </Link>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
        <Stat label="ครู" value={teachers} icon={UserRound} />
        <Stat label="นักเรียน" value={students} icon={GraduationCap} />
        <Stat label="กลุ่มเรียน" value={groups} icon={Users} />
        <Stat label="รายวิชา" value={subjects} icon={BookOpen} />
        <Stat label="ห้องเรียน" value={rooms} icon={DoorOpen} />
        <Stat label="กลุ่มการสอน (ภาคนี้)" value={sections} icon={Layers} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>ขั้นตอนการจัดตาราง</CardTitle>
            <CardDescription>นำเข้า → ตรวจสอบ → ตัวกรอง → จัดตาราง → ตรวจข้อบังคับ → พรีวิว → บันทึก → เผยแพร่ → ส่งออก PDF</CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-2 sm:grid-cols-2">
              {steps.map((s, i) => (
                <li key={s.label}>
                  <Link href={s.href} className="flex items-center gap-3 rounded-lg border px-3 py-2.5 hover:bg-primary-50">
                    {s.done ? <CheckCircle2 className="h-5 w-5 text-success" /> : <Circle className="h-5 w-5 text-slate-300" />}
                    <span className="text-sm">
                      <span className="text-muted">{i + 1}.</span> {s.label}
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>ตารางที่เผยแพร่</CardTitle>
          </CardHeader>
          <CardContent>
            {published ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <ScoreRing value={Number(published.overall_score)} label="คะแนนคุณภาพรวม" />
                <div className="text-sm font-medium">{published.name}</div>
                <div className="text-xs text-muted">เผยแพร่เมื่อ {thDate(published.published_at)}</div>
                <Button size="sm" asChild>
                  <Link href="/admin/timetable">
                    <CalendarRange /> ดูตาราง / ส่งออก
                  </Link>
                </Button>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted">
                <AlertTriangle className="h-8 w-8 text-warning" />
                ยังไม่มีตารางที่เผยแพร่ในภาคเรียนนี้
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader>
          <CardTitle>การประมวลผลล่าสุด</CardTitle>
        </CardHeader>
        <CardContent>
          {(runs ?? []).length === 0 ? (
            <p className="text-sm text-muted">ยังไม่เคยสั่งจัดตาราง</p>
          ) : (
            <div className="divide-y">
              {(runs ?? []).map((r) => (
                <div key={r.id} className="flex flex-col gap-1 py-2.5 text-sm sm:flex-row sm:items-center sm:gap-4">
                  <Badge variant={r.status === "succeeded" ? "success" : r.status === "infeasible" ? "warning" : "danger"}>{r.status === "succeeded" ? "สำเร็จ" : r.status === "infeasible" ? "ไม่พบตารางที่เป็นไปได้" : r.status === "running" ? "กำลังประมวลผล" : "ล้มเหลว"}</Badge>
                  <span className="text-muted">{thDate(r.started_at)}</span>
                  <span className="text-muted">{((r.duration_ms ?? 0) / 1000).toFixed(1)} วินาที</span>
                  <span className="flex-1 truncate">{r.reason}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
