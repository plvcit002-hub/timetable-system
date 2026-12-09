"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Wand2, Loader2, CheckCircle2, XCircle, Eye, Save, RefreshCw, GitCompare, Send, ShieldCheck, Lock, Filter, ListChecks, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Checkbox } from "@/components/ui/input";
import { Alert, Progress, Stat, ScoreRing } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { cn, DAY_TH } from "@/lib/utils";

type Opt = { id: string; label: string };
type Weights = { workload: number; gap: number; building: number; resource: number; distribution: number };
interface Candidate {
  scheduleId: string;
  candidateNo: number;
  seed: number;
  feasible: boolean;
  scores: Weights & { overall: number };
  metrics: Record<string, number>;
  hardViolations: number;
  unplaced: { message: string; suggestion?: string }[];
  violations: { message: string }[];
  checks: { code: string; label: string; checked: number; failed: number }[];
  stats: { timeMs: number; saIterations: number; constructionIterations: number; stoppedByTime: boolean };
}
interface Result { ok: boolean; reason: string; runId: string; bestIndex: number; candidates: Candidate[]; precheck: { severity: string; message: string; suggestion?: string }[]; durationMs: number; summary: Record<string, number> }

const STAGES = [
  { k: "analyze", l: "กำลังวิเคราะห์ข้อมูล" },
  { k: "precheck", l: "กำลังตรวจสอบข้อจำกัด" },
  { k: "search", l: "กำลังค้นหาตารางที่เหมาะสม" },
  { k: "balance", l: "กำลังปรับสมดุลภาระงาน" },
  { k: "verify", l: "กำลังตรวจสอบการซ้อนทับ" },
  { k: "score", l: "กำลังประเมินคะแนน" },
  { k: "done", l: "ประมวลผลสำเร็จ" },
];
const WEIGHT_LABEL: Record<keyof Weights, string> = { workload: "ความสมดุลภาระงานครู", gap: "การลดช่องว่างระหว่างคาบ", building: "การลดการเปลี่ยนอาคาร", resource: "การใช้ทรัพยากรอย่างมีประสิทธิภาพ", distribution: "คุณภาพการกระจายวันและเวลา" };
const MODES = [
  { v: "all", l: "จัดตารางทั้งหมด" },
  { v: "department", l: "เฉพาะแผนก" },
  { v: "group", l: "เฉพาะกลุ่มเรียน" },
  { v: "teacher", l: "เฉพาะครู" },
  { v: "subject", l: "เฉพาะรายวิชา" },
];

