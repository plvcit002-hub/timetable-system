"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save, Send, Archive, Trash2, ShieldCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";

export function ScheduleActions({ id, status, feasible, compact = false }: { id: string; status: string; feasible: boolean; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | "publish" | "delete">(null);
  const call = async (action: string) => {
    setBusy(action);
    const res = action === "delete" ? await fetch(`/api/schedules/${id}`, { method: "DELETE" }) : await fetch(`/api/schedules/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
    const j = await res.json();
    setBusy(null);
    setConfirm(null);
    if (!res.ok) return toast.error(j.error);
    if (action === "validate") toast[j.report.hardViolations ? "error" : "success"](j.report.hardViolations ? `พบการละเมิด ${j.report.hardViolations} รายการ` : "ตรวจสอบกับข้อมูลปัจจุบันแล้ว: ผ่านทุกข้อบังคับ");
    else toast.success({ save: "บันทึกแล้ว", publish: "เผยแพร่แล้ว", archive: "เก็บถาวรแล้ว", delete: "ลบแล้ว" }[action] ?? "สำเร็จ");
    if (action === "delete") router.push("/admin/schedules");
    router.refresh();
  };
  const size = compact ? "sm" : "default";
  return (
    <div className="flex flex-wrap gap-2">
      <Button size={size} variant="outline" onClick={() => call("validate")} disabled={!!busy}>
        {busy === "validate" ? <Loader2 className="animate-spin" /> : <ShieldCheck />} ตรวจซ้ำ
      </Button>
      {status === "draft" && (
        <Button size={size} variant="secondary" onClick={() => call("save")} disabled={!!busy}>
          <Save /> บันทึก
        </Button>
      )}
      {status !== "published" && (
        <Button size={size} onClick={() => setConfirm("publish")} disabled={!!busy || !feasible} title={feasible ? "" : "ตารางที่ละเมิดข้อบังคับเผยแพร่ไม่ได้"}>
          <Send /> เผยแพร่
        </Button>
      )}
      {status === "saved" && (
        <Button size={size} variant="ghost" onClick={() => call("archive")} disabled={!!busy}>
          <Archive /> เก็บถาวร
        </Button>
      )}
      {status !== "published" && (
        <Button size={size} variant="ghost" className="text-danger" onClick={() => setConfirm("delete")} disabled={!!busy}>
          <Trash2 />
        </Button>
      )}
      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        {confirm && (
          <DialogContent title={confirm === "publish" ? "ยืนยันการเผยแพร่ตาราง" : "ยืนยันการลบตาราง"} description={confirm === "publish" ? "ระบบจะตรวจสอบข้อบังคับกับข้อมูลปัจจุบันอีกครั้งก่อนเผยแพร่ ตารางที่เผยแพร่อยู่เดิมของภาคเรียนนี้จะถูกเก็บถาวร ครูและนักเรียนจะเห็นตารางใหม่ทันที" : "ตารางนี้และคาบเรียนทั้งหมดจะถูกลบถาวร"}>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setConfirm(null)}>
                ยกเลิก
              </Button>
              <Button variant={confirm === "delete" ? "destructive" : "default"} onClick={() => call(confirm)} disabled={!!busy}>
                {busy ? <Loader2 className="animate-spin" /> : confirm === "publish" ? <Send /> : <Trash2 />} ยืนยัน
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
