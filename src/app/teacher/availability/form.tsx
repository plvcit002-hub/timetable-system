"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { DAY_TH } from "@/lib/utils";

type Row = { id: string; day_of_week: number; start_time: string; end_time: string; reason: string | null; status: string; kind: string };
const STATUS: Record<string, [string, "warning" | "success" | "danger"]> = { pending: ["รออนุมัติ", "warning"], approved: ["อนุมัติแล้ว", "success"], rejected: ["ไม่อนุมัติ", "danger"] };

export function AvailabilityForm({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [f, setF] = useState({ day_of_week: "1", start_time: "08:00", end_time: "10:00", reason: "" });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/teacher/availability", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) return toast.error(j.error);
    toast.success("ส่งคำขอแล้ว รอผู้ดูแลอนุมัติ");
    setF({ ...f, reason: "" });
    router.refresh();
  };
  const remove = async (id: string) => {
    const res = await fetch("/api/teacher/availability", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    const j = await res.json();
    if (!res.ok) return toast.error(j.error);
    toast.success("ยกเลิกคำขอแล้ว");
    router.refresh();
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>ส่งคำขอใหม่</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-3">
            <div>
              <Label>วัน</Label>
              <Select value={f.day_of_week} onChange={(e) => setF({ ...f, day_of_week: e.target.value })}>
                {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                  <option key={d} value={d}>
                    {DAY_TH[d]}
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label>ตั้งแต่</Label>
                <Input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} />
              </div>
              <div>
                <Label>ถึง</Label>
                <Input type="time" value={f.end_time} onChange={(e) => setF({ ...f, end_time: e.target.value })} />
              </div>
            </div>
            <div>
              <Label>เหตุผล</Label>
              <Input value={f.reason} maxLength={300} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="เช่น ประชุมประจำสัปดาห์" />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Plus />} ส่งคำขอ
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>ช่วงเวลาที่แจ้งไว้</CardTitle>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted">ยังไม่มีรายการ</p>
          ) : (
            <div className="divide-y">
              {rows.map((r) => (
                <div key={r.id} className="flex items-center gap-3 py-3 text-sm">
                  <div className="w-24 font-medium">{DAY_TH[r.day_of_week]}</div>
                  <div className="w-32">
                    {r.start_time.slice(0, 5)}–{r.end_time.slice(0, 5)}
                  </div>
                  <div className="flex-1 text-muted">{r.reason || "-"}</div>
                  <Badge variant={STATUS[r.status]?.[1] ?? "muted"}>{STATUS[r.status]?.[0] ?? r.status}</Badge>
                  {r.status === "pending" ? (
                    <Button size="icon" variant="ghost" className="text-danger" onClick={() => remove(r.id)} aria-label="ยกเลิก">
                      <Trash2 />
                    </Button>
                  ) : (
                    <span className="w-9" />
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