export function GenerateWizard({ terms, defaultTerm, options, defaults, constraints }: { terms: Opt[]; defaultTerm: string; options: Record<string, Opt[]>; defaults: { seed: number; candidates: number; weights: Weights }; constraints: { key: string; name: string; is_hard: boolean; enabled: boolean; weight: number }[] }) {
  const router = useRouter();
  const [termId, setTermId] = useState(defaultTerm);
  const [mode, setMode] = useState("all");
  const [f, setF] = useState<Record<string, string[]>>({});
  const [days, setDays] = useState<number[]>([]);
  const [timeFrom, setTimeFrom] = useState("");
  const [timeTo, setTimeTo] = useState("");
  const [hoursMin, setHoursMin] = useState("");
  const [hoursMax, setHoursMax] = useState("");
  const [onlyConsecutive, setOnlyConsecutive] = useState(false);
  const [onlySpecial, setOnlySpecial] = useState(false);
  const [practiceOnly, setPracticeOnly] = useState(false);
  const [seed, setSeed] = useState(String(defaults.seed));
  const [cands, setCands] = useState(String(defaults.candidates));
  const [weights, setWeights] = useState<Weights>(defaults.weights);
  const [preview, setPreview] = useState<{ counts: Record<string, number>; issues: { severity: string; message: string; suggestion?: string }[]; warnings: string[] } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [phase, setPhase] = useState<"filter" | "summary" | "running" | "result">("filter");
  const [progress, setProgress] = useState({ percent: 0, stage: "analyze", message: "" });
  const [log, setLog] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scope = useMemo(
    () => ({
      termId,
      mode,
      departmentIds: f.departments,
      levels: f.levels,
      groupIds: f.groups,
      subjectIds: f.subjects,
      teacherIds: f.teachers,
      categories: f.categories,
      buildingIds: f.buildings,
      roomIds: f.rooms,
      learningTypes: practiceOnly ? ["practice"] : undefined,
      days: days.length ? days : undefined,
      timeFrom: timeFrom || undefined,
      timeTo: timeTo || undefined,
      hoursMin: hoursMin ? Number(hoursMin) : undefined,
      hoursMax: hoursMax ? Number(hoursMax) : undefined,
      onlyConsecutive,
      onlySpecial,
    }),
    [termId, mode, f, days, timeFrom, timeTo, hoursMin, hoursMax, onlyConsecutive, onlySpecial, practiceOnly],
  );

  useEffect(() => {
    if (!termId) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setLoadingPreview(true);
      const res = await fetch("/api/schedule/preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(scope) });
      const j = await res.json();
      setLoadingPreview(false);
      if (res.ok) setPreview(j);
      else toast.error(j.error);
    }, 400);
  }, [scope, termId]);

  const errors = preview?.issues.filter((i) => i.severity === "error") ?? [];
  const run = async (overrideSeed?: number) => {
    setPhase("running");
    setResult(null);
    setLog([]);
    setProgress({ percent: 0, stage: "analyze", message: "เริ่มประมวลผล" });
    const res = await fetch("/api/schedule/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope, overrides: { seed: overrideSeed ?? Number(seed), candidates: Number(cands), weights } }),
    });
    if (!res.ok || !res.body) {
      const j = await res.json().catch(() => ({}));
      toast.error(j.error ?? "เริ่มประมวลผลไม่สำเร็จ");
      setPhase("summary");
      return;
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        const ev = JSON.parse(line);
        if (ev.type === "progress") {
          setProgress({ percent: ev.percent, stage: ev.stage, message: ev.message });
          setLog((l) => (l[l.length - 1] === ev.message ? l : [...l.slice(-30), ev.message]));
        } else if (ev.type === "warning") {
          setLog((l) => [...l, "⚠ " + ev.message]);
        } else if (ev.type === "result") {
          setResult(ev);
          setPhase("result");
          if (ev.ok) toast.success("ประมวลผลสำเร็จ: ได้ตารางที่ไม่มีการละเมิดข้อบังคับ");
          else toast.error("ยังไม่พบตารางที่ผ่านข้อบังคับทุกข้อ ดูสาเหตุด้านล่าง");
        } else if (ev.type === "error") {
          toast.error(ev.message);
          setProgress((p) => ({ ...p, stage: "failed", message: ev.message }));
          setPhase("summary");
        }
      }
    }
  };

  const act = async (scheduleId: string, action: "save" | "publish") => {
    setBusy(scheduleId + action);
    const res = await fetch(`/api/schedules/${scheduleId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const j = await res.json();
    setBusy(null);
    if (!res.ok) return toast.error(j.error);
    toast.success(action === "publish" ? "เผยแพร่ตารางแล้ว ครูและนักเรียนเห็นตารางนี้ทันที" : "บันทึกตารางแล้ว");
    router.refresh();
  };

  const toggle = (key: string, id: string) => setF((p) => ({ ...p, [key]: p[key]?.includes(id) ? p[key].filter((x) => x !== id) : [...(p[key] ?? []), id] }));
  const modeKey = { department: "departments", group: "groups", teacher: "teachers", subject: "subjects" }[mode];

  return (
    <div className="space-y-6">
      <ol className="flex flex-wrap gap-2 text-sm">
        {[
          ["filter", "1. ตัวกรองและเงื่อนไข"],
          ["summary", "2. ตรวจสรุปก่อนประมวลผล"],
          ["running", "3. ประมวลผล"],
          ["result", "4. ผลลัพธ์และเปรียบเทียบ"],
        ].map(([k, l]) => (
          <li key={k} className={cn("rounded-full border px-3 py-1", phase === k ? "border-primary bg-primary text-white" : "bg-white text-muted")}>
            {l}
          </li>
        ))}
      </ol>

      {preview && (
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="กลุ่มการสอน" value={preview.counts.sections} hint={`${preview.counts.meetings} คาบ • ${preview.counts.hours} ชม./สัปดาห์`} tone={preview.counts.sections ? "primary" : "danger"} />
          <Stat label="รายวิชา" value={preview.counts.subjects} />
          <Stat label="ครูที่เกี่ยวข้อง" value={preview.counts.teachers} />
          <Stat label="กลุ่มเรียน" value={preview.counts.groups} />
          <Stat label="นักเรียน" value={preview.counts.students || preview.counts.studentsByGroupSize} hint={preview.counts.students ? "รายบุคคล" : "จากจำนวนสมาชิกกลุ่ม"} />
          <Stat label="ห้องที่ใช้ได้" value={preview.counts.rooms} hint={`${preview.counts.slots} คาบเรียน/สัปดาห์`} />
        </div>
      )}
      {loadingPreview && (
        <div className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> กำลังนับข้อมูลตามตัวกรอง...
        </div>
      )}

      {phase === "filter" && (
        <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Filter className="h-4 w-4" /> ขอบเขตและตัวกรอง
              </CardTitle>
              <CardDescription>ตัวกรองไม่ทำให้ข้อจำกัดร่วมถูกละเลย: กลุ่มการสอนนอกขอบเขตที่เผยแพร่แล้วจะถูกล็อกเวลา/ครู/ห้องไว้ ระบบจัดเฉพาะส่วนที่เลือกโดยไม่ชนกับส่วนอื่น</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1">
                  <Label>ปีการศึกษา / ภาคเรียน</Label>
                  <Select value={termId} onChange={(e) => setTermId(e.target.value)}>
                    {terms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label>รูปแบบการจัด</Label>
                  <Select value={mode} onChange={(e) => setMode(e.target.value)}>
                    {MODES.map((m) => (
                      <option key={m.v} value={m.v}>
                        {m.l}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              {modeKey && (
                <MultiPick label={MODES.find((m) => m.v === mode)!.l.replace("เฉพาะ", "เลือก")} options={options[modeKey]} value={f[modeKey] ?? []} onToggle={(id) => toggle(modeKey, id)} />
              )}
              <details className="rounded-lg border p-3" open={mode === "all"}>
                <summary className="cursor-pointer text-sm font-semibold text-slate-700">ตัวกรองเพิ่มเติม</summary>
                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  {mode !== "department" && <MultiPick label="แผนก" options={options.departments} value={f.departments ?? []} onToggle={(id) => toggle("departments", id)} />}
                  <MultiPick label="ระดับชั้น" options={options.levels} value={f.levels ?? []} onToggle={(id) => toggle("levels", id)} />
                  {mode !== "group" && <MultiPick label="กลุ่มเรียน" options={options.groups} value={f.groups ?? []} onToggle={(id) => toggle("groups", id)} />}
                  {mode !== "subject" && <MultiPick label="รายวิชา" options={options.subjects} value={f.subjects ?? []} onToggle={(id) => toggle("subjects", id)} />}
                  {mode !== "teacher" && <MultiPick label="ครูผู้สอน" options={options.teachers} value={f.teachers ?? []} onToggle={(id) => toggle("teachers", id)} />}
                  <MultiPick label="ประเภท/หมวดวิชา" options={options.categories} value={f.categories ?? []} onToggle={(id) => toggle("categories", id)} />
                  <MultiPick label="อาคาร (ห้องที่ใช้ได้)" options={options.buildings} value={f.buildings ?? []} onToggle={(id) => toggle("buildings", id)} />
                  <MultiPick label="ห้องเรียน (ห้องที่ใช้ได้)" options={options.rooms} value={f.rooms ?? []} onToggle={(id) => toggle("rooms", id)} />
                  <div className="space-y-2">
                    <Label>วันเรียนที่อนุญาต</Label>
                    <div className="flex flex-wrap gap-2">
                      {[1, 2, 3, 4, 5, 6].map((d) => (
                        <label key={d} className={cn("cursor-pointer rounded-lg border px-3 py-1.5 text-sm", days.includes(d) && "border-primary bg-primary-50 text-primary-dark")}>
                          <input type="checkbox" className="sr-only" checked={days.includes(d)} onChange={() => setDays((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]))} />
                          {DAY_TH[d]}
                        </label>
                      ))}
                    </div>
                    <p className="text-xs text-muted">ไม่เลือก = ทุกวัน</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label>เวลาเรียนตั้งแต่</Label>
                      <Input type="time" value={timeFrom} onChange={(e) => setTimeFrom(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label>ถึง</Label>
                      <Input type="time" value={timeTo} onChange={(e) => setTimeTo(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label>ชม./สัปดาห์ ตั้งแต่</Label>
                      <Input type="number" min={0} value={hoursMin} onChange={(e) => setHoursMin(e.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label>ถึง</Label>
                      <Input type="number" min={0} value={hoursMax} onChange={(e) => setHoursMax(e.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-2 text-sm">
                    <label className="flex items-center gap-2">
                      <Checkbox checked={practiceOnly} onChange={(e) => setPracticeOnly(e.target.checked)} /> เฉพาะวิชาปฏิบัติ
                    </label>
                    <label className="flex items-center gap-2">
                      <Checkbox checked={onlyConsecutive} onChange={(e) => setOnlyConsecutive(e.target.checked)} /> เฉพาะวิชาที่ต้องสอนต่อเนื่อง
                    </label>
                    <label className="flex items-center gap-2">
                      <Checkbox checked={onlySpecial} onChange={(e) => setOnlySpecial(e.target.checked)} /> เฉพาะวิชาที่มีเงื่อนไขพิเศษ/กิจกรรม
                    </label>
                  </div>
                </div>
              </details>
            </CardContent>
          </Card>
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>น้ำหนักเงื่อนไข (Soft Constraints)</CardTitle>
                <CardDescription>ปรับได้สำหรับรอบนี้ ค่าเริ่มต้นตั้งที่หน้าตั้งค่า</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {(Object.keys(WEIGHT_LABEL) as (keyof Weights)[]).map((k) => (
                  <div key={k}>
                    <div className="flex justify-between text-sm">
                      <span>{WEIGHT_LABEL[k]}</span>
                      <span className="font-semibold text-primary-dark">{weights[k]}%</span>
                    </div>
                    <input type="range" min={0} max={60} value={weights[k]} onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })} className="w-full accent-[#f97316]" />
                  </div>
                ))}
                <div className="text-xs text-muted">รวม {Object.values(weights).reduce((a, b) => a + b, 0)}% (ระบบปรับสัดส่วนให้อัตโนมัติ)</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>การทดลองซ้ำได้ (Seed)</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Seed</Label>
                  <Input type="number" value={seed} onChange={(e) => setSeed(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>จำนวนตัวเลือก</Label>
                  <Select value={cands} onChange={(e) => setCands(e.target.value)}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </Select>
                </div>
                <p className="col-span-2 text-xs text-muted">ข้อมูลและ seed เดียวกัน ให้ผลลัพธ์เหมือนเดิมทุกครั้ง</p>
              </CardContent>
            </Card>
            <Button size="lg" className="w-full" disabled={!preview || !preview.counts.sections} onClick={() => setPhase("summary")}>
              <ListChecks /> ถัดไป: ตรวจสรุป
            </Button>
          </div>
        </div>
      )}

      {phase === "summary" && preview && (
        <Card>
          <CardHeader>
            <CardTitle>สรุปข้อมูลและเงื่อนไขก่อนประมวลผล</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-lg border p-4 text-sm">
                <div className="mb-2 font-semibold">ขอบเขต</div>
                <div>ภาคเรียน: {terms.find((t) => t.id === termId)?.label}</div>
                <div>รูปแบบ: {MODES.find((m) => m.v === mode)?.l}</div>
                {Object.entries(f)
                  .filter(([, v]) => v?.length)
                  .map(([k, v]) => (
                    <div key={k}>
                      {k}: {v.map((id) => Object.values(options).flat().find((o) => o.id === id)?.label ?? id).join(", ")}
                    </div>
                  ))}
                {days.length > 0 && <div>วัน: {days.map((d) => DAY_TH[d]).join(", ")}</div>}
                {(timeFrom || timeTo) && (
                  <div>
                    เวลา: {timeFrom || "ต้นวัน"}–{timeTo || "สิ้นวัน"}
                  </div>
                )}
                <div className="mt-2">กลุ่มการสอนนอกขอบเขต {preview.counts.outOfScope} รายการ (ล็อกตามตารางที่เผยแพร่ {preview.counts.fixedItems} คาบ)</div>
                <div>
                  Seed {seed} • {cands} ตัวเลือก
                </div>
              </div>
              <div className="rounded-lg border p-4 text-sm">
                <div className="mb-2 font-semibold">ข้อบังคับที่ตรวจทุกครั้ง (Hard Constraints)</div>
                <ul className="space-y-1">
                  {constraints
                    .filter((c) => c.is_hard && c.enabled)
                    .map((c) => (
                      <li key={c.key} className="flex items-center gap-2">
                        <Lock className="h-3.5 w-3.5 text-primary" /> {c.name}
                      </li>
                    ))}
                </ul>
              </div>
            </div>
            {preview.warnings.map((w) => (
              <Alert key={w} tone="warning">
                {w}
              </Alert>
            ))}
            {errors.length > 0 ? (
              <Alert tone="danger" title={`พบปัญหาข้อมูล ${errors.length} รายการ ต้องแก้ไขก่อนจัดตาราง`}>
                <ul className="max-h-64 list-disc space-y-1 overflow-auto pl-5">
                  {errors.slice(0, 50).map((e, i) => (
                    <li key={i}>
                      {e.message}
                      {e.suggestion && <span className="text-slate-600"> → {e.suggestion}</span>}
                    </li>
                  ))}
                </ul>
              </Alert>
            ) : (
              <Alert tone="success" title="ข้อมูลผ่านการตรวจสอบเบื้องต้น พร้อมประมวลผล" />
            )}
            {preview.issues.filter((i) => i.severity === "warning").length > 0 && (
              <Alert tone="warning" title="ข้อสังเกต">
                {preview.issues
                  .filter((i) => i.severity === "warning")
                  .slice(0, 10)
                  .map((w, i) => (
                    <div key={i}>{w.message}</div>
                  ))}
              </Alert>
            )}
            <div className="flex justify-between">
              <Button variant="outline" onClick={() => setPhase("filter")}>
                ย้อนกลับแก้ตัวกรอง
              </Button>
              <Button size="lg" onClick={() => run()} disabled={errors.length > 0}>
                <Wand2 /> Generate Timetable
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {(phase === "running" || (phase === "summary" && progress.stage === "failed")) && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">{phase === "running" && <Loader2 className="h-4 w-4 animate-spin text-primary" />} สถานะการประมวลผล</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Progress value={progress.percent} />
            <div className="flex justify-between text-sm">
              <span className="font-medium">{progress.message}</span>
              <span className="text-muted">{progress.percent}%</span>
            </div>
            <ol className="grid gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {STAGES.map((s) => {
                const idx = STAGES.findIndex((x) => x.k === progress.stage);
                const me = STAGES.findIndex((x) => x.k === s.k);
                return (
                  <li key={s.k} className={cn("rounded-lg border px-2 py-2 text-xs", me < idx ? "border-green-200 bg-green-50 text-green-700" : me === idx ? "border-primary bg-primary-50 font-semibold text-primary-dark" : "text-muted")}>
                    {s.l}
                  </li>
                );
              })}
            </ol>
            <div className="max-h-40 overflow-auto rounded-lg bg-slate-900 p-3 font-mono text-xs text-slate-200">
              {log.map((l, i) => (
                <div key={i}>{l}</div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {phase === "result" && result && (
        <div className="space-y-4">
          <Alert tone={result.ok ? "success" : "danger"} title={result.ok ? "ประมวลผลสำเร็จ — ตารางไม่มีการละเมิดข้อบังคับ" : "ไม่สามารถหาตารางที่ผ่านข้อบังคับครบทุกข้อ (ยังเผยแพร่ไม่ได้)"}>
            <div>{result.reason}</div>
            <div className="text-xs opacity-80">ใช้เวลา {(result.durationMs / 1000).toFixed(1)} วินาที</div>
          </Alert>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setPhase("filter")}>
              <Filter /> ปรับตัวกรอง/น้ำหนัก
            </Button>
            <Button variant="outline" onClick={() => run()}>
              <RefreshCw /> Regenerate (seed เดิม)
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                const s = Math.floor(Math.random() * 1e6);
                setSeed(String(s));
                run(s);
              }}
            >
              <RefreshCw /> Regenerate (seed ใหม่)
            </Button>
            <Button variant="secondary" asChild>
              <Link href={`/admin/schedules?run=${result.runId}`}>
                <GitCompare /> Compare Results
              </Link>
            </Button>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>เปรียบเทียบตัวเลือก</CardTitle>
              <CardDescription>ไม่ใช้คะแนน Soft Constraint ชดเชยการละเมิด Hard Constraint — ตัวเลือกที่ไม่ผ่านข้อบังคับจะไม่ถูกเลือกและเผยแพร่ไม่ได้</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="bg-primary-50 text-left text-primary-dark">
                  <tr>
                    <th className="px-3 py-2">ตัวเลือก</th>
                    <th className="px-3 py-2">ข้อบังคับ</th>
                    <th className="px-3 py-2">คะแนนรวม</th>
                    <th className="px-3 py-2">ภาระงาน</th>
                    <th className="px-3 py-2">ช่องว่าง</th>
                    <th className="px-3 py-2">อาคาร</th>
                    <th className="px-3 py-2">ทรัพยากร</th>
                    <th className="px-3 py-2">กระจายเวลา</th>
                    <th className="px-3 py-2">คาบว่างรวม</th>
                    <th className="px-3 py-2">เปลี่ยนอาคาร</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {result.candidates.map((c, i) => (
                    <tr key={c.scheduleId} className={i === result.bestIndex ? "bg-green-50/60" : ""}>
                      <td className="px-3 py-2 font-medium">
                        #{c.candidateNo} <span className="text-xs text-muted">seed {c.seed}</span> {i === result.bestIndex && <Badge variant="success">แนะนำ</Badge>}
                      </td>
                      <td className="px-3 py-2">{c.feasible ? <Badge variant="success">ผ่าน 100%</Badge> : <Badge variant="danger">ละเมิด {c.hardViolations + c.unplaced.length}</Badge>}</td>
                      <td className="px-3 py-2 text-lg font-bold text-primary-dark">{c.scores.overall}</td>
                      <td className="px-3 py-2">{c.scores.workload}</td>
                      <td className="px-3 py-2">{c.scores.gap}</td>
                      <td className="px-3 py-2">{c.scores.building}</td>
                      <td className="px-3 py-2">{c.scores.resource}</td>
                      <td className="px-3 py-2">{c.scores.distribution}</td>
                      <td className="px-3 py-2">{c.metrics.totalGapHours} ชม.</td>
                      <td className="px-3 py-2">{c.metrics.buildingTransitions} ครั้ง</td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/admin/schedules/${c.scheduleId}`}>
                            <Eye /> Preview
                          </Link>
                        </Button>{" "}
                        <Button size="sm" variant="secondary" disabled={busy === c.scheduleId + "save"} onClick={() => act(c.scheduleId, "save")}>
                          <Save /> Save
                        </Button>{" "}
                        <Button size="sm" disabled={!c.feasible || busy === c.scheduleId + "publish"} onClick={() => act(c.scheduleId, "publish")} title={c.feasible ? "" : "ตารางที่ละเมิดข้อบังคับเผยแพร่ไม่ได้"}>
                          <Send /> เผยแพร่
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
          {result.candidates[result.bestIndex] && <BestDetail c={result.candidates[result.bestIndex]} />}
        </div>
      )}
    </div>
  );
}

