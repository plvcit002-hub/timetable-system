/**
 * Generic, DB-agnostic import validation. Produces a per-row report (errors with
 * suggestions, warnings, new/update status) and DB-ready records with resolved ids.
 */
import { ENTITIES, type EntityDef, type EntityKey, type FieldDef } from "../entities";
import { deriveSubject, parseTimeWindows, splitList } from "../domain/derive";

export interface Lookup {
  byCode: Map<string, string>;
  byName: Map<string, string>;
}
export type Lookups = Partial<Record<EntityKey, Lookup>> & {
  /** "subjectCode|groupCode|sectionCode" -> section id (for enrollments) */
  sections?: Map<string, string>;
  /** group code -> plan code / activity room id (for study plans) */
  groupPlans?: Map<string, { id: string; plan: string | null; activityRoomId: string | null; size: number }>;
};

export interface RowIssue {
  field?: string;
  label?: string;
  message: string;
  suggestion?: string;
}

export interface ValidatedRow {
  rowNo: number;
  status: "new" | "update" | "error" | "duplicate";
  record: Record<string, unknown>;
  extras: Record<string, unknown>;
  key: string;
  existingId?: string;
  errors: RowIssue[];
  warnings: RowIssue[];
}

export interface ValidationResult {
  entity: EntityKey;
  rows: ValidatedRow[];
  summary: { total: number; valid: number; new: number; update: number; errors: number; duplicates: number; warnings: number };
  autoCreate: { entity: EntityKey; values: string[] }[];
  missingRequiredColumns: string[];
}

const TRUE = new Set(["true", "1", "yes", "y", "ใช่", "มี", "x", "✓", "t"]);
const FALSE = new Set(["false", "0", "no", "n", "ไม่", "ไม่มี", "", "f", "-"]);

export const normKey = (s: unknown) => String(s ?? "").trim().toLowerCase();

export function coerce(f: FieldDef, raw: string): { value: unknown; error?: string; suggestion?: string } {
  const v = raw.trim();
  if (v === "") return { value: undefined };
  switch (f.type) {
    case "text":
      return { value: v };
    case "int":
    case "number": {
      const n = Number(v.replace(/,/g, ""));
      if (!Number.isFinite(n)) return { value: undefined, error: `"${v}" ไม่ใช่ตัวเลข`, suggestion: "ใส่เฉพาะตัวเลข เช่น 18" };
      if (f.type === "int" && !Number.isInteger(n)) return { value: undefined, error: `"${v}" ต้องเป็นจำนวนเต็ม`, suggestion: `ปัดเป็น ${Math.round(n)}` };
      if (f.min != null && n < f.min) return { value: undefined, error: `ต้องไม่น้อยกว่า ${f.min}` };
      if (f.max != null && n > f.max) return { value: undefined, error: `ต้องไม่เกิน ${f.max}` };
      return { value: n };
    }
    case "bool": {
      const l = v.toLowerCase();
      if (TRUE.has(l)) return { value: true };
      if (FALSE.has(l)) return { value: false };
      return { value: undefined, error: `"${v}" ไม่ใช่ค่า ใช่/ไม่ใช่`, suggestion: "ใช้ true/false หรือ ใช่/ไม่" };
    }
    case "enum": {
      const o = f.options?.find((x) => normKey(x.value) === normKey(v) || normKey(x.label) === normKey(v) || normKey(x.label).startsWith(normKey(v)));
      if (!o) return { value: undefined, error: `"${v}" ไม่อยู่ในตัวเลือก`, suggestion: "ใช้ค่า: " + (f.options ?? []).map((x) => `${x.value} (${x.label})`).join(", ") };
      return { value: o.value };
    }
    case "list":
      return { value: splitList(v) };
    case "time": {
      const m = v.match(/^(\d{1,2})[:.](\d{2})/);
      if (!m || +m[1] > 23 || +m[2] > 59) return { value: undefined, error: `"${v}" ไม่ใช่เวลา`, suggestion: "ใช้รูปแบบ HH:MM เช่น 08:00" };
      return { value: `${m[1].padStart(2, "0")}:${m[2]}` };
    }
    case "ref":
      return { value: v };
  }
}

