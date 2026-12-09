import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { filterItems, loadTimetable, publishedScheduleId } from "@/lib/data/timetable";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Empty, PageHeader, Progress, Stat } from "@/components/ui/misc";
import { TYPE_TH } from "@/lib/utils";
import { BookOpen, Clock, Users } from "lucide-react";

export const metadata = { title: "รายวิชาและภาระงาน" };

export default async function TeacherSubjects() {
  const s = await requireRole("teacher");
  if (!s.teacherId) return <Empty title="บัญชียังไม่ได้ผูกกับข้อมูลครู" />;
  const sb = await createClient();
  const [{ data: me }, { data: quals }] = await Promise.all([
    sb.from("teachers").select("code, full_name, max_hours, min_hours, departments(name)").eq("id", s.teacherId).maybeSingle(),
    sb.from("teacher_subjects").select("plan_codes, subjects(code, name, learning_type, theory_hours, practice_hours)").eq("teacher_id", s.teacherId),
  ]);
  const sid = await publishedScheduleId(sb);
  const tt = sid ? await loadTimetable(sb, sid) : null;
  const mine = tt ? filterItems(tt.items, "teacher", s.teacherId) : [];
  const bySubject = new Map<string, { code: string; name: string; type: string; groups: Set<string>; hours: number }>();
  for (const i of mine) {
    const e = bySubject.get(i.subjectId) ?? { code: i.subjectCode, name: i.subjectName, type: i.learningType, groups: new Set<string>(), hours: 0 };
    if (i.groupCode) e.groups.add(i.groupCode);
    e.hours += (i.end - i.start) / 60;
    bySubject.set(i.subjectId, e);
  }
  const total = mine.reduce((a, i) => a + (i.end - i.start) / 60, 0);
  const max = Number(me?.max_hours ?? 0);
  return (
    <div>
      <PageHeader title="รายวิชาที่สอนและภาระงาน" description={`${me?.code ?? ""} • ${(me?.departments as { name?: string } | null)?.name ?? ""}`} />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="ชั่วโมงสอนรวม/สัปดาห์" value={total} icon={Clock} hint={max ? `สูงสุดที่กำหนด ${max} ชม.` : undefined} />
        <Stat label="รายวิชาที่สอน" value={bySubject.size} icon={BookOpen} tone="slate" />
        <Stat label="กลุ่มเรียน" value={new Set(mine.map((i) => i.groupCode)).size} icon={Users} tone="success" />
      </div>
      {max > 0 && (
        <Card className="mb-6">
          <CardContent className="pt-6">
            <div className="mb-2 flex justify-between text-sm">
              <span>ภาระงานเทียบกับชั่วโมงสูงสุด</span>
              <span className="font-semibold">{Math.round((100 * total) / max)}%</span>
            </div>
            <Progress value={(100 * total) / max} tone={total > max ? "danger" : "primary"} />
          </CardContent>
        </Card>
      )}
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>รายวิชาในตารางสอนปัจจุบัน</CardTitle>
          </CardHeader>
          <CardContent>
            {bySubject.size === 0 ? (
              <p className="text-sm text-muted">ยังไม่มีตารางที่เผยแพร่</p>
            ) : (
              <table className="w-full text-sm">
                <thead className="text-left text-muted">
                  <tr>
                    <th className="py-2">รายวิชา</th>
                    <th>ประเภท</th>
                    <th>กลุ่ม</th>
                    <th className="text-right">ชม./สัปดาห์</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {[...bySubject.values()].map((e) => (
                    <tr key={e.code}>
                      <td className="py-2">
                        <div className="font-medium">{e.code}</div>
                        <div className="text-xs text-muted">{e.name}</div>
                      </td>
                      <td>
                        <Badge variant={e.type as "theory" | "practice" | "activity"}>{TYPE_TH[e.type]}</Badge>
                      </td>
                      <td>{[...e.groups].join(", ")}</td>
                      <td className="text-right font-semibold">{e.hours}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>รายวิชาที่มีคุณสมบัติสอนได้ ({quals?.length ?? 0})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {(quals ?? []).map((q, n) => {
              const sub = q.subjects as unknown as { code: string; name: string; learning_type: string; theory_hours: number; practice_hours: number } | null;
              return (
                <div key={n} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
                  <div>
                    <span className="font-medium">{sub?.code}</span> {sub?.name}
                    <div className="text-xs text-muted">
                      ท. {sub?.theory_hours ?? 0} / ป. {sub?.practice_hours ?? 0} ชม. {q.plan_codes?.length ? `• แผน ${q.plan_codes.join(", ")}` : ""}
                    </div>
                  </div>
                  <Badge variant={(sub?.learning_type ?? "theory") as "theory"}>{TYPE_TH[sub?.learning_type ?? "theory"]}</Badge>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
