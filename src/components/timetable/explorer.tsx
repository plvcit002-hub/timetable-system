"use client";
import { useMemo, useState } from "react";
import { FileDown, FileSpreadsheet, FileText, Files } from "lucide-react";
import type { TTItem, TTSlot, ViewKind } from "@/lib/data/timetable";
import { Legend, TimetableGrid, TimetableMatrix } from "./grid";
import { Select, Label } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Stat } from "@/components/ui/misc";

type Opt = { id: string; label: string; dept?: string | null };

const VIEWS: { v: ViewKind; label: string }[] = [
  { v: "group", label: "กลุ่มเรียน" },
  { v: "teacher", label: "ครู" },
  { v: "room", label: "ห้องเรียน" },
  { v: "subject", label: "รายวิชา" },
  { v: "department", label: "แผนก" },
  { v: "level", label: "ระดับชั้น" },
  { v: "all", label: "ตารางรวมสถานศึกษา" },
];

export function TimetableExplorer({ scheduleId, items, slots, options, initialView = "group" }: { scheduleId: string; items: TTItem[]; slots: TTSlot[]; options: Record<string, Opt[]>; initialView?: ViewKind }) {
  const [view, setView] = useState<ViewKind>(initialView);
  const [id, setId] = useState<string>(options[initialView]?.[0]?.id ?? "");
  const [paper, setPaper] = useState("auto");
  const [dept, setDept] = useState("");
  const opts = options[view] ?? [];
  const filtered = useMemo(() => {
    if (view === "all") return items;
    if (!id) return [];
    return items.filter((i) =>
      view === "group" ? i.groupId === id : view === "teacher" ? i.teacherId === id : view === "room" ? i.roomId === id : view === "subject" ? i.subjectId === id : view === "department" ? i.departmentId === id || (!i.departmentId && i.teacherDepartmentId === id) : view === "level" ? i.level === id : true,
    );
  }, [items, view, id]);
  const hours = filtered.reduce((a, i) => a + (i.end - i.start) / 60, 0);
  const q = (extra: Record<string, string>) => new URLSearchParams({ schedule: scheduleId, view, paper, ...extra }).toString();
  const pdfOne = `/api/export/pdf?${q(view === "all" ? {} : { ids: id })}`;
  const pdfBatch = `/api/export/pdf?${q({ batch: "1", ...(dept ? { department: dept } : {}) })}`;
  const matrix = view === "all" || view === "department" || view === "level";
  return (
    <div className="space-y-4">
      <Card className="no-print">
        <CardContent className="grid gap-4 p-4 md:grid-cols-[180px_1fr_auto] md:items-end">
          <div className="space-y-1">
            <Label>มุมมอง</Label>
            <Select
              value={view}
              onChange={(e) => {
                const v = e.target.value as ViewKind;
                setView(v);
                setId(options[v]?.[0]?.id ?? "");
              }}
            >
              {VIEWS.map((x) => (
                <option key={x.v} value={x.v}>
                  ตาม{x.label}
                </option>
              ))}
            </Select>
          </div>
          {view !== "all" ? (
            <div className="space-y-1">
              <Label>เลือก{VIEWS.find((x) => x.v === view)?.label}</Label>
              <Select value={id} onChange={(e) => setId(e.target.value)}>
                {opts.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <div className="text-sm text-muted">แสดงทุกกลุ่มเรียนของสถานศึกษา</div>
          )}
          <div className="space-y-1">
            <Label>ขนาดกระดาษ PDF</Label>
            <Select value={paper} onChange={(e) => setPaper(e.target.value)} className="w-44">
              <option value="auto">อัตโนมัติ (A4/A3)</option>
              <option value="A4">A4 แนวนอน</option>
              <option value="A3">A3 แนวนอน</option>
            </Select>
          </div>
        </CardContent>
        <div className="flex flex-wrap gap-2 border-t px-4 py-3">
          <Button asChild>
            <a href={pdfOne}>
              <FileDown /> PDF (1 หน้า)
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/export/pdf?${q(view === "all" ? {} : { ids: id })}&download=0`} target="_blank" rel="noreferrer">
              <FileText /> เปิดดู PDF
            </a>
          </Button>
          {["group", "teacher", "room", "department"].includes(view) && (
            <div className="flex items-center gap-2">
              {(view === "group" || view === "teacher") && (
                <Select value={dept} onChange={(e) => setDept(e.target.value)} className="h-10 w-48">
                  <option value="">ทุกแผนก</option>
                  {(options.department ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </Select>
              )}
              <Button variant="secondary" asChild>
                <a href={pdfBatch}>
                  <Files /> PDF รวม (หนึ่งตารางต่อหน้า)
                </a>
              </Button>
            </div>
          )}
          <Button variant="outline" asChild>
            <a href={`/api/export/xlsx?schedule=${scheduleId}&view=${view === "all" || matrix ? "group" : view}${!matrix && id ? `&id=${id}` : ""}`}>
              <FileSpreadsheet /> Excel
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href={`/api/export/csv?schedule=${scheduleId}&view=${view}${id && view !== "all" ? `&id=${id}` : ""}`}>
              <FileText /> CSV
            </a>
          </Button>
        </div>
      </Card>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="จำนวนคาบในมุมมองนี้" value={filtered.length} />
        <Stat label="ชั่วโมงรวม/สัปดาห์" value={hours} />
        <Stat label="รายวิชา" value={new Set(filtered.map((i) => i.subjectId)).size} />
      </div>
      <Legend />
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed bg-white p-10 text-center text-muted">ไม่มีคาบเรียนสำหรับรายการที่เลือก</div>
      ) : matrix ? (
        <TimetableMatrix items={filtered} slots={slots} rowsBy="group" />
      ) : (
        <TimetableGrid items={filtered} slots={slots} perspective={view as "group" | "teacher" | "room" | "subject"} />
      )}
    </div>
  );
}