export function validateImport(
  entity: EntityKey,
  mapping: Record<string, string>,
  rows: Record<string, string>[],
  lookups: Lookups,
  existing: Map<string, string>,
  ctx: { termId: string | null; terms?: Map<string, string> },
): ValidationResult {
  const def: EntityDef = ENTITIES[entity];
  const missingRequiredColumns = def.fields
    .filter((f) => f.required && !mapping[f.key] && !(entity === "enrollments" && f.key === "section_id") && !(entity === "subjects" && f.key === "hours_per_week"))
    .map((f) => f.label);
  const out: ValidatedRow[] = [];
  const seen = new Map<string, number>();
  const autoCreate = new Map<EntityKey, Set<string>>();

  rows.forEach((raw, i) => {
    const rowNo = i + 2; // header is row 1
    const record: Record<string, unknown> = {};
    const extras: Record<string, unknown> = {};
    const errors: RowIssue[] = [];
    const warnings: RowIssue[] = [];
    for (const f of def.fields) {
      const col = mapping[f.key];
      const rawVal = col ? raw[col] ?? "" : "";
      const { value, error, suggestion } = coerce(f, rawVal);
      if (error) {
        errors.push({ field: f.key, label: f.label, message: `${f.label}: ${error}`, suggestion });
        continue;
      }
      let v = value;
      if (v === undefined && f.default !== undefined && !f.virtual) v = f.default;
      if (f.type === "ref" && typeof v === "string") {
        const lk = lookups[f.ref!.entity];
        let id: string | undefined;
        for (const by of f.ref!.by) {
          id = (by === "code" ? lk?.byCode : lk?.byName)?.get(normKey(v));
          if (id) break;
        }
        if (!id) {
          if (f.ref!.autoCreate) {
            if (!autoCreate.has(f.ref!.entity)) autoCreate.set(f.ref!.entity, new Set());
            autoCreate.get(f.ref!.entity)!.add(v);
            warnings.push({ field: f.key, label: f.label, message: `${f.label} "${v}" ยังไม่มีในระบบ จะถูกสร้างใหม่อัตโนมัติ` });
            extras["__create_" + f.key] = v;
            v = null;
          } else {
            errors.push({ field: f.key, label: f.label, message: `${f.label}: ไม่พบ "${v}" ในระบบ`, suggestion: `นำเข้า${ENTITIES[f.ref!.entity].label}ก่อน หรือแก้รหัสให้ตรงกับที่มีอยู่` });
            continue;
          }
        } else v = id;
      }
      if (f.virtual) {
        if (v !== undefined) extras[f.key] = v;
        continue;
      }
      if (v !== undefined) record[f.key] = v;
    }

    // ---- entity specific rules ----
    applyRules(entity, record, extras, errors, warnings, lookups, ctx);

    // required
    for (const f of def.fields) {
      if (!f.required || f.virtual) continue;
      const v = record[f.key];
      const pendingCreate = extras["__create_" + f.key] !== undefined;
      if ((v === undefined || v === null || v === "") && !pendingCreate && !errors.some((e) => e.field === f.key))
        errors.push({ field: f.key, label: f.label, message: `${f.label}: ข้อมูลขาดหาย (จำเป็นต้องมี)`, suggestion: `เติมคอลัมน์ "${f.label}" ในแถวนี้` });
    }

    const keyParts = def.naturalKey.map((k) => normKey(record[k] ?? extras["__create_" + k] ?? ""));
    const key = keyParts.join("|");
    let status: ValidatedRow["status"] = "new";
    let existingId: string | undefined;
    if (def.naturalKey.length && keyParts.every(Boolean) === false && !errors.length) {
      // natural key with an optional part (e.g. group_id null) is fine
    }
    if (def.naturalKey.length) {
      if (seen.has(key)) {
        status = "duplicate";
        errors.push({ message: `ข้อมูลซ้ำกับแถวที่ ${seen.get(key)} ในไฟล์ (${def.naturalKey.join(", ")})`, suggestion: "ลบแถวที่ซ้ำ หรือแก้รหัสให้ไม่ซ้ำ" });
      } else seen.set(key, rowNo);
      existingId = existing.get(key);
      if (existingId && status !== "duplicate") {
        status = "update";
        warnings.push({ message: "มีข้อมูลนี้ในระบบแล้ว จะอัปเดตทับด้วยค่าใหม่" });
      }
    }
    if (errors.length && status !== "duplicate") status = "error";
    out.push({ rowNo, status, record, extras, key, existingId, errors, warnings });
  });

  const summary = {
    total: out.length,
    valid: out.filter((r) => r.status === "new" || r.status === "update").length,
    new: out.filter((r) => r.status === "new").length,
    update: out.filter((r) => r.status === "update").length,
    errors: out.filter((r) => r.status === "error").length,
    duplicates: out.filter((r) => r.status === "duplicate").length,
    warnings: out.filter((r) => r.warnings.length).length,
  };
  return { entity, rows: out, summary, autoCreate: [...autoCreate].map(([entity, s]) => ({ entity, values: [...s] })), missingRequiredColumns };
}

