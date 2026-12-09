import { FileDown, FileText, Sheet } from "lucide-react";
import type { TTItem, TTSlot } from "@/lib/data/timetable";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Stat } from "@/components/ui/misc";
import { TimetableGrid, Legend } from "./grid";
import { CalendarDays, Clock, BookOpen } from "lucide-react";

/** A single personal/group timetable with its export buttons (server component). */
export function PersonalTimetable({ scheduleId, view, id, items, slots, perspective }: { scheduleId: string; view: string; id: string; items: TTItem[]; slots: TTSlot[]; perspective: "group" | "teacher" | "student" }) {
  const hours = items.reduce((a, i) => a + (i.end - i.start) / 60, 0);
  const subjects = new Set(items.map((i) => i.subjectId)).size;
  const days = new Set(items.map((i) => i.day)).size;
  const qs = `schedule=${scheduleId}&view=${view}&ids=${id}`;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="ชั่วโมงต่อสัปดาห์" value={hours} icon={Clock} />
        <Stat label="รายวิชา" value={subjects} icon={BookOpen} tone="slate" />
        <Stat label="จำนวนวันที่มีคาบ" value={days} icon={CalendarDays} tone="success" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <a href={`/api/export/pdf?${qs}`}>
            <FileDown /> ดาวน์โหลด PDF (1 หน้า)
          </a>
        </Button>
        <Button asChild variant="secondary">
          <a href={`/api/export/pdf?${qs}&download=0`} target="_blank" rel="noreferrer">
            <FileText /> เปิดดู / พิมพ์
          </a>
        </Button>
        {view !== "student" && (
          <Button asChild variant="outline">
            <a href={`/api/export/xlsx?schedule=${scheduleId}&view=${view}&id=${id}`}>
              <Sheet /> Excel
            </a>
          </Button>
        )}
      </div>
      <Card>
        <CardContent className="pt-6">
          <TimetableGrid items={items} slots={slots} perspective={perspective} />
          <div className="mt-4">
            <Legend />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
