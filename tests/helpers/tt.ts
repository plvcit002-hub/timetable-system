import type { ProblemInput, CandidateResult } from "../../src/lib/scheduler/types";
import type { TTItem, TTSlot } from "../../src/lib/data/timetable";

export function toTT(p: ProblemInput, c: CandidateResult): { items: TTItem[]; slots: TTSlot[] } {
  const sec = new Map(p.sections.map((s) => [s.id, s]));
  const sub = new Map(p.subjects.map((s) => [s.id, s]));
  const grp = new Map(p.groups.map((g) => [g.id, g]));
  const tea = new Map(p.teachers.map((t) => [t.id, t]));
  const room = new Map(p.rooms.map((r) => [r.id, r]));
  const bld = new Map(p.buildings.map((b) => [b.id, b]));
  const items: TTItem[] = c.items.map((it, i) => {
    const s = sec.get(it.sectionId)!;
    const su = sub.get(s.subjectId)!;
    const g = s.groupId ? grp.get(s.groupId) : undefined;
    const t = it.teacherId ? tea.get(it.teacherId) : undefined;
    const r = it.roomId ? room.get(it.roomId) : undefined;
    return {
      id: String(i), sectionId: s.id, meetingNo: it.meetingNo, day: it.day, start: it.start, end: it.end,
      subjectId: su.id, subjectCode: su.code, subjectName: su.name, learningType: su.learningType, category: null, hoursPerWeek: su.hoursPerWeek,
      groupId: g?.id ?? null, groupCode: g?.code ?? null, groupName: g?.name ?? null, level: g?.level ?? null, departmentId: g?.departmentId ?? null, departmentName: g?.departmentId ?? null,
      teacherId: t?.id ?? null, teacherCode: t?.code ?? null, teacherName: t?.name ?? null, teacherDepartmentId: t?.departmentId ?? null,
      roomId: r?.id ?? null, roomCode: r?.code ?? null, roomName: r?.name ?? null, buildingId: r?.buildingId ?? null, buildingName: r?.buildingId ? bld.get(r.buildingId)?.name ?? null : null,
    };
  });
  const slots: TTSlot[] = p.slots.map((s) => ({ id: s.id, day: s.day, period: s.period, start: s.start, end: s.end, kind: s.kind, label: s.label ?? null }));
  return { items, slots };
}
