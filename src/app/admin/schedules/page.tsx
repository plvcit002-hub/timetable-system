import Link from "next/link";
import { Eye, Wand2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { currentTerm } from "@/lib/data/common";
import { PageHeader, Empty } from "@/components/ui/misc";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScheduleActions } from "@/components/schedule/actions";
import { thDate } from "@/lib/utils";

export const metadata = { title: "ผลการจัดตาราง" };
const STATUS: Record<string, { l: string; v: "success" | "default" | "muted" | "warning" }> = { published: { l: "เผยแพร่แล้ว", v: "success" }, saved: { l: "บันทึกแล้ว", v: "default" }, draft: { l: "ฉบับร่าง", v: "warning" }, archived: { l: "เก็บถาวร", v: "muted" } };

export default async function SchedulesPage({ searchParams }: { searchParams: Promise<{ run?: string; term?: string }> }) {
  const sp = await searchParams;
  const sb = await createClient();
  const { term } = await currentTerm(sb, sp.term);
  let q = sb.from("schedules").select("id, name, status, feasible, hard_violations, unplaced_count, overall_score, scores, metrics, created_at, published_at, run_id, is_best, seed").order("created_at", { ascending: false }).limit(100);
  if (term) q = q.eq("term_id", term.id);
  if (sp.run) q = q.eq("run_id", sp.run);
  const { data } = await q;
  const list = data ?? [];
  return (
    <div>
      <PageHeader
        title="ผลการจัดตารางและการเปรียบเทียบ"
        description={sp.run ? "แสดงเฉพาะตัวเลือกจากการประมวลผลรอบที่เลือก" : `ทุกตารางของภาคเรียน ${term ? `${term.semester}/${term.academic_year}` : ""}`}
        actions={
          <>
            {sp.run && (
              <Button variant="outline" asChild>
                <Link href="/admin/schedules">แสดงทั้งหมด</Link>
              </Button>
            )}
            <Button asChild>
              <Link href="/admin/generate">
                <Wand2 /> จัดตารางใหม่
              </Link>
            </Button>
          </>
        }
      />
      {list.length === 0 ? (
        <Empty title="ยังไม่มีตาราง">ไปที่เมนู &quot;จัดตารางอัตโนมัติ&quot; เพื่อสร้างตาราง</Empty>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-sm">
            <thead className="bg-primary-50 text-left text-primary-dark">
              <tr>
                <th className="px-4 py-3">ตาราง</th>
                <th className="px-4 py-3">สถานะ</th>
                <th className="px-4 py-3">ข้อบังคับ</th>
                <th className="px-4 py-3">คะแนนรวม</th>
                <th className="px-4 py-3">ภาระงาน/ช่องว่าง/อาคาร</th>
                <th className="px-4 py-3">คาบว่าง • เปลี่ยนอาคาร</th>
                <th className="px-4 py-3">สร้างเมื่อ</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link href={`/admin/schedules/${s.id}`} className="font-medium hover:text-primary-dark">
                      {s.name}
                    </Link>{" "}
                    {s.is_best && <Badge variant="success">แนะนำ</Badge>}
                  </td>
                  <td className="px-4 py-3">
                    <Badge variant={STATUS[s.status]?.v}>{STATUS[s.status]?.l}</Badge>
                  </td>
                  <td className="px-4 py-3">{s.feasible ? <Badge variant="success">ผ่านทุกข้อ</Badge> : <Badge variant="danger">ละเมิด {s.hard_violations + s.unplaced_count}</Badge>}</td>
                  <td className="px-4 py-3 text-lg font-bold text-primary-dark">{Number(s.overall_score).toFixed(1)}</td>
                  <td className="px-4 py-3">
                    {s.scores?.workload} / {s.scores?.gap} / {s.scores?.building}
                  </td>
                  <td className="px-4 py-3">
                    {s.metrics?.totalGapHours} ชม. • {s.metrics?.buildingTransitions} ครั้ง
                  </td>
                  <td className="px-4 py-3 text-muted">{thDate(s.created_at)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Button size="sm" variant="outline" asChild>
                        <Link href={`/admin/schedules/${s.id}`}>
                          <Eye /> ดู
                        </Link>
                      </Button>
                      <ScheduleActions id={s.id} status={s.status} feasible={s.feasible} compact />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
