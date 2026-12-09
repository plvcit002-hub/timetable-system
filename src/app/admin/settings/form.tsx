"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock, Save, Loader2, Clock } from "lucide-react";
import type { ConstraintRow } from "@/lib/data/settings";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Checkbox } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/misc";

export function SettingsForm({ constraints, institution, terms, termId, slotCount }: { constraints: ConstraintRow[]; institution: string; terms: { id: string; label: string }[]; termId: string; slotCount: number }) {
  const router = useRouter();
  const [rows, setRows] = useState(constraints);
  const [inst, setInst] = useState(institution);
  const [busy, setBusy] = useState(false);
  const [slotTerm, setSlotTerm] = useState(termId);
  const [slotCfg, setSlotCfg] = useState({ startHour: 8, periodsMorning: 4, periodsAfternoon: 4, minutes: 60, lunchMinutes: 60, days: [1, 2, 3, 4, 5] });
  const hard = rows.filter((r) => r.is_hard || r.key === "travel_time");
  const soft = rows.filter((r) => !r.is_hard && r.weight !== undefined && r.key !== "run_defaults" && r.key !== "travel_time");
  const total = soft.filter((r) => r.enabled).reduce((a, r) => a + Number(r.weight), 0);
  const set = (key: string, patch: Partial<ConstraintRow>) => setRows((p) => p.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const setParam = (key: string, k: string, v: unknown) => setRows((p) => p.map((r) => (r.key === key ? { ...r, params: { ...r.params, [k]: v } } : r)));

  const save = async () => {
    setBusy(true);
    const r1 = await fetch("/api/admin/constraints", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ updates: rows.map((r) => ({ key: r.key, enabled: r.enabled, is_hard: r.is_hard, weight: Number(r.weight), params: r.params })) }) });
    const r2 = await fetch("/api/admin/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ institution_name: inst }) });
    setBusy(false);
    if (!r1.ok) return toast.error((await r1.json()).error);
    if (!r2.ok) return toast.error((await r2.json()).error);
    toast.success("บันทึกการตั้งค่าแล้ว");
    router.refresh();
  };
  const genSlots = async () => {
    setBusy(true);
    const res = await fetch("/api/admin/timeslots", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ termId: slotTerm, ...slotCfg }) });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) return toast.error(j.error);
    toast.success(`สร้างคาบเวลา ${j.created} รายการ`);
    if (j.warning) toast.warning(j.warning);
    router.refresh();
  };
  const run = rows.find((r) => r.key === "run_defaults");
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>ข้อมูลสถานศึกษา</CardTitle>
          <CardDescription>แสดงในหัวกระดาษ PDF และหน้าเว็บ</CardDescription>
        </CardHeader>
        <CardContent>
          <Label>ชื่อสถานศึกษา</Label>
          <Input value={inst} onChange={(e) => setInst(e.target.value)} className="mt-1 max-w-xl" />
        </CardContent>
      </Card>
      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>ข้อบังคับ (Hard Constraints)</CardTitle>
            <CardDescription>ห้ามละเมิด — ตารางที่ละเมิดข้อใดข้อหนึ่งจะเผยแพร่ไม่ได้</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {hard.map((r) => (
              <div key={r.key} className="rounded-lg border p-3">
                <div className="flex items-start gap-2">
                  <Lock className="mt-0.5 h-4 w-4 text-primary" />
                  <div className="flex-1">
                    <div className="font-medium">{r.name}</div>
                    <div className="text-xs text-muted">{r.description}</div>
                  </div>
                  {r.key === "travel_time" ? (
                    <label className="flex items-center gap-1 text-xs">
                      <Checkbox checked={r.is_hard && r.enabled} onChange={(e) => set(r.key, { is_hard: e.target.checked, enabled: true })} /> บังคับ
                    </label>
                  ) : r.key === "activity_prefill" ? (
                    <label className="flex items-center gap-1 text-xs">
                      <Checkbox checked={r.enabled} onChange={(e) => set(r.key, { enabled: e.target.checked })} /> บังคับ
                    </label>
                  ) : (
                    <Badge variant="success">เปิดเสมอ</Badge>
                  )}
                </div>
                {(r.key === "activity_window" || r.key === "activity_prefill") && (
                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-xs">วัน</Label>
                      <Select className="h-9" value={String((r.params as { day?: number }).day ?? 3)} onChange={(e) => setParam(r.key, "day", Number(e.target.value))}>
                        {["", "จันทร์", "อังคาร", "พุธ", "พฤหัสบดี", "ศุกร์"].map((d, i) => i > 0 && <option key={i} value={i}>{d}</option>)}
                      </Select>
                    </div>
                    <div>
                      <Label className="text-xs">เริ่ม</Label>
                      <Input className="h-9" type="time" value={String((r.params as { start?: string }).start ?? (r.key === "activity_window" ? "14:00" : "13:00"))} onChange={(e) => setParam(r.key, "start", e.target.value)} />
                    </div>
                    <div>
                      <Label className="text-xs">สิ้นสุด</Label>
                      <Input className="h-9" type="time" value={String((r.params as { end?: string }).end ?? (r.key === "activity_window" ? "16:00" : "14:00"))} onChange={(e) => setParam(r.key, "end", e.target.value)} />
                    </div>
                    {r.key === "activity_window" && <label className="col-span-3 flex items-center gap-2 text-xs">
                      <Checkbox checked={(r.params as { reserve_for_all?: boolean }).reserve_for_all ?? true} onChange={(e) => setParam(r.key, "reserve_for_all", e.target.checked)} /> สงวนช่วงเวลานี้ไว้สำหรับกิจกรรมเท่านั้น (ห้ามจัดวิชาอื่น)
                    </label>}
                  </div>
                )}
                {r.key === "travel_time" && (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div>
                      <Label className="text-xs">เวลาเปลี่ยนคาบ (นาที)</Label>
                      <Input className="h-9" type="number" value={String((r.params as { passing_minutes?: number }).passing_minutes ?? 10)} onChange={(e) => setParam(r.key, "passing_minutes", Number(e.target.value))} />
                    </div>
                    <div>
                      <Label className="text-xs">ความเร็วเดิน (เมตร/นาที)</Label>
                      <Input className="h-9" type="number" value={String((r.params as { walk_speed?: number }).walk_speed ?? 70)} onChange={(e) => setParam(r.key, "walk_speed", Number(e.target.value))} />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>เงื่อนไขเพิ่มประสิทธิภาพ (Soft Constraints)</CardTitle>
              <CardDescription>น้ำหนักรวม {total}% — ไม่ชดเชยการละเมิดข้อบังคับ</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {soft.map((r) => (
                <div key={r.key} className="rounded-lg border p-3">
                  <div className="flex items-center gap-2">
                    <Checkbox checked={r.enabled} onChange={(e) => set(r.key, { enabled: e.target.checked })} />
                    <div className="flex-1 font-medium">{r.name}</div>
                    <Input type="number" min={0} max={100} className="h-8 w-20" value={String(r.weight)} onChange={(e) => set(r.key, { weight: Number(e.target.value) })} />
                    <span className="text-sm">%</span>
                  </div>
                  <div className="mt-1 text-xs text-muted">{r.description}</div>
                  {r.key === "gap_time" && (
                    <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        ชั่วโมงเรียนสูงสุด/วันของกลุ่ม
                        <Input className="h-8" type="number" value={String((r.params as { max_daily_hours_group?: number }).max_daily_hours_group ?? 8)} onChange={(e) => setParam(r.key, "max_daily_hours_group", Number(e.target.value))} />
                      </div>
                      <div>
                        ชั่วโมงเรียนขั้นต่ำในวันที่มีเรียน
                        <Input className="h-8" type="number" min={0} value={String((r.params as { min_daily_hours_group?: number }).min_daily_hours_group ?? 4)} onChange={(e) => setParam(r.key, "min_daily_hours_group", Number(e.target.value))} />
                      </div>
                      <p className="col-span-2 text-muted">ไม่ให้มีวันที่เรียนน้อยเกินไป เช่น วันพุธที่มีแค่คาบกิจกรรม ระบบจะจัดวิชาอื่นในวันนั้นเพิ่ม</p>
                    </div>
                  )}
                  {r.key === "distribution" && (
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                      <div>
                        ครูสอนสูงสุด/วัน
                        <Input className="h-8" type="number" value={String((r.params as { max_daily_hours_teacher?: number }).max_daily_hours_teacher ?? 6)} onChange={(e) => setParam(r.key, "max_daily_hours_teacher", Number(e.target.value))} />
                      </div>
                      <div>
                        ช่วงเวลาที่เหมาะ เริ่ม
                        <Input className="h-8" type="time" value={String((r.params as { preferred_start?: string }).preferred_start ?? "08:00")} onChange={(e) => setParam(r.key, "preferred_start", e.target.value)} />
                      </div>
                      <div>
                        ถึง
                        <Input className="h-8" type="time" value={String((r.params as { preferred_end?: string }).preferred_end ?? "16:00")} onChange={(e) => setParam(r.key, "preferred_end", e.target.value)} />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
          {run && (
            <Card>
              <CardHeader>
                <CardTitle>ค่าเริ่มต้นการประมวลผล</CardTitle>
              </CardHeader>
              <CardContent className="grid grid-cols-3 gap-3">
                <div>
                  <Label className="text-xs">Seed</Label>
                  <Input type="number" value={String((run.params as { seed?: number }).seed ?? 12345)} onChange={(e) => setParam("run_defaults", "seed", Number(e.target.value))} />
                </div>
                <div>
                  <Label className="text-xs">จำนวนตัวเลือก</Label>
                  <Input type="number" min={1} max={5} value={String((run.params as { candidates?: number }).candidates ?? 3)} onChange={(e) => setParam("run_defaults", "candidates", Number(e.target.value))} />
                </div>
                <div>
                  <Label className="text-xs">เวลาสูงสุด (วินาที)</Label>
                  <Input type="number" min={5} max={45} value={String((run.params as { time_limit_seconds?: number }).time_limit_seconds ?? 40)} onChange={(e) => setParam("run_defaults", "time_limit_seconds", Number(e.target.value))} />
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      <div className="sticky bottom-4 flex justify-end">
        <Button size="lg" onClick={save} disabled={busy} className="shadow-lg">
          {busy ? <Loader2 className="animate-spin" /> : <Save />} บันทึกการตั้งค่า
        </Button>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-4 w-4" /> ตั้งค่าคาบเวลา (Time Slots)
          </CardTitle>
          <CardDescription>
            สร้างคาบมาตรฐานอย่างรวดเร็ว แล้วปรับแต่งรายคาบ (ความยาวต่างกัน, ช่วงห้ามจัด, ช่วงพิเศษ) ได้ที่{" "}
            <Link className="text-primary-dark underline" href="/admin/data/time_slots">
              ข้อมูลคาบเวลา
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {slotCount > 0 && <Alert tone="info">ภาคเรียนปัจจุบันมีคาบเวลาแล้ว {slotCount} รายการ การสร้างใหม่จะแทนที่ของเดิม</Alert>}
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="sm:col-span-2">
              <Label className="text-xs">ภาคเรียน</Label>
              <Select value={slotTerm} onChange={(e) => setSlotTerm(e.target.value)}>
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </div>
            {(
              [
                ["startHour", "เริ่มเรียน (ชั่วโมง)"],
                ["periodsMorning", "คาบเช้า"],
                ["periodsAfternoon", "คาบบ่าย"],
                ["minutes", "นาที/คาบ"],
                ["lunchMinutes", "พักกลางวัน (นาที)"],
              ] as const
            ).map(([k, l]) => (
              <div key={k}>
                <Label className="text-xs">{l}</Label>
                <Input type="number" value={String(slotCfg[k])} onChange={(e) => setSlotCfg({ ...slotCfg, [k]: Number(e.target.value) })} />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <label key={d} className="flex items-center gap-1 text-sm">
                <Checkbox checked={slotCfg.days.includes(d)} onChange={() => setSlotCfg({ ...slotCfg, days: slotCfg.days.includes(d) ? slotCfg.days.filter((x) => x !== d) : [...slotCfg.days, d].sort() })} />
                {["", "จ", "อ", "พ", "พฤ", "ศ", "ส", "อา"][d]}
              </label>
            ))}
          </div>
          <Button variant="secondary" onClick={genSlots} disabled={busy || !slotTerm}>
            <Clock /> สร้างคาบเวลา
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