function applyRules(entity: EntityKey, r: Record<string, unknown>, x: Record<string, unknown>, errors: RowIssue[], warnings: RowIssue[], lookups: Lookups, ctx: { termId: string | null; terms?: Map<string, string> }) {
  switch (entity) {
    case "departments":
      if (!r.code && r.name) r.code = String(r.name);
      break;
    case "buildings":
      if (!r.code && r.name) r.code = String(r.name);
      break;
    case "classrooms": {
      if (r.is_lab === undefined && r.room_type) r.is_lab = /ปฏิบัติ|โรงฝึก|คอมพิวเตอร์|lab/i.test(String(r.room_type));
      if (r.seats === undefined && r.capacity !== undefined) r.seats = r.capacity;
      if (r.is_active === undefined) r.is_active = true;
      break;
    }
    case "teachers": {
      if (r.max_hours !== undefined && r.min_hours !== undefined && Number(r.max_hours) < Number(r.min_hours))
        errors.push({ field: "max_hours", label: "ชั่วโมงสอนสูงสุด", message: "ชั่วโมงสอนสูงสุดน้อยกว่าขั้นต่ำ", suggestion: "แก้ให้สูงสุด ≥ ขั้นต่ำ" });
      if (x.subject_codes) {
        const missing = (x.subject_codes as string[]).filter((c) => !lookups.subjects?.byCode.get(normKey(c)));
        if (missing.length) warnings.push({ field: "subject_codes", message: `ไม่พบรายวิชา ${missing.join(", ")} (จะข้ามรายการเหล่านี้)`, suggestion: "นำเข้ารายวิชาก่อนนำเข้าครู" });
      }
      if (x.unavailable_times) {
        const w = parseTimeWindows(String(x.unavailable_times));
        if (!w.length) errors.push({ field: "unavailable_times", message: "อ่านเวลาที่ไม่สะดวกไม่ได้", suggestion: "ใช้รูปแบบ จ 08:00-10:00 | ศ 13:00-17:00" });
        else x.unavailable_windows = w;
      }
      break;
    }
    case "subjects": {
      const T = Number(r.theory_hours ?? 0);
      const P = Number(r.practice_hours ?? 0);
      const hours = r.hours_per_week !== undefined ? Number(r.hours_per_week) : T + P;
      if (!hours) {
        errors.push({ field: "hours_per_week", label: "ชั่วโมงเรียน/สัปดาห์", message: "ไม่มีชั่วโมงเรียน (ทฤษฎี+ปฏิบัติ = 0 และไม่ได้ระบุชั่วโมง/สัปดาห์)", suggestion: "ระบุชั่วโมงทฤษฎี/ปฏิบัติ หรือชั่วโมงเรียนต่อสัปดาห์" });
        break;
      }
      const d = deriveSubject(T || (P ? 0 : hours), P, r.category as string, r.name as string);
      d.hoursPerWeek = hours;
      const lt = (r.learning_type as string) ?? d.learningType;
      r.learning_type = lt;
      r.hours_per_week = hours;
      if (r.requires_consecutive === undefined) r.requires_consecutive = lt === "activity" ? true : d.requiresConsecutive;
      if (r.min_consecutive_hours === undefined) r.min_consecutive_hours = lt === "activity" ? hours : d.minConsecutiveHours;
      if (r.preferred_consecutive_hours === undefined) r.preferred_consecutive_hours = lt === "activity" ? hours : d.preferredConsecutiveHours;
      if (r.sessions_per_week === undefined) r.sessions_per_week = d.sessionsPerWeek;
      if (r.hours_per_session === undefined) r.hours_per_session = d.hoursPerSession;
      if (r.requires_room === undefined) r.requires_room = true;
      if (Number(r.preferred_consecutive_hours) && Number(r.preferred_consecutive_hours) < Number(r.min_consecutive_hours))
        errors.push({ field: "preferred_consecutive_hours", message: "ชั่วโมงต่อเนื่องที่ต้องการน้อยกว่าขั้นต่ำ", suggestion: "ตั้งค่าที่ต้องการ ≥ ขั้นต่ำ" });
      if (lt === "activity" && hours > 2) warnings.push({ message: "วิชากิจกรรมจัดได้เฉพาะพุธ 14:00–16:00 (สูงสุด 2 ชั่วโมง)", suggestion: "ตรวจสอบชั่วโมงกิจกรรม" });
      if (x.room_codes) {
        const missing = (x.room_codes as string[]).filter((c) => !lookups.classrooms?.byCode.get(normKey(c)));
        if (missing.length) warnings.push({ message: `ไม่พบห้อง ${missing.join(", ")} (จะข้าม)`, suggestion: "นำเข้าห้องเรียนก่อน" });
      }
      break;
    }
    case "student_groups": {
      const lvl = String(r.level ?? "").trim();
      if (/^\d+$/.test(lvl)) r.level = `ปวช.${lvl}`;
      if (!r.name) {
        const dept = x.__create_department_id ?? [...(lookups.departments?.byName ?? new Map())].find(([, id]) => id === r.department_id)?.[0] ?? "";
        r.name = `${dept ? dept + " " : ""}${r.level ?? ""}${r.group_no ? "/" + r.group_no : ""}`.trim() || String(r.code ?? "");
      }
      break;
    }
    case "course_sections":
    case "time_slots":
      if (!ctx.termId) errors.push({ message: "ยังไม่ได้เลือกภาคเรียน", suggestion: "เลือกภาคเรียนในขั้นตอนที่ 2" });
      r.term_id = ctx.termId;
      if (entity === "course_sections" && !r.section_code) r.section_code = "1";
      if (entity === "time_slots" && r.start_time && r.end_time && String(r.end_time) <= String(r.start_time)) errors.push({ message: "เวลาสิ้นสุดต้องหลังเวลาเริ่ม" });
      break;
    case "study_plan_items": {
      const term = x.academic_year && x.semester ? ctx.terms?.get(`${x.academic_year}|${x.semester}`) : ctx.termId;
      if (x.academic_year && x.semester && !term) {
        x.__create_term = `${x.academic_year}|${x.semester}`;
        warnings.push({ message: `ภาคเรียน ${x.semester}/${x.academic_year} ยังไม่มีในระบบ จะถูกสร้างใหม่` });
      } else if (!term) errors.push({ message: "ไม่ทราบภาคเรียนของแผนการเรียน", suggestion: "เพิ่มคอลัมน์ภาคเรียน/ปีการศึกษา หรือเลือกภาคเรียนในขั้นตอนที่ 2" });
      r.term_id = term ?? null;
      const lvl = String(r.level ?? "").trim();
      if (/^\d+$/.test(lvl)) r.level = `ปวช.${lvl}`;
      break;
    }
    case "enrollments": {
      if (!ctx.termId) errors.push({ message: "ยังไม่ได้เลือกภาคเรียน" });
      const key = `${normKey(x.subject_code)}|${normKey(x.group_code)}|${normKey(x.section_code || "1")}`;
      const sid = lookups.sections?.get(key);
      if (!sid) errors.push({ field: "section_id", message: `ไม่พบกลุ่มการสอน วิชา ${x.subject_code ?? "?"} กลุ่ม ${x.group_code ?? "-"} ตอน ${x.section_code || "1"} ในภาคเรียนนี้`, suggestion: "สร้างกลุ่มการสอน (หรือนำเข้าแผนการเรียน) ก่อน" });
      else r.section_id = sid;
      break;
    }
    case "teacher_availability":
      if (r.start_time && r.end_time && String(r.end_time) <= String(r.start_time)) errors.push({ message: "เวลาสิ้นสุดต้องหลังเวลาเริ่ม" });
      r.term_id = ctx.termId;
      break;
  }
}
