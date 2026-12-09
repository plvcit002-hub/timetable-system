import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { chunk } from "./fetch-all";
import { fmtTime } from "../scheduler/util";
import type { GenerateResult } from "../scheduler/engine";
import type { Scope } from "./problem";
import type { Settings } from "../scheduler/types";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Persist a run and every candidate as a draft schedule (with its items, scores and evidence). */
export async function persistRun(sb: SupabaseClient, userId: string, scope: Scope, settings: Settings, res: GenerateResult, baselineUsed: Row[], durationMs: number) {
  const { data: run, error } = await sb
    .from("schedule_runs")
    .insert({
      term_id: scope.termId,
      created_by: userId,
      status: res.ok ? "succeeded" : res.candidates.length ? "infeasible" : "failed",
      scope,
      settings,
      seed: settings.seed,
      summary: res.summary,
      precheck: res.precheck,
      reason: res.reason,
      duration_ms: durationMs,
      finished_at: new Date().toISOString(),
    })
    .select("id")
    .single();
  if (error) throw new Error("บันทึกการประมวลผลไม่สำเร็จ: " + error.message);
  const scheduleIds: string[] = [];
  for (const [i, c] of res.candidates.entries()) {
    const { data: sched, error: e2 } = await sb
      .from("schedules")
      .insert({
        run_id: run.id,
        term_id: scope.termId,
        name: `ตัวเลือก ${c.candidateNo} • seed ${c.seed}`,
        candidate_no: c.candidateNo,
        seed: c.seed,
        status: "draft",
        is_best: i === res.bestIndex,
        feasible: c.feasible,
        hard_violations: c.validation.hardViolations,
        unplaced_count: c.unplaced.length,
        overall_score: c.scores.overall,
        scores: c.scores,
        metrics: c.metrics,
        checks: c.validation.checks,
        violations: c.validation.violations.slice(0, 300),
        unplaced: c.unplaced,
        workload_before: c.workloadBefore,
        workload_after: c.workloadAfter,
        reason: i === res.bestIndex ? res.reason : null,
      })
      .select("id")
      .single();
    if (e2) throw new Error("บันทึกตารางไม่สำเร็จ: " + e2.message);
    const rows = [
      ...c.items.map((it) => ({ schedule_id: sched.id, section_id: it.sectionId, meeting_no: it.meetingNo, teacher_id: it.teacherId, classroom_id: it.roomId, day_of_week: it.day, start_time: fmtTime(it.start), end_time: fmtTime(it.end), slot_ids: it.slotIds })),
      // keep out-of-scope sections from the published baseline so the candidate is a complete term timetable
      ...baselineUsed.map((it) => ({ schedule_id: sched.id, section_id: it.section_id, meeting_no: it.meeting_no, teacher_id: it.teacher_id, classroom_id: it.classroom_id, day_of_week: it.day_of_week, start_time: it.start_time, end_time: it.end_time, slot_ids: it.slot_ids, is_locked: true })),
    ];
    for (const part of chunk(rows)) {
      const { error: e3 } = await sb.from("schedule_items").insert(part);
      if (e3) throw new Error("บันทึกคาบเรียนไม่สำเร็จ: " + e3.message);
    }
    scheduleIds.push(sched.id);
  }
  await sb.from("audit_logs").insert({ actor_id: userId, action: "generate", entity: "schedule_runs", entity_id: run.id, details: { ok: res.ok, candidates: res.candidates.length, best: res.bestIndex } });
  return { runId: run.id as string, scheduleIds };
}
