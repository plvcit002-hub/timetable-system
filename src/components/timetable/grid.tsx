"use client";
import { useMemo, useState } from "react";
import type { TTItem, TTSlot } from "@/lib/data/timetable";
import { cn, DAY_TH, hm, TYPE_TH } from "@/lib/utils";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";

const TONE: Record<string, string> = {
  theory: "bg-theory border-theory-border text-blue-900",
  practice: "bg-practice border-practice-border text-orange-900",
  activity: "bg-activity border-activity-border text-green-900",
};

export function columnsOf(slots: TTSlot[]) {
  const map = new Map<string, TTSlot>();
  for (const s of slots) {
    if (s.kind === "blocked") continue;
    const k = `${s.start}-${s.end}`;
    if (!map.has(k) || s.kind === "teach") map.set(k, s);
  }
  const cols = [...map.values()].sort((a, b) => a.start - b.start);
  const out: TTSlot[] = [];
  for (const c of cols) if (!out.length || c.start >= out[out.length - 1].end) out.push(c);
  return out;
}

export function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-muted">ประเภทวิชา:</span>
      <Badge variant="theory">ทฤษฎี</Badge>
      <Badge variant="practice">ปฏิบัติ</Badge>
      <Badge variant="activity">กิจกรรมเสริมหลักสูตร</Badge>
    </div>
  );
}

