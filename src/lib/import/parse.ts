import Papa from "papaparse";

export interface ParsedFile {
  headers: string[];
  rows: Record<string, string>[];
  sheet?: string;
}

const MAX_ROWS = 20000;

function clean(rows: Record<string, unknown>[], headers: string[]): ParsedFile {
  const hs = headers.map((h) => String(h ?? "").replace(/^﻿/, "").trim()).filter(Boolean);
  const out = rows
    .map((r) => {
      const o: Record<string, string> = {};
      for (const h of hs) {
        const v = r[h] ?? r["﻿" + h];
        o[h] = v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim();
      }
      return o;
    })
    .filter((r) => Object.values(r).some((v) => v !== ""));
  if (out.length > MAX_ROWS) throw new Error(`ไฟล์มีข้อมูลเกิน ${MAX_ROWS.toLocaleString()} แถว กรุณาแบ่งไฟล์`);
  return { headers: hs, rows: out };
}

export function parseCsv(text: string): ParsedFile {
  const res = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ""), { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() });
  if (res.errors.length && !res.data.length) throw new Error("อ่านไฟล์ CSV ไม่ได้: " + res.errors[0].message);
  return clean(res.data, res.meta.fields ?? []);
}

export function parseJson(text: string): ParsedFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("ไฟล์ JSON ไม่ถูกต้อง");
  }
  const arr = Array.isArray(data) ? data : data && typeof data === "object" ? (Object.values(data as object).find(Array.isArray) as unknown[]) : null;
  if (!arr) throw new Error("ไฟล์ JSON ต้องเป็นอาร์เรย์ของออบเจ็กต์ เช่น [{\"code\": \"T01\", ...}]");
  const headers = [...new Set(arr.flatMap((r) => (r && typeof r === "object" ? Object.keys(r as object) : [])))];
  const rows = arr.map((r) => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r as object)) o[k] = Array.isArray(v) ? v.join("|") : typeof v === "object" && v ? JSON.stringify(v) : v;
    return o;
  });
  return clean(rows, headers);
}

export async function parseXlsx(buf: ArrayBuffer): Promise<ParsedFile> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.worksheets[0];
  if (!ws) throw new Error("ไม่พบชีตในไฟล์ Excel");
  const headers: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (c, col) => (headers[col - 1] = cellText(c.value)));
  const rows: Record<string, unknown>[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const o: Record<string, unknown> = {};
    headers.forEach((h, i) => (o[h] = cellText(row.getCell(i + 1).value)));
    rows.push(o);
  });
  return { ...clean(rows, headers), sheet: ws.name };
}

function cellText(v: unknown): string {
  if (v == null) return "";
  if (v instanceof Date) {
    // Excel time-only values come back as 1899-12-30 dates
    if (v.getUTCFullYear() <= 1900) return `${String(v.getUTCHours()).padStart(2, "0")}:${String(v.getUTCMinutes()).padStart(2, "0")}`;
    return v.toISOString().slice(0, 10);
  }
  if (typeof v === "object") {
    const o = v as { text?: string; result?: unknown; richText?: { text: string }[] };
    if (o.richText) return o.richText.map((x) => x.text).join("");
    if (o.text != null) return String(o.text);
    if (o.result != null) return String(o.result);
  }
  return String(v);
}

export async function parseFile(name: string, buf: ArrayBuffer): Promise<ParsedFile> {
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "xlsx") return parseXlsx(buf);
  const text = new TextDecoder("utf-8").decode(buf);
  if (ext === "json") return parseJson(text);
  if (ext === "csv" || ext === "txt") return parseCsv(text);
  throw new Error("รองรับเฉพาะไฟล์ .csv, .xlsx และ .json");
}
