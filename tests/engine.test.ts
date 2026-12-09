/** Functional + optimisation tests of the scheduler on the REAL vocational dataset (semester 2/2569). */
import { describe, it, expect } from "vitest";
import { generate, validateSchedule } from "../src/lib/scheduler";
import { solveVocational } from "./helpers/solve";
import { loadVocational } from "./helpers/vocational";
import { fillPlan } from "../src/lib/scheduler/model";

const { input, result } = solveVocational();
const best = result.candidates[result.bestIndex];
const sub = new Map(input.subjects.map((s) => [s.id, s]));
const sec = new Map(input.sections.map((s) => [s.id, s]));
const fill = fillPlan(input);

describe("real dataset: วิทยาลัยเทคนิค ภาคเรียน 2/2569", () => {
  it("passes the static pre-check", () => {
    expect(result.precheck.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("produces a feasible timetable with zero hard-constraint violations", () => {
    expect(result.ok).toBe(true);
    expect(best.feasible).toBe(true);
    expect(best.unplaced).toEqual([]);
    expect(best.validation.hardViolations).toBe(0);
  });
  it("an independent re-validation agrees (no conflicts of teacher/room/group/student)", () => {
    const v = validateSchedule(input, best.items);
    expect(v.hardViolations).toBe(0);
    for (const c of v.checks) expect(c.failed, c.label).toBe(0);
  });
  it("schedules every section's full weekly hours (342 section-hours)", () => {
    const hours = new Map<string, number>();
    for (const it of best.items) hours.set(it.sectionId, (hours.get(it.sectionId) ?? 0) + (it.end - it.start) / 60);
    let total = 0;
    for (const s of input.sections) {
      expect(hours.get(s.id), s.id).toBe(sub.get(s.subjectId)!.hoursPerWeek);
      total += sub.get(s.subjectId)!.hoursPerWeek;
    }
    expect(total).toBe(342);
  });
  it("places every กิจกรรมเสริมหลักสูตร on Wednesday 14:00–16:00, and nothing else there", () => {
    for (const it of best.items) {
      const isAct = sub.get(sec.get(it.sectionId)!.subjectId)!.learningType === "activity";
      const inWindow = it.day === 3 && it.start >= 14 * 60 && it.end <= 16 * 60;
      if (isAct) expect(inWindow).toBe(true);
      else expect(it.day === 3 && it.start < 16 * 60 && it.end > 14 * 60).toBe(false);
    }
    expect(best.items.filter((it) => sub.get(sec.get(it.sectionId)!.subjectId)!.learningType === "activity").length).toBe(11);
  });
  it("does not leave the activity day nearly empty: every group has other classes on Wednesday too (≥ 4 h that day)", () => {
    for (const g of input.groups) {
      const wed = best.items.filter((i) => sec.get(i.sectionId)!.groupId === g.id && i.day === 3);
      const hours = wed.reduce((a, i) => a + (i.end - i.start) / 60, 0);
      expect(hours, g.code).toBeGreaterThanOrEqual(4);
      expect(wed.some((i) => sub.get(sec.get(i.sectionId)!.subjectId)!.learningType !== "activity"), g.code).toBe(true);
    }
  });
  it("never leaves period 5 before the activity empty: every group has a class on Wednesday 13:00–14:00", () => {
    for (const g of input.groups) {
      const covered = best.items.some((i) => sec.get(i.sectionId)!.groupId === g.id && i.day === 3 && i.start <= 780 && i.end >= 840);
      expect(covered, g.code).toBe(true);
    }
  });
  it("keeps practical subjects in consecutive blocks of at least the minimum length, taught by one teacher", () => {
    const bySection = new Map<string, typeof best.items>();
    for (const it of best.items) bySection.set(it.sectionId, [...(bySection.get(it.sectionId) ?? []), it]);
    for (const [sid, its] of bySection) {
      const s = sub.get(sec.get(sid)!.subjectId)!;
      expect(new Set(its.map((i) => i.teacherId)).size, sid).toBe(1);
      if (s.learningType !== "practice") continue;
      // the one theory hour split off to fill Wed 13:00–14:00 is the only allowed short piece
      const short = its.filter((i) => (i.end - i.start) / 60 < s.minConsecutiveHours);
      expect(short.length, `${sid} short pieces`).toBeLessThanOrEqual(fill.blocks.has(sid) ? 1 : 0);
      for (const it of short) expect(it.end - it.start, `${sid} short piece`).toBe(fill.fillLen);
    }
  });
  it("only assigns qualified teachers, respecting the study plans each may teach", () => {
    const grp = new Map(input.groups.map((g) => [g.id, g]));
    const tea = new Map(input.teachers.map((t) => [t.id, t]));
    for (const it of best.items) {
      const s = sec.get(it.sectionId)!;
      const t = tea.get(it.teacherId!)!;
      expect(t.subjectIds).toContain(s.subjectId);
      const plans = t.planRestrictions?.[s.subjectId] ?? [];
      if (plans.length) expect(plans).toContain(grp.get(s.groupId!)!.planCode);
    }
  });
  it("returns scores in 0–100 and balances workload better than a naive fill-first assignment", () => {
    for (const v of Object.values(best.scores)) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(100);
    }
    const sd = (xs: number[]) => {
      const m = xs.reduce((a, b) => a + b, 0) / xs.length;
      return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
    };
    const byDept = (loads: typeof best.workloadAfter) => {
      const m = new Map<string, number[]>();
      for (const l of loads) m.set(l.departmentId ?? "", [...(m.get(l.departmentId ?? "") ?? []), l.hours]);
      return [...m.values()].reduce((a, xs) => a + sd(xs), 0);
    };
    expect(byDept(best.workloadAfter)).toBeLessThan(byDept(best.workloadBefore));
    expect(Math.max(...best.workloadAfter.map((l) => l.hours))).toBeLessThanOrEqual(30);
  });
});

describe("determinism and candidate comparison", () => {
  it("same seed + same data => identical timetable", () => {
    const again = generate(loadVocational(undefined, { candidates: 1 }));
    expect(JSON.stringify(again.candidates[0].items)).toBe(JSON.stringify(best.items));
  });
  it("different seeds give different (still feasible) candidates, and the best is chosen among feasible ones", () => {
    const r = generate(loadVocational(undefined, { candidates: 3, seed: 777 }));
    expect(r.candidates).toHaveLength(3);
    for (const c of r.candidates) expect(c.feasible).toBe(true);
    expect(new Set(r.candidates.map((c) => JSON.stringify(c.items))).size).toBeGreaterThan(1);
    const top = Math.max(...r.candidates.map((c) => c.scores.overall));
    expect(r.candidates[r.bestIndex].scores.overall).toBe(top);
  });
  it("soft weights change the optimisation focus", () => {
    const w = { workload: 0, gap: 100, building: 0, resource: 0, distribution: 0 };
    const r = generate(loadVocational(undefined, { candidates: 1, weights: w }));
    expect(r.candidates[0].feasible).toBe(true);
    expect(r.candidates[0].metrics.totalGapHours).toBeLessThanOrEqual(best.metrics.totalGapHours);
  });
});

describe("scale", () => {
  it("a 4× larger college (44 groups, 92 teachers, 100 rooms) still yields a feasible timetable to publish", () => {
    const r = generate(loadVocational(undefined, { candidates: 3 }, 4));
    const pick = r.candidates[r.bestIndex];
    expect(pick.feasible).toBe(true);
    expect(pick.validation.hardViolations).toBe(0);
  });
});

describe("infeasibility is reported, never hidden", () => {
  it("explains when a subject has no qualified teacher", () => {
    const p = loadVocational(undefined, { candidates: 1 });
    const victim = p.sections[0].subjectId;
    for (const t of p.teachers) t.subjectIds = t.subjectIds.filter((s) => s !== victim);
    const r = generate(p);
    expect(r.ok).toBe(false);
    expect(r.precheck.some((i) => i.severity === "error")).toBe(true);
    expect(r.reason.length).toBeGreaterThan(0);
  });
  it("reports when weekly demand exceeds the available activity window", () => {
    const p = loadVocational(undefined, { candidates: 1, activity: { day: 3, start: 14 * 60, end: 15 * 60, reserveForAll: true } });
    const r = generate(p);
    expect(r.ok).toBe(false);
  });
});
