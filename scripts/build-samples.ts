/**
 * Builds the downloadable sample datasets and import templates:
 *   public/samples/small   – one programme (ช่างยนต์ ปวช.1), a quick smoke test
 *   public/samples/medium  – the real vocational dataset (semester 2/2569)
 *   public/samples/large   – the real dataset ×4 campuses-worth of groups, teachers and rooms
 *   public/templates/*_template.csv – one per importable entity, Thai headers + one example row
 * All three datasets share the same 8-file format, so they import through the same wizard.
 */
import fs from "node:fs";
import path from "node:path";
import { ENTITIES } from "../src/lib/entities";
import { readDataset, writeCsv, makeStudents, FILES, type Dataset, type Csv } from "./vocational";

const src = path.resolve(process.argv[2] ?? "samples/vocational");
const out = path.resolve("public/samples");
const base = readDataset(src);

function write(name: string, d: Dataset) {
  const dir = path.join(out, name);
  const files: Record<(typeof FILES)[number], Csv> = {
    "teachers.csv": d.teachers,
    "teacher_courses.csv": d.teacherCourses,
    "courses.csv": d.courses,
    "student_groups.csv": d.groups,
    "rooms.csv": d.rooms,
    "course_rooms.csv": d.courseRooms,
    "study_plans.csv": d.plans,
  };
  for (const [f, rows] of Object.entries(files)) writeCsv(path.join(dir, f), rows, Object.keys(base[keyOf(f)][0]));
  writeCsv(path.join(dir, "students.csv"), d.students.length ? d.students : makeStudents(d.groups));
  console.log(`${name}: ${d.teachers.length} teachers, ${d.courses.length} courses, ${d.groups.length} groups, ${d.rooms.length} rooms, ${d.plans.length} plan rows`);
}
function keyOf(f: string): keyof Dataset {
  return ({ "teachers.csv": "teachers", "teacher_courses.csv": "teacherCourses", "courses.csv": "courses", "student_groups.csv": "groups", "rooms.csv": "rooms", "course_rooms.csv": "courseRooms", "study_plans.csv": "plans" } as const)[f as "teachers.csv"];
}

// ---- small: one plan, the groups on it, and only what they need ----
function subset(planCodes: string[]): Dataset {
  const plans = base.plans.filter((p) => planCodes.includes(p["แผ่นงานแผนการเรียน"]));
  const courseKeys = new Set(plans.map((p) => p["คีย์รายวิชา"]));
  const groups = base.groups.filter((g) => planCodes.includes(g["แผ่นงานแผนการเรียน"]));
  const teacherCourses = base.teacherCourses.filter((t) => courseKeys.has(t["คีย์รายวิชา"]));
  const teacherCodes = new Set(teacherCourses.map((t) => t["รหัสครู"]));
  const courseRooms = base.courseRooms.filter((r) => courseKeys.has(r["คีย์รายวิชา"]));
  const roomCodes = new Set([...courseRooms.map((r) => r["รหัสห้อง"]), ...groups.map((g) => g["รหัสพื้นที่กิจกรรม"])]);
  return {
    teachers: base.teachers.filter((t) => teacherCodes.has(t["รหัสครู"])),
    teacherCourses,
    courses: base.courses.filter((c) => courseKeys.has(c["คีย์รายวิชา"])),
    groups,
    rooms: base.rooms.filter((r) => roomCodes.has(r["รหัสห้อง"])),
    courseRooms,
    plans,
    students: [],
  };
}

// ---- large: k copies of groups, teachers and rooms (a bigger college on the same curriculum) ----
function scaled(k: number): Dataset {
  const sfx = (code: string, i: number) => (i === 0 ? code : `${code}-${i + 1}`);
  const d: Dataset = { teachers: [], teacherCourses: [], courses: base.courses, groups: [], rooms: [], courseRooms: [], plans: base.plans, students: [] };
  for (let i = 0; i < k; i++) {
    d.teachers.push(...base.teachers.map((t) => ({ ...t, รหัสครู: sfx(t["รหัสครู"], i), "ชื่อ–นามสกุลครู (สมมติ)": i ? `${t["ชื่อ–นามสกุลครู (สมมติ)"]} (${i + 1})` : t["ชื่อ–นามสกุลครู (สมมติ)"] })));
    d.teacherCourses.push(...base.teacherCourses.map((t) => ({ ...t, รหัสครู: sfx(t["รหัสครู"], i) })));
    d.rooms.push(...base.rooms.map((r) => ({ ...r, รหัสห้อง: sfx(r["รหัสห้อง"], i), ชื่อห้องหรือพื้นที่: i ? `${r["ชื่อห้องหรือพื้นที่"]} (${i + 1})` : r["ชื่อห้องหรือพื้นที่"] })));
    d.courseRooms.push(...base.courseRooms.map((r) => ({ ...r, รหัสห้อง: sfx(r["รหัสห้อง"], i) })));
    d.groups.push(...base.groups.map((g) => ({ ...g, รหัสกลุ่มเรียน: i ? `${g["รหัสกลุ่มเรียน"].slice(0, -2)}${String(Number(g["รหัสกลุ่มเรียน"].slice(-2)) + 10 * i).padStart(2, "0")}` : g["รหัสกลุ่มเรียน"], กลุ่มที่: String(Number(g["กลุ่มที่"]) + 10 * i), รหัสพื้นที่กิจกรรม: sfx(g["รหัสพื้นที่กิจกรรม"], i) })));
  }
  return d;
}

fs.rmSync(out, { recursive: true, force: true });
write("small", subset(["ชย.1"]));
write("medium", base);
write("large", scaled(4));

// ---- templates ----
const tdir = path.resolve("public/templates");
fs.rmSync(tdir, { recursive: true, force: true });
for (const def of Object.values(ENTITIES)) {
  if (!def.template) continue;
  const fields = def.fields;
  const headers = fields.map((f) => f.label);
  const sample = (def.sample ?? [{}]).map((r) => Object.fromEntries(fields.map((f) => [f.label, r[f.key] ?? ""])));
  writeCsv(path.join(tdir, def.template), sample, headers);
}
console.log("templates:", fs.readdirSync(tdir).join(", "));
