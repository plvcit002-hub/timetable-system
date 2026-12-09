import "server-only";
import type { Timetable, TTItem } from "../data/timetable";
import { DAY_NAMES_TH } from "../scheduler/types";
import { fmtTime } from "../scheduler/util";
import { columnsFromSlots, daysFromSlots } from "../pdf/model";

const TYPE_TH: Record<string, string> = { theory: "ทฤษฎี", practice: "ปฏิบัติ", activity: "กิจกรรมเสริมหลักสูตร" };

export function itemRows(items: TTItem[]) {
  return items.map((i) => ({
    วัน: DAY_NAMES_TH[i.day],
    เริ่ม: fmtTime(i.start),
    สิ้นสุด: fmtTime(i.end),
    ชั่วโมง: (i.end - i.start) / 60,
    รหัสวิชา: i.subjectCode,
    ชื่อวิชา: i.subjectName,
    ประเภท: TYPE_TH[i.learningType] ?? i.learningType,
    กลุ่มเรียน: i.groupCode ?? "",
    ชื่อกลุ่ม: i.groupName ?? "",
    แผนก: i.departmentName ?? "",
    รหัสครู: i.teacherCode ?? "",
    ครูผู้สอน: i.teacherName ?? "",
    ห้อง: i.roomCode ?? "",
    ชื่อห้อง: i.roomName ?? "",
    อาคาร: i.buildingName ?? "",
  }));
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return "﻿";
  const headers = Object.keys(rows[0]);
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [headers.join(","), ...rows.map((r) => headers.map((h) => esc(r[h])).join(","))].join("\r\n");
}

export async function timetableWorkbook(tt: Timetable, sheets: { name: string; items: TTItem[] }[], workload?: { code: string; name: string; dept: string; before: number; after: number; min: number; max: number }[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "ระบบจัดตารางสอนอัตโนมัติ";
  const list = wb.addWorksheet("รายการคาบเรียน");
  const rows = itemRows(tt.items);
  if (rows.length) {
    list.columns = Object.keys(rows[0]).map((k) => ({ header: k, key: k, width: Math.max(10, k.length + 4) }));
    rows.forEach((r) => list.addRow(r));
    list.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    list.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF97316" } };
    list.autoFilter = { from: "A1", to: { row: 1, column: list.columnCount } };
    list.views = [{ state: "frozen", ySplit: 1 }];
  }
  const cols = columnsFromSlots(tt.slots, tt.items).filter((c) => c.kind === "teach");
  const days = daysFromSlots(tt.slots);
  for (const sh of sheets.slice(0, 200)) {
    const ws = wb.addWorksheet(sh.name.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
    ws.addRow(["วัน/เวลา", ...cols.map((c) => `${fmtTime(c.start)}-${fmtTime(c.end)}`)]);
    for (const d of days) {
      const row = [DAY_NAMES_TH[d], ...cols.map((c) => {
        const it = sh.items.find((i) => i.day === d && i.start < c.end && c.start < i.end);
        return it ? `${it.subjectCode} ${it.subjectName}\n${it.teacherName ?? ""}\n${it.roomCode ?? ""}` : "";
      })];
      const r = ws.addRow(row);
      r.height = 60;
      r.alignment = { wrapText: true, vertical: "middle", horizontal: "center" };
    }
    ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF97316" } };
    ws.columns.forEach((c, i) => (c.width = i === 0 ? 12 : 22));
  }
  if (workload?.length) {
    const ws = wb.addWorksheet("ภาระงานครู");
    ws.columns = [
      { header: "รหัสครู", key: "code", width: 10 },
      { header: "ชื่อครู", key: "name", width: 28 },
      { header: "แผนก", key: "dept", width: 22 },
      { header: "ก่อนปรับสมดุล (ชม.)", key: "before", width: 18 },
      { header: "หลังจัดตาราง (ชม.)", key: "after", width: 18 },
      { header: "ขั้นต่ำ", key: "min", width: 8 },
      { header: "สูงสุด", key: "max", width: 8 },
    ];
    workload.forEach((w) => ws.addRow(w));
    ws.getRow(1).font = { bold: true };
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
