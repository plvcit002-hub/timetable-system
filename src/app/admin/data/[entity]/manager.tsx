"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, Search, Loader2, Check, Wand2 } from "lucide-react";
import { ENTITIES, type EntityKey, type FieldDef } from "@/lib/entities";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Checkbox } from "@/components/ui/input";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";

type Row = Record<string, unknown>;

export function DataManager({ entity, rows, refs, terms, termId }: { entity: EntityKey; rows: Row[]; refs: Record<string, { id: string; label: string }[]>; terms: { id: string; label: string }[]; termId: string | null }) {
  const def = ENTITIES[entity];
  const router = useRouter();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const refMap = useMemo(() => Object.fromEntries(Object.entries(refs).map(([k, list]) => [k, new Map(list.map((x) => [x.id, x.label]))])), [refs]);
  const cols = def.fields.filter((f) => f.table && !f.virtual);
  const show = (f: FieldDef, v: unknown) => {
    if (v == null || v === "") return <span className="text-slate-300">-</span>;
    if (f.type === "ref") return refMap[f.key]?.get(String(v)) ?? String(v);
    if (f.type === "bool") return v ? <Badge variant="success">ใช่</Badge> : <Badge variant="muted">ไม่</Badge>;
    if (f.type === "enum") {
      const o = f.options?.find((x) => x.value === String(v));
      if (f.key === "learning_type") return <Badge variant={String(v) as "theory"}>{o?.label}</Badge>;
      if (f.key === "status") return <Badge variant={v === "approved" || v === "active" ? "success" : v === "pending" ? "warning" : "muted"}>{o?.label}</Badge>;
      return o?.label ?? String(v);
    }
    if (f.type === "list") return (v as string[]).join(", ");
    if (f.type === "time") return String(v).slice(0, 5);
    return String(v);
  };
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) => cols.some((f) => String(f.type === "ref" ? refMap[f.key]?.get(String(r[f.key])) ?? "" : r[f.key] ?? "").toLowerCase().includes(s)));
  }, [rows, q, cols, refMap]);
  const PAGE = 50;
  const pageRows = filtered.slice(page * PAGE, page * PAGE + PAGE);

  const save = async (values: Row) => {
    setBusy(true);
    const isNew = !values.id;
    const res = await fetch(isNew ? `/api/data/${entity}` : `/api/data/${entity}/${values.id}`, { method: isNew ? "POST" : "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...values, term_id: values.term_id ?? termId }) });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) return toast.error(j.error ?? "บันทึกไม่สำเร็จ");
    toast.success(isNew ? "เพิ่มข้อมูลแล้ว" : "บันทึกการแก้ไขแล้ว");
    setEditing(null);
    setCreating(false);
    router.refresh();
  };
  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    const res = await fetch(`/api/data/${entity}/${deleting.id}`, { method: "DELETE" });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) return toast.error(j.error ?? "ลบไม่สำเร็จ");
    toast.success("ลบข้อมูลแล้ว");
    setDeleting(null);
    router.refresh();
  };
  const approve = async (r: Row, status: "approved" | "rejected") => {
    const res = await fetch(`/api/data/${entity}/${r.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    if (!res.ok) return toast.error((await res.json()).error);
    toast.success(status === "approved" ? "อนุมัติแล้ว" : "ไม่อนุมัติ");
    router.refresh();
  };
  const genSections = async () => {
    setBusy(true);
    const res = await fetch("/api/admin/sections", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ termId }) });
    const j = await res.json();
    setBusy(false);
    if (!res.ok) return toast.error(j.error);
    toast.success(`สร้างกลุ่มการสอนใหม่ ${j.created} รายการ`);
    router.refresh();
  };

  return (
    <Card>
      <div className="flex flex-col gap-3 border-b p-4 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            className="pl-9"
            placeholder="ค้นหา..."
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }}
          />
        </div>
        {def.termScoped && (
          <Select className="md:w-64" value={termId ?? ""} onChange={(e) => router.push(`?term=${e.target.value}`)}>
            {terms.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </Select>
        )}
        {entity === "course_sections" && (
          <Button variant="secondary" onClick={genSections} disabled={busy || !termId}>
            <Wand2 /> สร้างจากแผนการเรียน
          </Button>
        )}
        <Button onClick={() => setCreating(true)} disabled={def.termScoped && !termId}>
          <Plus /> เพิ่ม{def.label}
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-primary-50 text-left text-primary-dark">
            <tr>
              {cols.map((c) => (
                <th key={c.key} className="whitespace-nowrap px-4 py-2.5 font-semibold">
                  {c.label}
                </th>
              ))}
              <th className="px-4 py-2.5 text-right font-semibold">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {pageRows.map((r) => (
              <tr key={String(r.id)} className="hover:bg-slate-50">
                {cols.map((c) => (
                  <td key={c.key} className="max-w-[280px] truncate px-4 py-2.5">
                    {show(c, r[c.key])}
                  </td>
                ))}
                <td className="whitespace-nowrap px-4 py-2 text-right">
                  {entity === "teacher_availability" && r.status === "pending" && (
                    <>
                      <Button size="sm" variant="success" onClick={() => approve(r, "approved")}>
                        <Check /> อนุมัติ
                      </Button>{" "}
                      <Button size="sm" variant="outline" onClick={() => approve(r, "rejected")}>
                        ไม่อนุมัติ
                      </Button>{" "}
                    </>
                  )}
                  <Button size="icon" variant="ghost" onClick={() => setEditing(r)} aria-label="แก้ไข">
                    <Pencil />
                  </Button>
                  <Button size="icon" variant="ghost" onClick={() => setDeleting(r)} aria-label="ลบ" className="text-danger">
                    <Trash2 />
                  </Button>
                </td>
              </tr>
            ))}
            {pageRows.length === 0 && (
              <tr>
                <td colSpan={cols.length + 1} className="px-4 py-10 text-center text-muted">
                  {rows.length === 0 ? `ยังไม่มีข้อมูล${def.label} — กด "เพิ่ม" หรือ "นำเข้าจากไฟล์"` : "ไม่พบข้อมูลที่ค้นหา"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t px-4 py-3 text-sm text-muted">
        <span>
          ทั้งหมด {filtered.length.toLocaleString()} รายการ
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>
            ก่อนหน้า
          </Button>
          <span className="px-2 py-1">
            หน้า {page + 1}/{Math.max(1, Math.ceil(filtered.length / PAGE))}
          </span>
          <Button size="sm" variant="outline" disabled={(page + 1) * PAGE >= filtered.length} onClick={() => setPage(page + 1)}>
            ถัดไป
          </Button>
        </div>
      </div>
      <Dialog open={creating || !!editing} onOpenChange={(o) => !o && (setCreating(false), setEditing(null))}>
        {(creating || editing) && (
          <DialogContent title={editing ? `แก้ไข${def.label}` : `เพิ่ม${def.label}`} className="max-w-2xl">
            <RecordForm fields={def.fields.filter((f) => !f.virtual)} initial={editing ?? {}} refs={refs} busy={busy} onSubmit={save} />
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        {deleting && (
          <DialogContent title="ยืนยันการลบ" description={`ต้องการลบ "${def.display(deleting)}" ใช่หรือไม่? ข้อมูลที่เกี่ยวข้องอาจถูกลบตามไปด้วย`}>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setDeleting(null)}>
                ยกเลิก
              </Button>
              <Button variant="destructive" onClick={remove} disabled={busy}>
                {busy ? <Loader2 className="animate-spin" /> : <Trash2 />} ลบ
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}

function RecordForm({ fields, initial, refs, busy, onSubmit }: { fields: FieldDef[]; initial: Row; refs: Record<string, { id: string; label: string }[]>; busy: boolean; onSubmit: (v: Row) => void }) {
  const [v, setV] = useState<Row>(() => {
    const o: Row = { id: initial.id };
    for (const f of fields) {
      const x = initial[f.key] ?? f.default;
      o[f.key] = f.type === "list" ? ((x as string[]) ?? []).join(" | ") : f.type === "time" && x ? String(x).slice(0, 5) : x ?? (f.type === "bool" ? false : "");
    }
    return o;
  });
  const set = (k: string, x: unknown) => setV((p) => ({ ...p, [k]: x }));
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(v);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((f) => (
          <div key={f.key} className={f.type === "list" || f.key.includes("name") ? "space-y-1 sm:col-span-2" : "space-y-1"}>
            {f.type === "bool" ? (
              <label className="flex items-center gap-2 pt-6 text-sm">
                <Checkbox checked={!!v[f.key]} onChange={(e) => set(f.key, e.target.checked)} /> {f.label}
              </label>
            ) : (
              <>
                <Label>
                  {f.label}
                  {f.required && <span className="text-danger"> *</span>}
                </Label>
                {f.type === "ref" ? (
                  <Select value={String(v[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} required={f.required}>
                    <option value="">— ไม่ระบุ —</option>
                    {(refs[f.key] ?? []).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                ) : f.type === "enum" ? (
                  <Select value={String(v[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} required={f.required}>
                    <option value="">— เลือก —</option>
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input type={f.type === "int" || f.type === "number" ? "number" : f.type === "time" ? "time" : "text"} step={f.type === "number" ? "0.5" : undefined} value={String(v[f.key] ?? "")} onChange={(e) => set(f.key, e.target.value)} required={f.required} min={f.min} max={f.max} />
                )}
                {f.help && <p className="text-xs text-muted">{f.help}</p>}
                {f.type === "list" && <p className="text-xs text-muted">คั่นหลายค่าด้วย | หรือ ,</p>}
              </>
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-end gap-2 border-t pt-4">
        <Button type="submit" disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />} บันทึก
        </Button>
      </div>
    </form>
  );
}
