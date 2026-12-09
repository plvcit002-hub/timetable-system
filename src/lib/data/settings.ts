import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_SETTINGS, type Settings, type Weights } from "../scheduler/types";
import { toMinutes } from "../scheduler/util";

export interface ConstraintRow {
  id: string;
  key: string;
  name: string;
  description: string | null;
  is_hard: boolean;
  enabled: boolean;
  weight: number;
  params: Record<string, unknown>;
  sort_order: number;
}

export const WEIGHT_KEYS: Record<string, keyof Weights> = {
  workload_balance: "workload",
  gap_time: "gap",
  building_transition: "building",
  resource_efficiency: "resource",
  distribution: "distribution",
};

/** Translate the editable constraint registry into engine settings. */
export function settingsFromConstraints(rows: ConstraintRow[], override: Partial<Settings> = {}): Settings {
  const s: Settings = structuredClone(DEFAULT_SETTINGS);
  const by = new Map(rows.map((r) => [r.key, r]));
  for (const [k, w] of Object.entries(WEIGHT_KEYS)) {
    const r = by.get(k);
    if (r) s.weights[w] = r.enabled ? Number(r.weight) : 0;
  }
  const act = by.get("activity_window");
  if (act) {
    const p = act.params as { day?: number; start?: string; end?: string; reserve_for_all?: boolean };
    s.activity = { day: p.day ?? 3, start: toMinutes(p.start ?? "14:00"), end: toMinutes(p.end ?? "16:00"), reserveForAll: p.reserve_for_all ?? true };
  }
  const travel = by.get("travel_time");
  if (travel) {
    const p = travel.params as { passing_minutes?: number; walk_speed?: number };
    s.travelHard = travel.enabled && travel.is_hard;
    s.passingMinutes = p.passing_minutes ?? s.passingMinutes;
    s.walkSpeed = p.walk_speed ?? s.walkSpeed;
  }
  const gap = by.get("gap_time");
  if (gap) {
    const p = gap.params as { max_daily_hours_group?: number; min_daily_hours_group?: number };
    s.maxDailyHoursGroup = Number(p.max_daily_hours_group ?? s.maxDailyHoursGroup);
    s.minDailyHoursGroup = Number(p.min_daily_hours_group ?? s.minDailyHoursGroup);
  }
  const dist = by.get("distribution");
  if (dist) {
    const p = dist.params as { max_daily_hours_teacher?: number; preferred_start?: string; preferred_end?: string };
    s.maxDailyHoursTeacher = p.max_daily_hours_teacher ?? s.maxDailyHoursTeacher;
    if (p.preferred_start) s.preferredStart = toMinutes(p.preferred_start);
    if (p.preferred_end) s.preferredEnd = toMinutes(p.preferred_end);
  }
  const fill = by.get("activity_prefill");
  if (fill) {
    const p = fill.params as { day?: number; start?: string; end?: string };
    s.mustFill = fill.enabled ? [{ day: p.day ?? 3, start: toMinutes(p.start ?? "13:00"), end: toMinutes(p.end ?? "14:00") }] : [];
  }
  const run = by.get("run_defaults");
  if (run) {
    const p = run.params as { seed?: number; candidates?: number; time_limit_seconds?: number };
    if (p.seed != null) s.seed = p.seed;
    if (p.candidates != null) s.candidates = p.candidates;
    if (p.time_limit_seconds != null) s.timeLimitMs = p.time_limit_seconds * 1000;
  }
  return { ...s, ...override, weights: { ...s.weights, ...(override.weights ?? {}) } };
}

export async function loadConstraints(sb: SupabaseClient): Promise<ConstraintRow[]> {
  const { data, error } = await sb.from("scheduling_constraints").select("*").order("sort_order");
  if (error) throw new Error(error.message);
  return (data ?? []) as ConstraintRow[];
}

export async function getAppSettings(sb: SupabaseClient) {
  const { data } = await sb.from("app_settings").select("key, value");
  const m = new Map((data ?? []).map((r) => [r.key as string, r.value]));
  return { institutionName: (m.get("institution_name") as string) ?? "วิทยาลัยเทคนิคตัวอย่าง", institutionShort: (m.get("institution_short") as string) ?? "" };
}
