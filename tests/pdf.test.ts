/** PDF export: exactly one page per timetable, Thai font embedded, batch = one table per page. */
import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { renderPdf } from "../src/lib/pdf/render";
import { gridPage, matrixPage, type PdfMeta } from "../src/lib/pdf/model";
import { filterItems } from "../src/lib/data/timetable";
import { solveVocational } from "./helpers/solve";
import { toTT } from "./helpers/tt";

const { input, result } = solveVocational();
const { items, slots } = toTT(input, result.candidates[result.bestIndex]);
const meta: PdfMeta = { institution: "วิทยาลัยเทคนิคตัวอย่าง", termLabel: "ภาคเรียนที่ 2/2569", generatedAt: new Date("2026-12-09T10:00:00+07:00") };
const pageCount = (buf: Buffer) => (buf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) ?? []).length;
const hasPdftotext = (() => {
  try {
    execFileSync("pdftotext", ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
const text = (buf: Buffer) => {
  const f = path.join(os.tmpdir(), `tt-${process.pid}-${Math.random()}.pdf`);
  fs.writeFileSync(f, buf);
  return execFileSync("pdftotext", ["-layout", f, "-"]).toString();
};

describe("PDF", () => {
  it("one group timetable = exactly 1 page, A4 landscape, Thai font embedded", async () => {
    const g = input.groups[0];
    const buf = await renderPdf([gridPage("group", `${g.code} ${g.name}`, filterItems(items, "group", g.id), slots, meta)], { paper: "A4", generatedAt: meta.generatedAt, title: "t" });
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pageCount(buf)).toBe(1);
    expect(buf.toString("latin1")).toMatch(/Sarabun/);
    expect(buf.toString("latin1")).toMatch(/MediaBox \[0 0 841\.89 595\.28\]/); // A4 landscape
  });
  it.runIf(hasPdftotext)("the text is real Thai (extractable), with header and footer", async () => {
    const g = input.groups[0];
    const buf = await renderPdf([gridPage("group", `${g.code} ${g.name}`, filterItems(items, "group", g.id), slots, meta)], { paper: "A4", generatedAt: meta.generatedAt, title: "t" });
    const t = text(buf);
    expect(t).toContain("วิทยาลัยเทคนิคตัวอย่าง");
    expect(t).toContain("ตารางเรียนกลุ่ม");
    expect(t).toContain("ภาคเรียนที่ 2/2569");
    expect(t).toMatch(/หน้า\s*1/);
  });
  it("batch of all 11 groups = 11 pages (one table per page)", async () => {
    const pages = input.groups.map((g) => gridPage("group", g.code, filterItems(items, "group", g.id), slots, meta));
    const buf = await renderPdf(pages, { paper: "A4", generatedAt: meta.generatedAt, title: "batch" });
    expect(pageCount(buf)).toBe(11);
  });
  it("batch of all teachers = one page each", async () => {
    const ts = input.teachers.filter((t) => items.some((i) => i.teacherId === t.id));
    const buf = await renderPdf(ts.map((t) => gridPage("teacher", t.name, filterItems(items, "teacher", t.id), slots, meta)), { paper: "A4", generatedAt: meta.generatedAt, title: "teachers" });
    expect(pageCount(buf)).toBe(ts.length);
  });
  it("whole-school matrix fits on one page (auto switches to A3 when needed)", async () => {
    const buf = await renderPdf([matrixPage("ตารางรวม", "group", items, slots, meta)], { paper: "auto", generatedAt: meta.generatedAt, title: "all" });
    expect(pageCount(buf)).toBe(1);
  });
});