/** Weekly grid for one entity (group / teacher / room / subject). Click a block for details. */
export function TimetableGrid({ items, slots, perspective }: { items: TTItem[]; slots: TTSlot[]; perspective: "group" | "teacher" | "room" | "subject" | "student" }) {
  const [sel, setSel] = useState<TTItem | null>(null);
  const cols = useMemo(() => columnsOf(slots), [slots]);
  const days = useMemo(() => [...new Set(slots.filter((s) => s.kind === "teach").map((s) => s.day))].sort(), [slots]);
  const colIndex = (min: number, end = false) => {
    const i = cols.findIndex((c) => (end ? c.end >= min : c.end > min));
    return i < 0 ? cols.length - 1 : i;
  };
  let n = 0;
  return (
    <>
      {/* desktop / tablet grid */}
      <div className="hidden overflow-x-auto rounded-xl border border-border bg-white md:block">
        <div className="grid min-w-[860px]" style={{ gridTemplateColumns: `90px ${cols.map((c) => (c.kind === "break" ? "44px" : "minmax(92px,1fr)")).join(" ")}` }}>
          <div className="bg-primary px-2 py-2 text-center text-xs font-semibold text-white">วัน / เวลา</div>
          {cols.map((c) => (
            <div key={c.start} className={cn("border-l border-white/30 px-1 py-2 text-center text-xs text-white", c.kind === "break" ? "bg-primary-dark" : "bg-primary")}>
              {c.kind === "teach" ? (
                <>
                  <div className="font-semibold">คาบ {++n}</div>
                  <div className="opacity-90">
                    {hm(c.start)}-{hm(c.end)}
                  </div>
                </>
              ) : (
                <div className="font-semibold">พัก</div>
              )}
            </div>
          ))}
          {days.map((d, r) => (
            <Row key={d} d={d} r={r} cols={cols} items={items.filter((i) => i.day === d)} colIndex={colIndex} onSelect={setSel} perspective={perspective} />
          ))}
        </div>
      </div>
      {/* mobile list */}
      <div className="space-y-3 md:hidden">
        {days.map((d) => {
          const list = items.filter((i) => i.day === d);
          return (
            <div key={d} className="rounded-xl border bg-white">
              <div className="rounded-t-xl bg-primary-50 px-4 py-2 font-semibold text-primary-dark">วัน{DAY_TH[d]}</div>
              {list.length === 0 && <div className="px-4 py-3 text-sm text-muted">ไม่มีคาบเรียน</div>}
              {list.map((i) => (
                <button key={i.id} onClick={() => setSel(i)} className={cn("m-2 block w-[calc(100%-1rem)] rounded-lg border-l-4 px-3 py-2 text-left", TONE[i.learningType])}>
                  <div className="text-xs font-semibold">
                    {hm(i.start)}–{hm(i.end)} • {i.subjectCode}
                  </div>
                  <div className="text-sm font-medium">{i.subjectName}</div>
                  <div className="text-xs opacity-80">{subline(i, perspective)}</div>
                </button>
              ))}
            </div>
          );
        })}
      </div>
      <Dialog open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        {sel && (
          <DialogContent title={`${sel.subjectCode} ${sel.subjectName}`} description={`วัน${DAY_TH[sel.day]} ${hm(sel.start)}–${hm(sel.end)} น.`}>
            <dl className="grid grid-cols-3 gap-y-2 text-sm">
              <dt className="text-muted">ประเภท</dt>
              <dd className="col-span-2">
                <Badge variant={sel.learningType}>{TYPE_TH[sel.learningType]}</Badge> {sel.category && <span className="text-muted">• {sel.category}</span>}
              </dd>
              <dt className="text-muted">ชั่วโมง/สัปดาห์</dt>
              <dd className="col-span-2">{sel.hoursPerWeek} ชั่วโมง (ครั้งนี้ {(sel.end - sel.start) / 60} ชม.)</dd>
              <dt className="text-muted">กลุ่มเรียน</dt>
              <dd className="col-span-2">
                {sel.groupCode} {sel.groupName}
              </dd>
              <dt className="text-muted">แผนก</dt>
              <dd className="col-span-2">{sel.departmentName ?? "-"}</dd>
              <dt className="text-muted">ครูผู้สอน</dt>
              <dd className="col-span-2">
                {sel.teacherName} ({sel.teacherCode})
              </dd>
              <dt className="text-muted">ห้อง</dt>
              <dd className="col-span-2">
                {sel.roomCode} {sel.roomName}
              </dd>
              <dt className="text-muted">อาคาร</dt>
              <dd className="col-span-2">{sel.buildingName ?? "-"}</dd>
            </dl>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function subline(i: TTItem, p: string) {
  if (p === "teacher") return `กลุ่ม ${i.groupCode ?? "-"} • ${i.roomCode ?? "-"} ${i.buildingName ?? ""}`;
  if (p === "room") return `${i.groupCode ?? "-"} • ${i.teacherName ?? "-"}`;
  return `${i.teacherName ?? "-"} • ${i.roomCode ?? "-"} ${i.buildingName ?? ""}`;
}

function Row({ d, r, cols, items, colIndex, onSelect, perspective }: { d: number; r: number; cols: TTSlot[]; items: TTItem[]; colIndex: (m: number, end?: boolean) => number; onSelect: (i: TTItem) => void; perspective: string }) {
  const occupied = new Set<number>();
  const blocks = items.map((i) => {
    const a = colIndex(i.start);
    const b = colIndex(i.end, true);
    for (let k = a; k <= b; k++) occupied.add(k);
    return { i, a, b };
  });
  return (
    <>
      <div className={cn("flex items-center justify-center border-t px-2 text-sm font-bold text-primary-dark", r % 2 ? "bg-primary-50" : "bg-primary-100")} style={{ gridRow: r + 2, gridColumn: 1, minHeight: 96 }}>
        {DAY_TH[d]}
      </div>
      {cols.map((c, k) =>
        occupied.has(k) ? null : <div key={k} className={cn("border-l border-t", c.kind === "break" ? "bg-slate-50" : "")} style={{ gridRow: r + 2, gridColumn: k + 2 }} />,
      )}
      {blocks.map(({ i, a, b }) => (
        <button key={i.id} onClick={() => onSelect(i)} style={{ gridRow: r + 2, gridColumn: `${a + 2} / ${b + 3}` }} className={cn("m-1 flex flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-center text-xs leading-snug transition hover:shadow-md", TONE[i.learningType])}>
          <span className="font-bold">{i.subjectCode}</span>
          <span className="line-clamp-2">{i.subjectName}</span>
          <span className="opacity-80">{perspective === "teacher" ? `กลุ่ม ${i.groupCode}` : perspective === "room" ? i.groupCode : i.teacherName}</span>
          <span className="opacity-80">
            {i.roomCode}
            {i.buildingName ? ` • ${i.buildingName}` : ""}
          </span>
        </button>
      ))}
    </>
  );
}

/** Many entities: rows = groups/teachers/rooms, columns = day × period. */
export function TimetableMatrix({ items, slots, rowsBy }: { items: TTItem[]; slots: TTSlot[]; rowsBy: "group" | "teacher" | "room" }) {
  const cols = columnsOf(slots).filter((c) => c.kind === "teach");
  const days = [...new Set(slots.filter((s) => s.kind === "teach").map((s) => s.day))].sort();
  const key = (i: TTItem) => (rowsBy === "group" ? i.groupCode : rowsBy === "teacher" ? i.teacherCode : i.roomCode) ?? "-";
  const label = (i: TTItem) => (rowsBy === "group" ? `${i.groupCode}` : rowsBy === "teacher" ? `${i.teacherName}` : `${i.roomCode}`);
  const rows = [...new Map(items.map((i) => [key(i), label(i)])).entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const idx = (min: number, end = false) => {
    const k = cols.findIndex((c) => (end ? c.end >= min : c.end > min));
    return k < 0 ? cols.length - 1 : k;
  };
  return (
    <div className="overflow-x-auto rounded-xl border bg-white">
      <div className="grid text-[11px]" style={{ gridTemplateColumns: `120px repeat(${days.length * cols.length}, minmax(46px, 1fr))`, minWidth: 120 + days.length * cols.length * 46 }}>
        <div className="sticky left-0 z-10 bg-primary px-2 py-1 font-semibold text-white" style={{ gridRow: "1 / 3" }}>
          {rowsBy === "group" ? "กลุ่มเรียน" : rowsBy === "teacher" ? "ครู" : "ห้อง"}
        </div>
        {days.map((d, di) => (
          <div key={d} className="border-l border-white/40 bg-primary py-1 text-center font-semibold text-white" style={{ gridRow: 1, gridColumn: `${di * cols.length + 2} / span ${cols.length}` }}>
            {DAY_TH[d]}
          </div>
        ))}
        {days.map((d, di) =>
          cols.map((c, ci) => (
            <div key={`${d}-${ci}`} className="bg-primary-dark py-0.5 text-center text-white/90" style={{ gridRow: 2, gridColumn: di * cols.length + ci + 2 }}>
              {ci + 1}
            </div>
          )),
        )}
        {rows.map(([k, lab], ri) => (
          <MatrixRow key={k} ri={ri} label={lab} items={items.filter((i) => key(i) === k)} days={days} cols={cols.length} idx={idx} rowsBy={rowsBy} />
        ))}
      </div>
    </div>
  );
}

function MatrixRow({ ri, label, items, days, cols, idx, rowsBy }: { ri: number; label: string; items: TTItem[]; days: number[]; cols: number; idx: (m: number, e?: boolean) => number; rowsBy: string }) {
  return (
    <>
      <div className={cn("sticky left-0 z-10 border-t px-2 py-1 font-semibold", ri % 2 ? "bg-primary-50" : "bg-white")} style={{ gridRow: ri + 3, gridColumn: 1 }}>
        {label}
      </div>
      {Array.from({ length: days.length * cols }, (_, k) => (
        <div key={k} className={cn("border-l border-t", k % cols === 0 && "border-l-slate-300")} style={{ gridRow: ri + 3, gridColumn: k + 2 }} />
      ))}
      {items.map((i) => {
        const di = days.indexOf(i.day);
        if (di < 0) return null;
        const a = di * cols + idx(i.start) + 2;
        const b = di * cols + idx(i.end, true) + 3;
        return (
          <div key={i.id} title={`${i.subjectCode} ${i.subjectName}\n${i.teacherName} • ${i.roomCode}`} className={cn("z-[1] m-0.5 truncate rounded border px-1 py-0.5 leading-tight", TONE[i.learningType])} style={{ gridRow: ri + 3, gridColumn: `${a} / ${b}` }}>
            <div className="truncate font-semibold">{i.subjectCode}</div>
            <div className="truncate opacity-80">{rowsBy === "group" ? `${i.roomCode} • ${i.teacherCode}` : `${i.groupCode} • ${i.roomCode}`}</div>
          </div>
        );
      })}
    </>
  );
}
