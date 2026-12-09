import type { TTItem, TTSlot } from "./timetable";

export interface Analytics {
  teachers: { id: string; code: string; name: string; dept: string; hours: number; days: number }[];
  deptStats: { dept: string; avg: number; max: number; min: number; spread: number; count: number }[];
  rooms: { id: string; code: string; name: string; building: string; hours: number; utilization: number }[];
  roomsUsed: number;
  totalTeachHours: number;
  heat: { day: number; period: number; label: string; roomsInUse: number }[];
  groups: { id: string; code: string; name: string; days: number; gapHours: number; gapPerDay: number; transitions: number; avgWaitMin: number; maxDailyHours: number; continuity: number }[];
}

export function computeAnalytics(items: TTItem[], slots: TTSlot[], totalRooms: number): Analytics {
  const teach = slots.filter((s) => s.kind === "teach");
  const totalTeachHours = teach.reduce((a, s) => a + (s.end - s.start) / 60, 0);
  // teachers
  const tmap = new Map<string, Analytics["teachers"][number] & { daySet: Set<number> }>();
  for (const i of items) {
    if (!i.teacherId) continue;
    if (!tmap.has(i.teacherId)) tmap.set(i.teacherId, { id: i.teacherId, code: i.teacherCode ?? "", name: i.teacherName ?? "", dept: i.teacherDepartmentId ?? "-", hours: 0, days: 0, daySet: new Set() });
    const t = tmap.get(i.teacherId)!;
    t.hours += (i.end - i.start) / 60;
    t.daySet.add(i.day);
  }
  const teachers = [...tmap.values()].map(({ daySet, ...t }) => ({ ...t, days: daySet.size })).sort((a, b) => b.hours - a.hours);
  const byDept = new Map<string, number[]>();
  for (const t of teachers) (byDept.get(t.dept) ?? byDept.set(t.dept, []).get(t.dept)!).push(t.hours);
  const deptStats = [...byDept].map(([dept, hs]) => ({ dept, avg: round(hs.reduce((a, b) => a + b, 0) / hs.length), max: Math.max(...hs), min: Math.min(...hs), spread: Math.max(...hs) - Math.min(...hs), count: hs.length }));
  // rooms
  const rmap = new Map<string, Analytics["rooms"][number]>();
  for (const i of items) {
    if (!i.roomId) continue;
    if (!rmap.has(i.roomId)) rmap.set(i.roomId, { id: i.roomId, code: i.roomCode ?? "", name: i.roomName ?? "", building: i.buildingName ?? "", hours: 0, utilization: 0 });
    rmap.get(i.roomId)!.hours += (i.end - i.start) / 60;
  }
  const rooms = [...rmap.values()].map((r) => ({ ...r, utilization: totalTeachHours ? round((100 * r.hours) / totalTeachHours) : 0 })).sort((a, b) => b.utilization - a.utilization);
  const heat = teach.map((s) => ({ day: s.day, period: s.period, label: `${s.period}`, roomsInUse: new Set(items.filter((i) => i.day === s.day && i.start < s.end && s.start < i.end && i.roomId).map((i) => i.roomId)).size }));
  // groups
  const gmap = new Map<string, TTItem[]>();
  for (const i of items) if (i.groupId) (gmap.get(i.groupId) ?? gmap.set(i.groupId, []).get(i.groupId)!).push(i);
  const groups = [...gmap].map(([id, list]) => {
    const days = new Map<number, TTItem[]>();
    for (const i of list) (days.get(i.day) ?? days.set(i.day, []).get(i.day)!).push(i);
    let gapH = 0;
    let trans = 0;
    let waits = 0;
    let waitN = 0;
    let maxDaily = 0;
    let span = 0;
    let busy = 0;
    for (const [d, l] of days) {
      l.sort((a, b) => a.start - b.start);
      const dayTeach = teach.filter((s) => s.day === d);
      maxDaily = Math.max(maxDaily, l.reduce((a, i) => a + (i.end - i.start) / 60, 0));
      busy += l.reduce((a, i) => a + i.end - i.start, 0);
      span += dayTeach.filter((s) => s.start >= l[0].start && s.end <= l[l.length - 1].end).reduce((a, s) => a + s.end - s.start, 0);
      for (let k = 1; k < l.length; k++) {
        const g = dayTeach.filter((s) => s.start >= l[k - 1].end && s.end <= l[k].start).reduce((a, s) => a + (s.end - s.start) / 60, 0);
        gapH += g;
        waits += l[k].start - l[k - 1].end;
        waitN++;
        if (l[k].buildingName && l[k - 1].buildingName && l[k].buildingName !== l[k - 1].buildingName) trans++;
      }
    }
    return { id, code: list[0].groupCode ?? "", name: list[0].groupName ?? "", days: days.size, gapHours: round(gapH), gapPerDay: round(gapH / Math.max(1, days.size)), transitions: trans, avgWaitMin: waitN ? Math.round(waits / waitN) : 0, maxDailyHours: maxDaily, continuity: span ? round((100 * busy) / span) : 100 };
  });
  groups.sort((a, b) => a.code.localeCompare(b.code));
  return { teachers, deptStats, rooms, roomsUsed: rooms.length, totalTeachHours, heat, groups: groups.map((g) => ({ ...g, continuity: Math.min(100, g.continuity) })) };
  function round(x: number) {
    return Math.round(x * 10) / 10;
  }
  void totalRooms;
}
