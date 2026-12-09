/** Loads the uploaded vocational CSV dataset into a ProblemInput (mirrors the importer's rules). */
import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";
import { deriveSubject, defaultTimeSlots, splitList } from "../../src/lib/domain/derive";
import { DEFAULT_SETTINGS, type ProblemInput, type Settings } from "../../src/lib/scheduler/types";
import { toMinutes } from "../../src/lib/scheduler/util";

const read = (dir: string, f: string) =>
  Papa.parse<Record<string, string>>(fs.readFileSync(path.join(dir, f), "utf8").replace(/^﻿/, ""), { header: true, skipEmptyLines: true }).data;

export function loadVocational(dir = path.join(__dirname, "../../samples/vocational"), overrides: Partial<Settings> = {}, scale = 1): ProblemInput {
  const teachersCsv = read(dir, "teachers.csv");
  const tc = read(dir, "teacher_courses.csv");
  const courses = read(dir, "courses.csv");
  const groupsCsv = read(dir, "student_groups.csv");
  const rooms = read(dir, "rooms.csv");
  const cr = read(dir, "course_rooms.csv");
  const plans = read(dir, "study_plans.csv");

  const buildingNames = [...new Set(rooms.map((r) => r["อาคารหรือพื้นที่"]))];
  const buildings = buildingNames.map((n, i) => ({ id: "b" + i, code: "B" + (i + 1), name: n, x: (i % 3) * 120, y: Math.floor(i / 3) * 120 }));
  const subjects = courses.map((c) => {
    const d = deriveSubject(+c["ทฤษฎี (ชม./สัปดาห์)"], +c["ปฏิบัติ (ชม./สัปดาห์)"], c["หมวดวิชา"], c["รายวิชา"]);
    return {
      id: c["คีย์รายวิชา"],
      code: c["คีย์รายวิชา"],
      name: c["รายวิชา"],
      departmentId: null,
      ...d,
      theoryHours: +c["ทฤษฎี (ชม./สัปดาห์)"] || 0,
      requiredRoomType: null,
      requiredEquipment: [],
      allowedRoomCodes: cr
        .filter((x) => x["คีย์รายวิชา"] === c["คีย์รายวิชา"])
        .flatMap((x) => (scale > 1 ? Array.from({ length: scale }, (_, k) => `${x["รหัสห้อง"]}-${k + 1}`) : [x["รหัสห้อง"]])),
    };
  });
  const out: ProblemInput = { slots: [], buildings, rooms: [], teachers: [], groups: [], subjects, sections: [], students: [], enrollments: [], fixed: [], settings: { ...DEFAULT_SETTINGS, ...overrides } };
  for (let k = 0; k < scale; k++) {
    const sfx = scale > 1 ? `-${k + 1}` : "";
    for (const r of rooms)
      out.rooms.push({ id: r["รหัสห้อง"] + sfx, code: r["รหัสห้อง"] + sfx, name: r["ชื่อห้องหรือพื้นที่"], buildingId: "b" + buildingNames.indexOf(r["อาคารหรือพื้นที่"]), roomType: r["ประเภทห้อง"], capacity: +r["ความจุ (คน)"], equipment: splitList(r["อุปกรณ์และลักษณะห้อง"]), allowedSubjectCodes: [], active: true });
    for (const t of teachersCsv) {
      const rows = tc.filter((x) => x["รหัสครู"] === t["รหัสครู"]);
      const planRestrictions: Record<string, string[]> = {};
      for (const r of rows) planRestrictions[r["คีย์รายวิชา"]] = splitList(r["แผนที่สอนได้"]);
      out.teachers.push({ id: t["รหัสครู"] + sfx, code: t["รหัสครู"] + sfx, name: t["ชื่อ–นามสกุลครู (สมมติ)"], departmentId: t["แผนกวิชา"], minHours: 0, maxHours: 30, targetHours: 0, active: true, subjectIds: rows.map((r) => r["คีย์รายวิชา"]), planRestrictions, unavailable: [] });
    }
    for (const g of groupsCsv) {
      const gid = g["รหัสกลุ่มเรียน"] + sfx;
      out.groups.push({ id: gid, code: gid, name: `${g["สาขาวิชา"]} ปวช.${g["ชั้นปี ปวช."]}/${g["กลุ่มที่"]}`, departmentId: g["สาขาวิชา"], level: "ปวช." + g["ชั้นปี ปวช."], size: +g["จำนวนผู้เรียน (คน)"], planCode: g["แผ่นงานแผนการเรียน"] });
      for (const p of plans.filter((x) => x["แผ่นงานแผนการเรียน"] === g["แผ่นงานแผนการเรียน"])) {
        const sub = subjects.find((s) => s.id === p["คีย์รายวิชา"])!;
        out.sections.push({ id: `${gid}:${sub.id}`, code: `${sub.code}-${gid}`, subjectId: sub.id, groupId: gid, teacherId: null, roomId: sub.learningType === "activity" ? g["รหัสพื้นที่กิจกรรม"] + sfx : null });
      }
    }
  }
  // teachers' subject ids must refer to subjects (shared); plan restrictions shared
  out.slots = defaultTimeSlots().map((s, i) => ({ id: "s" + i, day: s.day, period: s.period, start: toMinutes(s.start), end: toMinutes(s.end), kind: s.kind, label: s.label }));
  return out;
}
