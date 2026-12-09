import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { buildProblem, loadPublishedItems, loadRaw, type Scope } from "@/lib/data/problem";
import { loadConstraints, settingsFromConstraints } from "@/lib/data/settings";
import { persistRun } from "@/lib/data/run";
import { generate } from "@/lib/scheduler/engine";
import type { ProgressEvent, Settings } from "@/lib/scheduler/types";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

/**
 * Runs the solver on the server and streams progress as NDJSON lines:
 *   {"type":"progress", ...}  …  {"type":"result", ...} | {"type":"error", ...}
 */
export async function POST(req: Request) {
  let session;
  try {
    session = await apiRequire("admin");
  } catch (e) {
    return apiError(e);
  }
  const body = (await req.json()) as { scope: Scope; overrides?: Partial<Settings> };
  const scope = body.scope;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(encoder.encode(JSON.stringify(o) + "\n"));
      const t0 = Date.now();
      try {
        if (!scope?.termId) throw new Error("กรุณาเลือกภาคเรียน");
        send({ type: "progress", stage: "analyze", percent: 1, message: "กำลังโหลดข้อมูลจากฐานข้อมูล" });
        const sb = await createClient();
        const [raw, constraints, published] = await Promise.all([loadRaw(sb, scope.termId), loadConstraints(sb), loadPublishedItems(sb, scope.termId)]);
        const o = body.overrides ?? {};
        const settings = settingsFromConstraints(constraints, {
          ...(o.seed != null ? { seed: Math.trunc(Number(o.seed)) >>> 0 } : {}),
          ...(o.candidates != null ? { candidates: Math.max(1, Math.min(5, Number(o.candidates))) } : {}),
          ...(o.weights ? { weights: o.weights } : {}),
          timeLimitMs: Math.min(45_000, Number(o.timeLimitMs ?? 40_000)),
        } as Partial<Settings>);
        const { input, baselineUsed, warnings } = buildProblem(raw, scope, settings, published.items);
        for (const w of warnings) send({ type: "warning", message: w });
        let last = 0;
        const result = generate(input, (e: ProgressEvent) => {
          // throttle progress lines
          if (e.percent !== last || e.stage === "done" || e.stage === "failed") {
            last = e.percent;
            send({ type: "progress", ...e });
          }
        });
        send({ type: "progress", stage: "score", percent: 99, message: "กำลังบันทึกผลลัพธ์" });
        const saved = await persistRun(sb, session.userId, scope, settings, result, baselineUsed, Date.now() - t0);
        send({
          type: "result",
          ok: result.ok,
          reason: result.reason,
          runId: saved.runId,
          scheduleIds: saved.scheduleIds,
          bestIndex: result.bestIndex,
          precheck: result.precheck,
          summary: result.summary,
          durationMs: Date.now() - t0,
          candidates: result.candidates.map((c, i) => ({
            scheduleId: saved.scheduleIds[i],
            candidateNo: c.candidateNo,
            seed: c.seed,
            feasible: c.feasible,
            scores: c.scores,
            metrics: c.metrics,
            hardViolations: c.validation.hardViolations,
            unplaced: c.unplaced,
            violations: c.validation.violations.slice(0, 50),
            checks: c.validation.checks,
            stats: c.stats,
          })),
        });
      } catch (e) {
        send({ type: "error", message: e instanceof Error ? e.message : "เกิดข้อผิดพลาด" });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