function BestDetail({ c }: { c: Candidate }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <Card>
        <CardContent className="flex flex-col items-center gap-3 p-6">
          <ScoreRing value={c.scores.overall} size={120} label="Overall Schedule Quality Score" />
          <div className="text-xs text-muted">
            {c.stats.constructionIterations.toLocaleString()} รอบค้นหา + {c.stats.saIterations.toLocaleString()} รอบปรับปรุง • {(c.stats.timeMs / 1000).toFixed(1)} วินาที
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-success" /> หลักฐานการตรวจสอบข้อบังคับ (ตรวจอิสระจากตัวจัดตาราง)
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {c.checks.map((k) => (
              <div key={k.code} className={cn("flex items-center gap-2 rounded-lg border px-3 py-2 text-sm", k.failed ? "border-red-200 bg-red-50" : "border-green-200 bg-green-50/50")}>
                {k.failed ? <XCircle className="h-4 w-4 text-danger" /> : <CheckCircle2 className="h-4 w-4 text-success" />}
                <span className="flex-1">{k.label}</span>
                <span className="text-xs text-muted">{k.failed ? `ผิด ${k.failed}` : `ผ่าน ${k.checked}`}</span>
              </div>
            ))}
          </div>
          {(c.unplaced.length > 0 || c.violations.length > 0) && (
            <Alert tone="danger" title="สาเหตุและคำแนะนำ" className="mt-4">
              <ul className="list-disc space-y-1 pl-5">
                {[...c.unplaced, ...c.violations].slice(0, 30).map((u, i) => (
                  <li key={i}>
                    {u.message}
                    {"suggestion" in u && u.suggestion ? <span className="text-slate-600"> → {String(u.suggestion)}</span> : null}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function MultiPick({ label, options, value, onToggle }: { label: string; options: Opt[]; value: string[]; onToggle: (id: string) => void }) {
  const [q, setQ] = useState("");
  const list = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-1">
      <Label>
        {label} {value.length > 0 && <Badge>{value.length}</Badge>}
      </Label>
      <Input className="h-8" placeholder="ค้นหา..." value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-36 overflow-auto rounded-lg border bg-white p-1">
        {list.length === 0 && <div className="p-2 text-xs text-muted">ไม่มีข้อมูล</div>}
        {list.map((o) => (
          <label key={o.id} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-primary-50">
            <Checkbox checked={value.includes(o.id)} onChange={() => onToggle(o.id)} /> <span className="truncate">{o.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
void AlertTriangle;
