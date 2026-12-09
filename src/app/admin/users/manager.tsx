"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { UserPlus, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { thDate } from "@/lib/utils";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const ROLE: Record<string, string> = { admin: "ผู้ดูแลระบบ", teacher: "ครู", student: "นักเรียน" };

export function UsersManager({ profiles, teachers, students }: { profiles: Row[]; teachers: Row[]; students: Row[] }) {
  const router = useRouter();
  const [form, setForm] = useState({ role: "teacher", email: "", password: "", teacherId: "", studentId: "", fullName: "" });
  const [busy, setBusy] = useState(false);
  const linked = (p: Row) => (p.teacher_id ? teachers.find((t) => t.id === p.teacher_id) : p.student_id ? students.find((s) => s.id === p.student_id) : null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/users", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form) });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) return toast.error(j.error);
    toast.success("สร้างบัญชีแล้ว");
    setForm({ ...form, email: "", password: "", fullName: "" });
    router.refresh();
  };
  const remove = async (id: string) => {
    const res = await fetch("/api/users", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
    const j = await res.json();
    if (!res.ok) return toast.error(j.error);
    toast.success("ลบบัญชีแล้ว");
    router.refresh();
  };
  const pick = (list: Row[], id: string) => list.find((x) => x.id === id);
  return (
    <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>สร้างบัญชีใหม่</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-3">
            <div>
              <Label>บทบาท</Label>
              <Select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                <option value="teacher">ครู</option>
                <option value="student">นักเรียน</option>
                <option value="admin">ผู้ดูแลระบบ</option>
              </Select>
            </div>
            {form.role === "teacher" && (
              <div>
                <Label>ผูกกับข้อมูลครู</Label>
                <Select required value={form.teacherId} onChange={(e) => { const t = pick(teachers, e.target.value); setForm({ ...form, teacherId: e.target.value, fullName: t?.full_name ?? "", email: form.email || t?.email || "" }); }}>
                  <option value="">— เลือก —</option>
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.code} {t.full_name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {form.role === "student" && (
              <div>
                <Label>ผูกกับข้อมูลนักเรียน</Label>
                <Select required value={form.studentId} onChange={(e) => { const s = pick(students, e.target.value); setForm({ ...form, studentId: e.target.value, fullName: s?.full_name ?? "", email: form.email || s?.email || "" }); }}>
                  <option value="">— เลือก —</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code} {s.full_name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div>
              <Label>ชื่อที่แสดง</Label>
              <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </div>
            <div>
              <Label>อีเมล (ใช้เข้าสู่ระบบ)</Label>
              <Input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div>
              <Label>รหัสผ่านเริ่มต้น (อย่างน้อย 8 ตัว)</Label>
              <Input type="text" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <UserPlus />} สร้างบัญชี
            </Button>
          </form>
        </CardContent>
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-primary-50 text-left text-primary-dark">
            <tr>
              <th className="px-4 py-3">ชื่อ</th>
              <th className="px-4 py-3">บทบาท</th>
              <th className="px-4 py-3">ผูกกับข้อมูล</th>
              <th className="px-4 py-3">สร้างเมื่อ</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {profiles.map((p) => {
              const l = linked(p);
              return (
                <tr key={p.id}>
                  <td className="px-4 py-3">{p.full_name}</td>
                  <td className="px-4 py-3">
                    <Badge variant={p.role === "admin" ? "default" : p.role === "teacher" ? "theory" : "activity"}>{ROLE[p.role]}</Badge>
                  </td>
                  <td className="px-4 py-3 text-muted">{l ? `${l.code} ${l.full_name}` : "-"}</td>
                  <td className="px-4 py-3 text-muted">{thDate(p.created_at)}</td>
                  <td className="px-4 py-3 text-right">
                    <Button size="icon" variant="ghost" className="text-danger" onClick={() => remove(p.id)} aria-label="ลบบัญชี">
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
