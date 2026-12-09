import { apiError, apiRequire } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { buildProblem, loadPublishedItems, loadRaw, type Scope } from "@/lib/data/problem";
import { loadConstraints, settingsFromConstraints } from "@/lib/data/settings";
import { buildModel } from "@/lib/scheduler/model";

export const runtime = "nodejs";

/** Live counts + data pre-check for the filter page. */
export async function POST(req: Request) {
  try {
    await apiRequire("admin");
    const scope = (await req.json()) as Scope;
    if (!scope.termId) return Response.json({ error: "กรุณาเลือกภาคเรียน" }, { status: 400 });
    const sb = await createClient();
    const [raw, constraints, published] = await Promise.all([loadRaw(sb, scope.termId), loadConstraints(sb), loadPublishedItems(sb, scope.termId)]);
    const settings = settingsFromConstraints(constraints);
    const { input, inScope, outOfScope, baselineUsed, warnings } = buildProblem(raw, scope, settings, published.items);
    const model = buildModel(input);
    const real = model.sections.filter((s) => !s.isFixed);
    const groupIds = new Set(inScope.map((s) => s.group_id).filter(Boolean));
    const subjectIds = new Set(inScope.map((s) => s.subject_id));
    const teacherIds = new Set<string>();
    real.forEach((s) => s.candidateTeachers.forEach((t) => teacherIds.add(model.teachers[t].id)));
    const roomIds = new Set<string>();
    real.forEach((s) => s.candidateRooms.forEach((r) => roomIds.add(model.rooms[r].id)));
    const students = raw.students.filter((s) => groupIds.has(s.group_id)).length;
    return Response.json({
      counts: {
        sections: inScope.length,
        meetings: real.reduce((a, s) => a + s.meetings.length, 0),
        hours: real.reduce((a, s) => a + s.hours, 0),
        groups: groupIds.size,
        subjects: subjectIds.size,
        teachers: teacherIds.size,
        rooms: roomIds.size,
        students,
        studentsByGroupSize: raw.groups.filter((g) => groupIds.has(g.id)).reduce((a, g) => a + (g.size ?? 0), 0),
        slots: input.slots.filter((s) => s.kind === "teach").length,
        outOfScope: outOfScope.length,
        fixedItems: baselineUsed.length,
      },
      publishedScheduleId: published.scheduleId,
      issues: model.issues,
      warnings,
      settings,
    });
  } catch (e) {
    return apiError(e);
  }
}
