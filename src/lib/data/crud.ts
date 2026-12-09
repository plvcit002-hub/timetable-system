import type { EntityDef } from "../entities";
import { coerce } from "../import/validate";

/** Coerce form input (strings) into a DB record using the entity field definitions. */
export function normalizeRecord(def: EntityDef, body: Record<string, unknown>, partial = false): { record: Record<string, unknown>; errors: string[] } {
  const record: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const f of def.fields) {
    if (f.virtual || f.readonly) continue;
    if (!(f.key in body)) {
      if (!partial && f.required) errors.push(`${f.label}: จำเป็นต้องกรอก`);
      continue;
    }
    const raw = body[f.key];
    if (f.type === "ref") {
      const v = raw == null || raw === "" ? null : String(raw);
      if (f.required && !v) errors.push(`${f.label}: จำเป็นต้องเลือก`);
      record[f.key] = v;
      continue;
    }
    if (f.type === "list" && Array.isArray(raw)) {
      record[f.key] = raw.map(String).filter(Boolean);
      continue;
    }
    if (f.type === "bool" && typeof raw === "boolean") {
      record[f.key] = raw;
      continue;
    }
    const { value, error } = coerce(f, raw == null ? "" : String(raw));
    if (error) errors.push(`${f.label}: ${error}`);
    else if (value === undefined) {
      if (f.required) errors.push(`${f.label}: จำเป็นต้องกรอก`);
      else record[f.key] = f.type === "list" ? [] : f.default !== undefined ? f.default : null;
    } else record[f.key] = f.key === "day_of_week" ? Number(value) : value;
  }
  return { record, errors };
}

/** Map Postgres errors to friendly Thai messages. */
export function friendlyDbError(msg: string): string {
  if (/duplicate key|unique/i.test(msg)) return "ข้อมูลซ้ำกับที่มีอยู่แล้ว (รหัส/ชื่อต้องไม่ซ้ำ)";
  if (/foreign key/i.test(msg)) return "ข้อมูลนี้ถูกใช้งานอยู่โดยข้อมูลอื่น หรืออ้างถึงข้อมูลที่ไม่มีอยู่";
  if (/check constraint/i.test(msg)) return "ค่าที่กรอกไม่ผ่านเงื่อนไขของระบบ (เช่น ค่าติดลบ หรือเวลาสิ้นสุดก่อนเวลาเริ่ม)";
  if (/row-level security|permission/i.test(msg)) return "ไม่มีสิทธิ์แก้ไขข้อมูลนี้";
  return msg;
}
