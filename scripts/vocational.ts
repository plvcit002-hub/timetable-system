/** Reads the vocational CSV format (the format of the uploaded dataset). Used by the seed and sample builders. */
import fs from "node:fs";
import path from "node:path";
import Papa from "papaparse";

export type Csv = Record<string, string>[];
export const FILES = ["teachers.csv", "teacher_courses.csv", "courses.csv", "student_groups.csv", "rooms.csv", "course_rooms.csv", "study_plans.csv"] as const;

export function readCsv(file: string): Csv {
  return Papa.parse<Record<string, string>>(fs.readFileSync(file, "utf8").replace(/^﻿/, ""), { header: true, skipEmptyLines: true }).data;
}
export function readDataset(dir: string) {
  const r = (f: string) => readCsv(path.join(dir, f));
  return {
    teachers: r("teachers.csv"),
    teacherCourses: r("teacher_courses.csv"),
    courses: r("courses.csv"),
    groups: r("student_groups.csv"),
    rooms: r("rooms.csv"),
    courseRooms: r("course_rooms.csv"),
    plans: r("study_plans.csv"),
    students: fs.existsSync(path.join(dir, "students.csv")) ? r("students.csv") : [],
  };
}
export type Dataset = ReturnType<typeof readDataset>;

export function writeCsv(file: string, rows: Csv, headers?: string[]) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const cols = headers ?? Object.keys(rows[0] ?? {});
  fs.writeFileSync(file, "﻿" + Papa.unparse({ fields: cols, data: rows.map((r) => cols.map((c) => r[c] ?? "")) }) + "\n");
}

export const DEPT_CODES: Record<string, string> = { สามัญสัมพันธ์: "GEN", ช่างยนต์: "AUT", ช่างไฟฟ้า: "ELE", เทคนิคพื้นฐาน: "BAS", เทคโนโลยีธุรกิจดิจิทัล: "DBT" };
export const deptCode = (name: string) => DEPT_CODES[name] ?? name.replace(/\s+/g, "").slice(0, 8).toUpperCase();

const FIRST = ["กิตติพัฒน์", "ณัฐวุฒิ", "ธนากร", "ปิยะพงษ์", "วรเมธ", "ศุภชัย", "อนุชา", "ชนาธิป", "พีรพัฒน์", "ภูริช", "สิรวิชญ์", "จิรายุ", "ณัฐธิดา", "พิมพ์ชนก", "กมลวรรณ", "ธัญญารัตน์", "อรอุมา", "สุนิสา", "วรัญญา", "ปภาวดี"];
const LAST = ["ใจดี", "ศรีสุข", "บุญมา", "แก้วมณี", "ทองคำ", "สายสุวรรณ", "พรหมมา", "จันทร์แก้ว", "วงศ์ไทย", "มีสุข", "เพชรรัตน์", "อินทร์ทอง", "คำแสน", "ศักดิ์ดี"];
/** Deterministic fictional students for each group (the dataset has group sizes only). */
export function makeStudents(groups: Csv): Csv {
  const out: Csv = [];
  let n = 0;
  for (const g of groups) {
    const size = Number(g["จำนวนผู้เรียน (คน)"]) || 0;
    for (let i = 1; i <= size; i++, n++) {
      out.push({ รหัสนักเรียน: `${g["รหัสกลุ่มเรียน"]}${String(i).padStart(2, "0")}`, "ชื่อ-นามสกุล": `${FIRST[n % FIRST.length]} ${LAST[(n * 7 + i) % LAST.length]}`, รหัสกลุ่มเรียน: g["รหัสกลุ่มเรียน"], สาขาวิชา: g["สาขาวิชา"], ระดับชั้น: "ปวช." + g["ชั้นปี ปวช."] });
    }
  }
  return out;
}
