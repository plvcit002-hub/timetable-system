/** Constraint tests: inject each kind of hard violation into a valid timetable and require the validator to catch it. */
import { describe, it, expect } from "vitest";
import { validateSchedule } from "../src/lib/scheduler";
import type { ScheduledItem } from "../src/lib/scheduler/types";
import { solveVocational, clone } from "./helpers/solve";

const { input, result } = solveVocational();
const base = result.candidates[result.bestIndex].items;
const sec = new Map(input.sections.map((s) => [s.id, s]));
const sub = new Map(input.subjects.map((s) => [s.id, s]));
const failed = (code: string, inp = input, items: ScheduledItem[]) => validateSchedule(inp, items).checks.find((c) => c.code === code)?.failed ?? 0;
const ovl = (a: ScheduledItem, b: ScheduledItem) => a.day === b.day && a.start < b.end && b.start < a.end;
const groupOf = (it: ScheduledItem) => sec.get(it.sectionId)!.groupId;
const typeOf = (it: ScheduledItem) => sub.get(sec.get(it.sectionId)!.subjectId)!.learningType;
const moveTo = (it: ScheduledItem, day: number, start: number) => ({ ...it, day, start, end: start + (it.end - it.start) });

describe("validator detects every hard-constraint violation", () => {
  it("baseline is clean", () => expect(validateSchedule(input, base).hardViolations).toBe(0));

  it("teacher double-booked", () => {
    const items = clone(base);
    const a = items[0];
    const j = items.findIndex((b) => b.teacherId !== a.teacherId && groupOf(b) !== groupOf(a) && b.roomId !== a.roomId && typeOf(b) !== "activity");
    items[j] = { ...moveTo(items[j], a.day, a.start), teacherId: a.teacherId };
    expect(failed("TEACHER_CONFLICT", input, items)).toBeGreaterThan(0);
  });
  it("room double-booked", () => {
    const items = clone(base);
    const a = items.find((x) => typeOf(x) === "theory")!;
    const j = items.findIndex((b) => b.teacherId !== a.teacherId && groupOf(b) !== groupOf(a) && b.roomId !== a.roomId && typeOf(b) === "theory");
    items[j] = { ...moveTo(items[j], a.day, a.start), roomId: a.roomId };
    expect(failed("ROOM_CONFLICT", input, items)).toBeGreaterThan(0);
  });
  it("group in two classes at once", () => {
    const items = clone(base);
    const a = items.find((x) => typeOf(x) !== "activity")!;
    const j = items.findIndex((b) => b !== a && groupOf(b) === groupOf(a) && b.sectionId !== a.sectionId && typeOf(b) !== "activity");
    items[j] = moveTo(items[j], a.day, a.start);
    expect(failed("GROUP_CONFLICT", input, items)).toBeGreaterThan(0);
  });
  it("individually enrolled student clashes with own group", () => {
    const inp = clone(input);
    const a = base.find((x) => typeOf(x) !== "activity")!;
    const b = base.find((x) => groupOf(x) !== groupOf(a) && ovl(a, x))!;
    expect(b).toBeTruthy();
    inp.students = [{ id: "stu1", code: "S1", groupId: groupOf(a) }];
    inp.enrollments = [{ studentId: "stu1", sectionId: b.sectionId }];
    expect(failed("STUDENT_CONFLICT", inp, base)).toBeGreaterThan(0);
  });
  it("missing hours", () => {
    expect(failed("HOURS", input, base.slice(1))).toBeGreaterThan(0);
  });
  it("room too small", () => {
    const inp = clone(input);
    inp.groups[0].size = 500;
    expect(failed("ROOM_CAPACITY", inp, base)).toBeGreaterThan(0);
  });
  it("room not allowed for the subject", () => {
    const items = clone(base);
    const j = items.findIndex((x) => (sub.get(sec.get(x.sectionId)!.subjectId)!.allowedRoomCodes ?? []).length > 0 && typeOf(x) === "practice");
    const allowed = sub.get(sec.get(items[j].sectionId)!.subjectId)!.allowedRoomCodes!;
    items[j].roomId = input.rooms.find((r) => !allowed.includes(r.code))!.id;
    expect(failed("ROOM_SUITABILITY", input, items)).toBeGreaterThan(0);
  });
  it("unqualified teacher", () => {
    const items = clone(base);
    const s = sec.get(items[0].sectionId)!;
    items[0].teacherId = input.teachers.find((t) => !t.subjectIds.includes(s.subjectId))!.id;
    expect(failed("TEACHER_QUALIFIED", input, items)).toBeGreaterThan(0);
  });
  it("teacher scheduled during an approved unavailable time", () => {
    const inp = clone(input);
    const it = base[0];
    inp.teachers.find((t) => t.id === it.teacherId)!.unavailable = [{ day: it.day, start: it.start, end: it.end }];
    expect(failed("TEACHER_UNAVAILABLE", inp, base)).toBeGreaterThan(0);
  });
  it("class in a blocked period (lunch break)", () => {
    const items = clone(base);
    const j = items.findIndex((x) => typeOf(x) === "theory" && x.end - x.start === 60);
    items[j] = moveTo(items[j], 1, 12 * 60);
    expect(failed("BLOCKED_TIME", input, items)).toBeGreaterThan(0);
  });
  it("กิจกรรมเสริมหลักสูตร moved off Wednesday 14:00–16:00", () => {
    const items = clone(base);
    const j = items.findIndex((x) => typeOf(x) === "activity");
    items[j] = moveTo(items[j], 2, 14 * 60);
    expect(failed("ACTIVITY_WINDOW", input, items)).toBeGreaterThan(0);
  });
  it("another subject placed inside the reserved activity window", () => {
    const items = clone(base);
    const j = items.findIndex((x) => typeOf(x) === "theory");
    items[j] = moveTo(items[j], 3, 14 * 60);
    expect(failed("ACTIVITY_WINDOW", input, items)).toBeGreaterThan(0);
  });
  it("Wednesday 13:00–14:00 (before the activity) left empty for a group", () => {
    const items = clone(base);
    const j = items.findIndex((x) => x.day === 3 && x.start <= 780 && x.end >= 840 && typeOf(x) !== "activity");
    const g = groupOf(items[j]);
    const free = [1, 2, 4, 5].flatMap((d) => [8, 9, 10, 11, 13, 14, 15, 16].map((h) => [d, h * 60])).find(([d, s]) => {
      const c = moveTo(items[j], d, s);
      return c.end <= 17 * 60 && !items.some((o, k) => k !== j && ovl(o, c) && (groupOf(o) === g || o.teacherId === c.teacherId || o.roomId === c.roomId));
    })!;
    items[j] = moveTo(items[j], free[0], free[1]);
    expect(failed("MUST_FILL", input, items)).toBeGreaterThan(0);
  });
  it("practical block split below its minimum consecutive length", () => {
    const items = clone(base);
    const j = items.findIndex((x) => typeOf(x) === "practice" && x.end - x.start >= 180);
    const it = items[j];
    items.splice(j, 1, { ...it, end: it.start + 60 }, { ...it, meetingNo: 99, start: it.start + 60 + 60 * 24 * 0, day: it.day === 1 ? 2 : 1, end: it.start + 60 + (it.end - it.start - 60) });
    expect(failed("CONSECUTIVE", input, items)).toBeGreaterThan(0);
  });
  it("same section taught by two different teachers", () => {
    const items = clone(base);
    const sid = items.find((x, i) => items.findIndex((y) => y.sectionId === x.sectionId) !== i)!.sectionId;
    const j = items.findIndex((x) => x.sectionId === sid);
    const s = sec.get(sid)!;
    items[j].teacherId = input.teachers.find((t) => t.id !== items[j].teacherId && t.subjectIds.includes(s.subjectId))?.id ?? "other";
    expect(failed("SAME_TEACHER", input, items)).toBeGreaterThan(0);
  });
  it("teacher over the maximum weekly hours", () => {
    const inp = clone(input);
    inp.teachers.find((t) => t.id === base[0].teacherId)!.maxHours = 1;
    expect(failed("TEACHER_MAX_HOURS", inp, base)).toBeGreaterThan(0);
  });
  it("back-to-back classes in buildings too far apart to walk between", () => {
    const inp = clone(input);
    // put one building 5 km away: any consecutive pair crossing it becomes impossible
    const a = base.find((x) => base.some((y) => y !== x && y.day === x.day && y.start === x.end && (y.teacherId === x.teacherId || groupOf(y) === groupOf(x)) && inp.rooms.find((r) => r.id === y.roomId)!.buildingId !== inp.rooms.find((r) => r.id === x.roomId)!.buildingId))!;
    inp.buildings.find((b) => b.id === inp.rooms.find((r) => r.id === a.roomId)!.buildingId)!.x = 5000;
    expect(failed("TRAVEL_TIME", inp, base)).toBeGreaterThan(0);
  });
});
