"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Upload, FileSpreadsheet, Loader2, CheckCircle2, XCircle, AlertTriangle, Download, ArrowRight, Play, RotateCcw } from "lucide-react";
import { ENTITIES, IMPORT_ORDER, autoMap, type EntityKey } from "@/lib/entities";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, Label, Checkbox } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/misc";
import { cn, thDate } from "@/lib/utils";

interface RowIssue { field?: string; label?: string; message: string; suggestion?: string }
interface VRow { rowNo: number; status: "new" | "update" | "error" | "duplicate"; errors: RowIssue[]; warnings: RowIssue[] }
interface VResult { rows: VRow[]; summary: { total: number; valid: number; new: number; update: number; errors: number; duplicates: number; warnings: number }; autoCreate: { entity: EntityKey; values: string[] }[]; missingRequiredColumns: string[] }
interface FileState {
  key: string;
  fileName: string;
  storagePath: string | null;
  headers: string[];
  rows: Record<string, string>[];
  entity: EntityKey | "";
  mapping: Record<string, string>;
  validation?: VResult;
  status: "parsed" | "validating" | "validated" | "committing" | "done" | "error";
  result?: { inserted: number; updated: number; skipped: number; created: string[]; derived: string[] };
  error?: string;
}

const STEPS = ["อัปโหลดไฟล์", "เลือกประเภทข้อมูล", "จับคู่คอลัมน์", "ตรวจสอบและพรีวิว", "ยืนยันนำเข้า", "สรุปผล"];
const TEMPLATES = ["teachers", "subjects", "classrooms", "students", "student_groups", "enrollments", "teacher_subjects", "subject_rooms", "study_plans", "course_sections", "time_slots", "teacher_availability", "departments", "buildings"];
const SAMPLE_FILES = ["teachers.csv", "teacher_courses.csv", "courses.csv", "student_groups.csv", "rooms.csv", "course_rooms.csv", "study_plans.csv", "students.csv"];

