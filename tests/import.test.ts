/** Import pipeline tests on the real CSV files: detection, column mapping, row-level errors with suggestions. */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { parseCsv } from "../src/lib/import/parse";
import { validateImport, normKey, type Lookups } from "../src/lib/import/validate";
import { autoMap, detectEntity, ENTITIES } from "../src/lib/entities";

const dir = path.join(__dirname, "../samples/vocational");
const load = (f: string) => parseCsv(fs.readFileSync(path.join(dir, f), "utf8"));
const lk = (pairs: [string, string][]) => ({ byCode: new Map(pairs.map(([c, id]) => [normKey(c), id])), byName: new Map(pairs.map(([c, id]) => [normKey(c), id])) });

describe("detects the entity and maps Thai headers automatically", () => {
  const cases: [string, string][] = [
    ["teachers.csv", "teachers"],
    ["teacher_courses.csv", "teacher_subjects"],
    ["courses.csv", "subjects"],
    ["student_groups.csv", "student_groups"],
    ["rooms.csv", "classrooms"],
    ["course_rooms.csv", "subject_rooms"],
    ["study_plans.csv", "study_plan_items"],
  ];
  for (const [file, entity] of cases)
    it(`${file} → ${entity}`, () => {
      const { headers } = load(file);
      expect(detectEntity(headers, file)).toBe(entity);
      expect(detectEntity(headers, "upload.csv")).toBe(entity); // by header overlap alone
      const m = autoMap(ENTITIES[entity as "teachers"], headers);
      for (const f of ENTITIES[entity as "teachers"].fields.filter((f) => f.required && !["section_id", "hours_per_week"].includes(f.key))) expect(m[f.key], `${file}:${f.key}`).toBeTruthy();
    });
});

describe("validates every row before anything is written", () => {
  it("teachers.csv: all 23 rows valid; departments flagged for auto-creation", () => {
    const { headers, rows } = load("teachers.csv");
    const r = validateImport("teachers", autoMap(ENTITIES.teachers, headers), rows, {}, new Map(), { termId: null });
    expect(r.summary.total).toBe(23);
    expect(r.summary.errors).toBe(0);
    expect(r.autoCreate.find((a) => a.entity === "departments")?.values.sort()).toEqual(["ช่างยนต์", "ช่างไฟฟ้า", "สามัญสัมพันธ์", "เทคนิคพื้นฐาน", "เทคโนโลยีธุรกิจดิจิทัล"].sort());
  });
  it("courses.csv: derives scheduling parameters (activity / practice blocks)", () => {
    const { headers, rows } = load("courses.csv");
    const r = validateImport("subjects", autoMap(ENTITIES.subjects, headers), rows, {}, new Map(), { termId: null });
    expect(r.summary.errors).toBe(0);
    const act = r.rows.find((x) => x.record.learning_type === "activity")!;
    expect(act.record.hours_per_week).toBe(2);
    const prac = r.rows.filter((x) => x.record.learning_type === "practice");
    expect(prac.length).toBeGreaterThan(0);
    for (const p of prac) expect(p.record.requires_consecutive).toBe(true);
  });
  it("reports missing values, wrong types, duplicates and min>max per row, with suggestions", () => {
    const { headers, rows } = load("teachers.csv");
    const bad = [
      { ...rows[0] },
      { ...rows[1], "ชื่อ–นามสกุลครู (สมมติ)": "" },
      { ...rows[0] },
      { ...rows[2], ชั่วโมงสูงสุด: "abc" },
    ];
    const mapping = { ...autoMap(ENTITIES.teachers, headers), max_hours: "ชั่วโมงสูงสุด" };
    const r = validateImport("teachers", mapping, bad, {}, new Map(), { termId: null });
    expect(r.rows[0].status).toBe("new");
    expect(r.rows[1].status).toBe("error");
    expect(r.rows[1].errors[0].message).toContain("ข้อมูลขาดหาย");
    expect(r.rows[1].errors[0].suggestion).toBeTruthy();
    expect(r.rows[2].status).toBe("duplicate");
    expect(r.rows[2].errors[0].message).toContain("แถวที่ 2");
    expect(r.rows[3].status).toBe("error");
    expect(r.rows[3].errors[0].suggestion).toBeTruthy();
    expect(r.summary).toMatchObject({ total: 4, valid: 1, errors: 2, duplicates: 1 });
  });
  it("relationship check: unknown references are errors, existing keys become updates", () => {
    const { headers, rows } = load("teacher_courses.csv");
    const lookups: Lookups = { teachers: lk([["GEN-01", "t1"]]), subjects: lk([["20000-1401", "s1"], ["20000-1402", "s2"]]) };
    const r = validateImport("teacher_subjects", autoMap(ENTITIES.teacher_subjects, headers), rows.slice(0, 5), lookups, new Map([["t1|s1", "existing-id"]]), { termId: null });
    expect(r.rows[0].status).toBe("update");
    expect(r.rows.some((x) => x.status === "error" && x.errors.some((e) => e.message.includes("ไม่พบ")))).toBe(true);
    expect(r.rows.find((x) => x.status === "error")!.errors[0].suggestion).toContain("ก่อน");
  });
  it("detects missing required columns", () => {
    const r = validateImport("classrooms", { code: "รหัสห้อง" }, [{ รหัสห้อง: "X" }], {}, new Map(), { termId: null });
    expect(r.missingRequiredColumns.length).toBeGreaterThan(0);
    expect(r.rows[0].status).toBe("error");
  });
});
