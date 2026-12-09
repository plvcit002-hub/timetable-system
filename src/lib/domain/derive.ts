/** Business rules that turn raw curriculum data into scheduling parameters. Shared by import, seed and tests. */
import type { LearningType } from "../scheduler/types";

export interface DerivedSubject {
  hoursPerWeek: number;
  learningType: LearningType;
  requiresConsecutive: boolean;
  minConsecutiveHours: number;
  preferredConsecutiveHours: number;
  sessionsPerWeek: number;
  hoursPerSession: number;
  requiresRoom: boolean;
}

export function isActivityCategory(category: string | null | undefined, name?: string | null) {
  const c = `${category ?? ""} ${name ?? ""}`;
  return /กิจกรรมเสริมหลักสูตร|activity/i.test(category ?? "") || /^กิจกรรม/.test((name ?? "").trim()) && /กิจกรรม/.test(c);
}

/**
 * Vocational rule of thumb (ปวช.):
 *  - activity category -> Wednesday 14:00–16:00 block
 *  - any practice hours -> consecutive block(s); min = min(practice,3) (≥2), preferred = min(total,4)
 *  - theory only -> sessions of up to 2 hours
 */
export function deriveSubject(theory: number, practice: number, category?: string | null, name?: string | null): DerivedSubject {
  const T = Number(theory) || 0;
  const P = Number(practice) || 0;
  const total = T + P;
  if (isActivityCategory(category, name)) {
    return { hoursPerWeek: total || 2, learningType: "activity", requiresConsecutive: true, minConsecutiveHours: total || 2, preferredConsecutiveHours: total || 2, sessionsPerWeek: 1, hoursPerSession: total || 2, requiresRoom: true };
  }
  if (P > 0) {
    const min = Math.max(Math.min(total, 2), Math.min(P, 3));
    const pref = Math.max(min, Math.min(total, 4));
    return { hoursPerWeek: total, learningType: "practice", requiresConsecutive: true, minConsecutiveHours: min, preferredConsecutiveHours: pref, sessionsPerWeek: Math.max(1, Math.round(total / pref)), hoursPerSession: pref, requiresRoom: true };
  }
  const hps = Math.min(2, total) || 1;
  return { hoursPerWeek: total, learningType: "theory", requiresConsecutive: false, minConsecutiveHours: 0, preferredConsecutiveHours: 0, sessionsPerWeek: Math.max(1, Math.ceil(total / hps)), hoursPerSession: hps, requiresRoom: true };
}

export interface SlotTemplate {
  day: number;
  period: number;
  start: string;
  end: string;
  kind: "teach" | "break" | "blocked" | "special";
  label?: string;
}

/** Default Thai vocational-school day: 08:00–17:00, lunch 12:00–13:00, Mon–Fri. */
export function defaultTimeSlots(days = [1, 2, 3, 4, 5]): SlotTemplate[] {
  const out: SlotTemplate[] = [];
  for (const d of days) {
    out.push({ day: d, period: 0, start: "07:40", end: "08:00", kind: "blocked", label: "เข้าแถวเคารพธงชาติ/โฮมรูม" });
    const hours = [8, 9, 10, 11, 13, 14, 15, 16];
    hours.forEach((h, i) => {
      if (h === 13) out.push({ day: d, period: 50, start: "12:00", end: "13:00", kind: "break", label: "พักกลางวัน" });
      out.push({ day: d, period: i + 1, start: `${String(h).padStart(2, "0")}:00`, end: `${String(h + 1).padStart(2, "0")}:00`, kind: "teach" });
    });
  }
  return out.map((s) => (s.period === 50 ? { ...s, period: 45 } : s));
}

export function splitList(v: unknown): string[] {
  if (v == null) return [];
  if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
  return String(v)
    .split(/[|,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Parse "จ 08:00-10:00 | Fri 13:00-16:00" style availability text. */
export function parseTimeWindows(text: string | null | undefined): { day: number; start: string; end: string }[] {
  if (!text) return [];
  const map: Record<string, number> = { จ: 1, จันทร์: 1, mon: 1, อ: 2, อังคาร: 2, tue: 2, พ: 3, พุธ: 3, wed: 3, พฤ: 4, พฤหัส: 4, พฤหัสบดี: 4, thu: 4, ศ: 5, ศุกร์: 5, fri: 5, ส: 6, เสาร์: 6, sat: 6, อา: 7, อาทิตย์: 7, sun: 7 };
  const out: { day: number; start: string; end: string }[] = [];
  for (const part of text.split(/[|;\n]/)) {
    const m = part.trim().match(/^([^\s\d]+)\.?\s*(\d{1,2}[:.]\d{2})?\s*[-–]?\s*(\d{1,2}[:.]\d{2})?/);
    if (!m) continue;
    const d = map[m[1].toLowerCase().replace(/^วัน/, "")];
    if (!d) continue;
    out.push({ day: d, start: (m[2] ?? "00:00").replace(".", ":"), end: (m[3] ?? "23:59").replace(".", ":") });
  }
  return out;
}