export function ImportWizard({ terms, defaultTerm, initialEntity, jobs }: { terms: { id: string; label: string }[]; defaultTerm: string | null; initialEntity: string | null; jobs: Record<string, unknown>[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<FileState[]>([]);
  const [active, setActive] = useState(0);
  const [termId, setTermId] = useState(defaultTerm ?? "");
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [runningAll, setRunningAll] = useState(false);
  const f = files[active];
  const step = !f ? 0 : f.status === "done" ? 5 : f.validation ? (f.validation.summary.errors + f.validation.summary.duplicates > 0 && !skipInvalid ? 3 : 4) : f.entity ? 2 : 1;

  const update = (i: number, patch: Partial<FileState>) => setFiles((p) => p.map((x, k) => (k === i ? { ...x, ...patch } : x)));

  const onFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setUploading(true);
    const parsed: FileState[] = [];
    for (const file of Array.from(list)) {
      const fd = new FormData();
      fd.append("file", file);
      if (initialEntity && list.length === 1) fd.append("entity", initialEntity);
      const res = await fetch("/api/import/parse", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) {
        toast.error(`${file.name}: ${j.error}`);
        continue;
      }
      parsed.push({ key: `${file.name}-${Date.now()}-${Math.random()}`, fileName: j.fileName, storagePath: j.storagePath, headers: j.headers, rows: j.rows, entity: j.entity ?? "", mapping: j.mapping ?? {}, status: "parsed" });
    }
    // reference data first
    parsed.sort((a, b) => IMPORT_ORDER.indexOf(a.entity as EntityKey) - IMPORT_ORDER.indexOf(b.entity as EntityKey));
    setFiles((p) => [...p, ...parsed]);
    setActive(files.length);
    setUploading(false);
    if (parsed.length) toast.success(`อ่านไฟล์แล้ว ${parsed.length} ไฟล์`);
  };

  const validate = async (i: number, fs = files[i]): Promise<VResult | null> => {
    if (!fs.entity) return null;
    update(i, { status: "validating" });
    const res = await fetch("/api/import/validate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entity: fs.entity, mapping: fs.mapping, rows: fs.rows, termId }) });
    const j = await res.json();
    if (!res.ok) {
      update(i, { status: "error", error: j.error });
      toast.error(j.error);
      return null;
    }
    update(i, { status: "validated", validation: j });
    return j;
  };

  const commit = async (i: number, fs = files[i]) => {
    update(i, { status: "committing" });
    const res = await fetch("/api/import/commit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entity: fs.entity, mapping: fs.mapping, rows: fs.rows, termId, skipInvalid, fileName: fs.fileName, storagePath: fs.storagePath }) });
    const j = await res.json();
    if (!res.ok) {
      update(i, { status: "validated", validation: j.validation ?? fs.validation, error: j.error });
      toast.error(j.error);
      return false;
    }
    update(i, { status: "done", result: j.result, error: undefined });
    toast.success(`${fs.fileName}: เพิ่ม ${j.result.inserted} แก้ไข ${j.result.updated} ข้าม ${j.result.skipped}`);
    router.refresh();
    return true;
  };

  const runAll = async () => {
    setRunningAll(true);
    for (let i = 0; i < files.length; i++) {
      const fs = files[i];
      if (fs.status === "done" || !fs.entity) continue;
      setActive(i);
      const v = await validate(i, fs);
      if (!v) break;
      if ((v.summary.errors + v.summary.duplicates > 0 && !skipInvalid) || v.missingRequiredColumns.length) {
        toast.warning(`${fs.fileName} มีแถวที่ไม่ผ่านการตรวจสอบ — หยุดเพื่อให้ตรวจแก้ก่อน`);
        break;
      }
      if (!(await commit(i, fs))) break;
    }
    setRunningAll(false);
  };

  const def = f?.entity ? ENTITIES[f.entity] : null;
  const shownRows = f?.validation ? f.validation.rows.filter((r) => !onlyErrors || r.errors.length) : [];
  const needsTerm = def?.termScoped || f?.entity === "enrollments";

  return (
    <div className="space-y-6">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {STEPS.map((s, i) => (
          <li key={s} className={cn("rounded-lg border px-3 py-2 text-sm", i === step ? "border-primary bg-primary-50 font-semibold text-primary-dark" : i < step ? "border-green-200 bg-green-50 text-green-700" : "bg-white text-muted")}>
            {i + 1}. {s}
          </li>
        ))}
      </ol>

      <div className="grid gap-6 xl:grid-cols-[320px_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>1. อัปโหลดไฟล์</CardTitle>
              <CardDescription>ลากไฟล์มาวาง หรือกดเลือก (เลือกได้หลายไฟล์)</CardDescription>
            </CardHeader>
            <CardContent>
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  onFiles(e.dataTransfer.files);
                }}
                onClick={() => input.current?.click()}
                className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-primary/40 bg-primary-50/50 p-6 text-center hover:bg-primary-50"
              >
                {uploading ? <Loader2 className="h-8 w-8 animate-spin text-primary" /> : <Upload className="h-8 w-8 text-primary" />}
                <div className="text-sm font-medium">คลิกหรือวางไฟล์ .csv .xlsx .json</div>
              </div>
              <input ref={input} type="file" multiple accept=".csv,.xlsx,.json,.txt" className="hidden" onChange={(e) => onFiles(e.target.files)} />
              <div className="mt-4 space-y-1">
                <Label>ภาคเรียนสำหรับข้อมูลรายภาคเรียน</Label>
                <Select value={termId} onChange={(e) => setTermId(e.target.value)}>
                  <option value="">— ไม่ระบุ —</option>
                  {terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
                </Select>
                <p className="text-xs text-muted">ใช้กับ กลุ่มการสอน คาบเวลา การลงทะเบียน (แผนการเรียนใช้ภาคเรียนจากในไฟล์)</p>
              </div>
            </CardContent>
          </Card>
          {files.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>ไฟล์ที่อัปโหลด</CardTitle>
                <CardDescription>เรียงตามลำดับการนำเข้าที่ถูกต้อง (ข้อมูลอ้างอิงก่อน)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {files.map((x, i) => (
                  <button key={x.key} onClick={() => setActive(i)} className={cn("flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm", i === active ? "border-primary bg-primary-50" : "hover:bg-slate-50")}>
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-primary" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{x.fileName}</div>
                      <div className="text-xs text-muted">
                        {x.entity ? ENTITIES[x.entity].label : "ยังไม่เลือกประเภท"} • {x.rows.length} แถว
                      </div>
                    </div>
                    {x.status === "done" ? <CheckCircle2 className="h-4 w-4 text-success" /> : x.validation && x.validation.summary.errors + x.validation.summary.duplicates > 0 ? <XCircle className="h-4 w-4 text-danger" /> : x.status === "validating" || x.status === "committing" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  </button>
                ))}
                <Button className="w-full" onClick={runAll} disabled={runningAll || files.every((x) => x.status === "done")}>
                  {runningAll ? <Loader2 className="animate-spin" /> : <Play />} ตรวจและนำเข้าทุกไฟล์ตามลำดับ
                </Button>
                <label className="flex items-start gap-2 text-xs text-muted">
                  <Checkbox checked={skipInvalid} onChange={(e) => setSkipInvalid(e.target.checked)} className="mt-0.5" />
                  ยืนยันให้ข้ามแถวที่ไม่ผ่านการตรวจสอบ (แถวที่ข้ามจะแสดงในสรุปผลและบันทึกในประวัติการนำเข้า)
                </label>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle>Template และชุดข้อมูลตัวอย่าง</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATES.map((t) => (
                  <a key={t} href={`/templates/${t}_template.csv`} download className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs hover:bg-primary-50">
                    <Download className="h-3 w-3" /> {t}_template.csv
                  </a>
                ))}
              </div>
              {["small", "medium", "large"].map((size) => (
                <div key={size}>
                  <div className="font-medium">ชุดข้อมูล{size === "small" ? "ขนาดเล็ก" : size === "medium" ? "ขนาดกลาง (ข้อมูลจริงอาชีวศึกษา)" : "ขนาดใหญ่"}</div>
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {SAMPLE_FILES.map((fn) => (
                      <a key={fn} href={`/samples/${size}/${fn}`} download className="rounded-md bg-slate-100 px-2 py-0.5 text-xs hover:bg-primary-100">
                        {fn}
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          {!f && (
            <Card>
              <CardContent className="p-10 text-center text-muted">
                อัปโหลดไฟล์เพื่อเริ่มต้น — ระบบจะเดาประเภทข้อมูลและจับคู่คอลัมน์ให้อัตโนมัติ
                <br />
                ชุดข้อมูลอาชีวศึกษา 7 ไฟล์ (teachers, teacher_courses, courses, student_groups, rooms, course_rooms, study_plans) อัปโหลดพร้อมกันได้เลย
              </CardContent>
            </Card>
          )}
          {f && (
            <>
              <Card>
                <CardHeader>
                  <CardTitle>2. เลือกประเภทข้อมูล — {f.fileName}</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-1">
                    <Label>ประเภทข้อมูลที่จะนำเข้า</Label>
                    <Select
                      value={f.entity}
                      onChange={(e) => {
                        const ent = e.target.value as EntityKey;
                        update(active, { entity: ent, mapping: ent ? autoMap(ENTITIES[ent], f.headers) : {}, validation: undefined, status: "parsed" });
                      }}
                    >
                      <option value="">— เลือก —</option>
                      {IMPORT_ORDER.map((k) => (
                        <option key={k} value={k}>
                          {ENTITIES[k].label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="text-sm text-muted">{def?.description}</div>
                  {needsTerm && !termId && <Alert tone="warning">ข้อมูลประเภทนี้ต้องเลือกภาคเรียนก่อน (แผงด้านซ้าย)</Alert>}
                </CardContent>
              </Card>
              {def && (
                <Card>
                  <CardHeader>
                    <CardTitle>3. จับคู่คอลัมน์</CardTitle>
                    <CardDescription>คอลัมน์ในไฟล์ → ข้อมูลในระบบ (ช่องที่มี * จำเป็นต้องจับคู่)</CardDescription>
                  </CardHeader>
                  <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {def.fields.map((fd) => (
                      <div key={fd.key} className="space-y-1">
                        <Label className="text-xs">
                          {fd.label}
                          {fd.required && <span className="text-danger"> *</span>}
                        </Label>
                        <Select
                          className={cn("h-9", fd.required && !f.mapping[fd.key] && "border-red-300")}
                          value={f.mapping[fd.key] ?? ""}
                          onChange={(e) => update(active, { mapping: { ...f.mapping, [fd.key]: e.target.value }, validation: undefined, status: "parsed" })}
                        >
                          <option value="">— ไม่ใช้ —</option>
                          {f.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </Select>
                      </div>
                    ))}
                  </CardContent>
                  <div className="flex justify-end border-t px-5 py-3">
                    <Button onClick={() => validate(active)} disabled={f.status === "validating" || (needsTerm && !termId)}>
                      {f.status === "validating" ? <Loader2 className="animate-spin" /> : <ArrowRight />} ตรวจสอบข้อมูล
                    </Button>
                  </div>
                </Card>
              )}
              {f.validation && (
                <Card>
                  <CardHeader>
                    <CardTitle>4. ผลการตรวจสอบและพรีวิว</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {f.validation.missingRequiredColumns.length > 0 && <Alert tone="danger" title="ยังไม่ได้จับคู่คอลัมน์ที่จำเป็น">{f.validation.missingRequiredColumns.join(", ")}</Alert>}
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                      <Pill label="ทั้งหมด" v={f.validation.summary.total} />
                      <Pill label="เพิ่มใหม่" v={f.validation.summary.new} tone="success" />
                      <Pill label="อัปเดต" v={f.validation.summary.update} tone="primary" />
                      <Pill label="ผิดพลาด" v={f.validation.summary.errors} tone="danger" />
                      <Pill label="ข้อมูลซ้ำ" v={f.validation.summary.duplicates} tone="warning" />
                    </div>
                    {f.validation.autoCreate.map((a) => (
                      <Alert key={a.entity} tone="info" title={`จะสร้าง${ENTITIES[a.entity].label}ใหม่อัตโนมัติ ${a.values.length} รายการ`}>
                        {a.values.join(", ")}
                      </Alert>
                    ))}
                    {f.error && <Alert tone="danger">{f.error}</Alert>}
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox checked={onlyErrors} onChange={(e) => setOnlyErrors(e.target.checked)} /> แสดงเฉพาะแถวที่มีปัญหา
                    </label>
                    <div className="max-h-[480px] overflow-auto rounded-lg border">
                      <table className="w-full text-xs">
                        <thead className="sticky top-0 bg-primary-50 text-left text-primary-dark">
                          <tr>
                            <th className="px-2 py-2">แถว</th>
                            <th className="px-2 py-2">สถานะ</th>
                            {f.headers.slice(0, 6).map((h) => (
                              <th key={h} className="px-2 py-2">
                                {h}
                              </th>
                            ))}
                            <th className="px-2 py-2">ปัญหา / คำแนะนำ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {shownRows.slice(0, 500).map((r) => (
                            <tr key={r.rowNo} className={r.errors.length ? "bg-red-50/60" : r.warnings.length ? "bg-yellow-50/50" : ""}>
                              <td className="px-2 py-1.5 text-muted">{r.rowNo}</td>
                              <td className="px-2 py-1.5">
                                <Badge variant={r.status === "new" ? "success" : r.status === "update" ? "default" : r.status === "duplicate" ? "warning" : "danger"}>{{ new: "ใหม่", update: "อัปเดต", error: "ผิดพลาด", duplicate: "ซ้ำ" }[r.status]}</Badge>
                              </td>
                              {f.headers.slice(0, 6).map((h) => (
                                <td key={h} className="max-w-[160px] truncate px-2 py-1.5">
                                  {f.rows[r.rowNo - 2]?.[h]}
                                </td>
                              ))}
                              <td className="px-2 py-1.5">
                                {r.errors.map((e, k) => (
                                  <div key={k} className="text-red-700">
                                    ✗ {e.message}
                                    {e.suggestion && <span className="text-slate-600"> → {e.suggestion}</span>}
                                  </div>
                                ))}
                                {r.warnings.map((e, k) => (
                                  <div key={k} className="text-yellow-800">
                                    ⚠ {e.message}
                                  </div>
                                ))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                  <div className="flex flex-col gap-3 border-t px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="text-sm text-muted">
                      {f.validation.summary.errors + f.validation.summary.duplicates > 0
                        ? skipInvalid
                          ? `จะนำเข้า ${f.validation.summary.valid} แถว และข้าม ${f.validation.summary.errors + f.validation.summary.duplicates} แถวที่มีปัญหา`
                          : "แก้ไขไฟล์แล้วอัปโหลดใหม่ หรือติ๊กยืนยันข้ามแถวที่ผิดในแผงด้านซ้าย"
                        : `พร้อมนำเข้า ${f.validation.summary.valid} แถว`}
                    </div>
                    <div className="flex gap-2">
                      <Button variant="outline" onClick={() => validate(active)}>
                        <RotateCcw /> ตรวจอีกครั้ง
                      </Button>
                      <Button onClick={() => commit(active)} disabled={f.status === "committing" || f.status === "done" || f.validation.summary.valid === 0 || f.validation.missingRequiredColumns.length > 0 || (f.validation.summary.errors + f.validation.summary.duplicates > 0 && !skipInvalid)}>
                        {f.status === "committing" ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} 5. ยืนยันนำเข้า
                      </Button>
                    </div>
                  </div>
                </Card>
              )}
              {f.result && (
                <Card className="border-green-200">
                  <CardHeader>
                    <CardTitle className="text-success">6. สรุปผลการนำเข้า</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    <div className="grid grid-cols-3 gap-2">
                      <Pill label="เพิ่มใหม่" v={f.result.inserted} tone="success" />
                      <Pill label="อัปเดต" v={f.result.updated} tone="primary" />
                      <Pill label="ข้าม" v={f.result.skipped} tone={f.result.skipped ? "warning" : "muted"} />
                    </div>
                    {[...f.result.created, ...f.result.derived].map((c) => (
                      <div key={c} className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-success" /> {c}
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </>
          )}
          <Card>
            <CardHeader>
              <CardTitle>ประวัติการนำเข้าล่าสุด</CardTitle>
            </CardHeader>
            <CardContent>
              {jobs.length === 0 ? (
                <p className="text-sm text-muted">ยังไม่มี</p>
              ) : (
                <div className="divide-y text-sm">
                  {jobs.map((j) => (
                    <div key={String(j.id)} className="flex flex-wrap gap-x-4 py-2">
                      <span className="font-medium">{ENTITIES[j.entity as EntityKey]?.label ?? String(j.entity)}</span>
                      <span className="text-muted">{String(j.file_name ?? "")}</span>
                      <span>
                        +{String(j.inserted_rows)} / ~{String(j.updated_rows)} / ข้าม {String(j.skipped_rows)}
                      </span>
                      <span className="text-muted">{thDate(j.created_at as string)}</span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Pill({ label, v, tone = "muted" }: { label: string; v: number; tone?: "muted" | "success" | "danger" | "warning" | "primary" }) {
  const c = { muted: "bg-slate-50 text-slate-700", success: "bg-green-50 text-green-700", danger: "bg-red-50 text-red-700", warning: "bg-yellow-50 text-yellow-800", primary: "bg-primary-50 text-primary-dark" }[tone];
  return (
    <div className={cn("rounded-lg px-3 py-2", c)}>
      <div className="text-xs">{label}</div>
      <div className="text-xl font-bold">{v}</div>
    </div>
  );
}
void AlertTriangle;
