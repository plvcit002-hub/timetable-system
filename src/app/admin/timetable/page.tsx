import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { loadTimetable, publishedScheduleId } from "@/lib/data/timetable";
import { explorerOptions, currentTerm } from "@/lib/data/common";
import { PageHeader, Empty } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { TimetableExplorer } from "@/components/timetable/explorer";
import { ScheduleSwitcher } from "./switcher";

export const metadata = { title: "ดูตาราง / ส่งออก" };

export default async function TimetablePage({ searchParams }: { searchParams: Promise<{ schedule?: string }> }) {
  const sp = await searchParams;
  const sb = await createClient();
  const { term } = await currentTerm(sb);
  const id = sp.schedule ?? (await publishedScheduleId(sb, term?.id));
  const { data: all } = await sb.from("schedules").select("id, name, status").neq("status", "archived").order("created_at", { ascending: false }).limit(50);
  if (!id)
    return (
      <div>
        <PageHeader title="ดูตาราง / ส่งออก" />
        <Empty title="ยังไม่มีตารางที่เผยแพร่">
          <Button asChild className="mt-3">
            <Link href="/admin/generate">จัดตารางอัตโนมัติ</Link>
          </Button>
        </Empty>
      </div>
    );
  const tt = await loadTimetable(sb, id);
  if (!tt) return <Empty title="ไม่พบตาราง" />;
  return (
    <div>
      <PageHeader title="ดูตาราง / ส่งออก PDF Excel CSV" description={`${tt.schedule.name} • ${tt.schedule.status === "published" ? "เผยแพร่แล้ว" : "ยังไม่เผยแพร่"}`} actions={<ScheduleSwitcher current={id} options={(all ?? []).map((s) => ({ id: s.id, label: `${s.name}${s.status === "published" ? " (เผยแพร่)" : ""}` }))} />} />
      <TimetableExplorer scheduleId={id} items={tt.items} slots={tt.slots} options={explorerOptions(tt.items)} />
    </div>
  );
}
