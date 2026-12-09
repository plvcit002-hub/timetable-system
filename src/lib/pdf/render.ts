import PDFDocument from "pdfkit";
import path from "node:path";
import fs from "node:fs";
import type { PdfPage, GridCell } from "./model";
import { DAY_NAMES_TH } from "../scheduler/types";

export type Paper = "A4" | "A3" | "auto";
type Doc = PDFKit.PDFDocument;

const SIZES = { A4: [841.89, 595.28], A3: [1190.55, 841.89] } as const;
const COLORS = {
  theory: { bg: "#DBEAFE", border: "#60A5FA", text: "#1E3A8A" },
  practice: { bg: "#FFEDD5", border: "#FB923C", text: "#7C2D12" },
  activity: { bg: "#DCFCE7", border: "#4ADE80", text: "#14532D" },
};
const ORANGE = "#EA580C";
const SLATE = "#1E293B";
const GRID = "#CBD5E1";

function fontPath(name: "Sarabun-Regular.ttf" | "Sarabun-Bold.ttf") {
  // statically scoped so Vercel's file tracing ships only assets/fonts (see next.config.ts outputFileTracingIncludes)
  const p = path.join(process.cwd(), "assets", "fonts", name);
  if (!fs.existsSync(p)) throw new Error("ไม่พบฟอนต์ภาษาไทย " + p);
  return p;
}

const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("th", { granularity: "word" }) : null;
const graphemes = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("th", { granularity: "grapheme" }) : null;

/** Thai-aware wrapping: break between words (ICU dictionary), fall back to grapheme clusters for long words. */
export function wrap(doc: Doc, text: string, width: number, maxLines: number): { lines: string[]; truncated: boolean } {
  const words = segmenter ? [...segmenter.segment(text)].map((s) => s.segment) : text.split(/(\s+)/);
  const lines: string[] = [];
  let cur = "";
  const pushPieces = (w: string) => {
    // word longer than the line: split by grapheme
    const gs = graphemes ? [...graphemes.segment(w)].map((g) => g.segment) : [...w];
    for (const g of gs) {
      if (doc.widthOfString(cur + g) > width && cur) {
        lines.push(cur);
        cur = g;
      } else cur += g;
    }
  };
  for (const w of words) {
    if (doc.widthOfString(cur + w) <= width) cur += w;
    else if (doc.widthOfString(w.trim()) > width) pushPieces(w);
    else {
      if (cur.trim()) lines.push(cur.trimEnd());
      cur = w.trimStart();
    }
  }
  if (cur.trim()) lines.push(cur.trimEnd());
  if (lines.length <= maxLines) return { lines, truncated: false };
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length && doc.widthOfString(last + "…") > width) last = last.slice(0, -1);
  kept[maxLines - 1] = last + "…";
  return { lines: kept, truncated: true };
}

interface Ctx {
  doc: Doc;
  W: number;
  H: number;
  s: number;
  draw: boolean;
  overflow: number;
}

const M = 22;

function header(c: Ctx, p: PdfPage): number {
  const { doc, W, s } = c;
  let y = M;
  const tSize = Math.max(11, 15 * s);
  const subSize = Math.max(8, 9.5 * s);
  if (c.draw) {
    doc.rect(0, 0, W, 5).fill(ORANGE);
    doc.font("th-bold").fontSize(subSize + 1).fillColor(SLATE).text(p.subtitle[0] ?? "", M, y, { width: W - 2 * M, align: "center", lineBreak: false });
  }
  y += (subSize + 1) * 1.45;
  if (c.draw) doc.font("th-bold").fontSize(tSize).fillColor(ORANGE).text(p.title, M, y, { width: W - 2 * M, align: "center", lineBreak: false });
  y += tSize * 1.4;
  for (const line of p.subtitle.slice(1)) {
    if (c.draw) doc.font("th").fontSize(subSize).fillColor("#475569").text(line, M, y, { width: W - 2 * M, align: "center", lineBreak: false });
    y += subSize * 1.45;
  }
  return y + 4;
}

function footer(c: Ctx, generatedAt: string, pageNo: number, pages: number, signatures: boolean) {
  const { doc, W, H } = c;
  const y = H - M + 4;
  if (!c.draw) return;
  if (signatures) {
    doc.font("th").fontSize(8).fillColor("#334155");
    const sy = H - M - 14;
    doc.text("ลงชื่อ ..................................... ผู้จัดตารางสอน", M, sy, { width: (W - 2 * M) / 2, align: "left", lineBreak: false });
    doc.text("ลงชื่อ ..................................... รองผู้อำนวยการฝ่ายวิชาการ", W / 2, sy, { width: (W - 2 * M) / 2, align: "right", lineBreak: false });
  }
  doc.moveTo(M, y - 4).lineTo(W - M, y - 4).lineWidth(0.5).strokeColor(GRID).stroke();
  doc.font("th").fontSize(7.5).fillColor("#64748B");
  doc.text(`พิมพ์เมื่อ ${generatedAt}`, M, y, { width: 300, lineBreak: false });
  doc.text("ระบบจัดตารางสอนอัตโนมัติ", W / 2 - 100, y, { width: 200, align: "center", lineBreak: false });
  doc.text(`หน้า ${pageNo}/${pages}`, W - M - 100, y, { width: 100, align: "right", lineBreak: false });
}

function legend(c: Ctx, p: PdfPage, y: number, maxH: number): number {
  if (!p.legend.length) return 0;
  const { doc, W, s } = c;
  const f = Math.max(5.5, 7.8 * s);
  const lh = f * 1.28;
  const totalW = W - 2 * M;
  // choose 1-3 side-by-side blocks for long, narrow legends (matrix pages)
  const blocksOptions = p.layout === "matrix" ? [1, 2, 3] : [1];
  let best: { blocks: number; h: number } | null = null;
  for (const blocks of blocksOptions) {
    const bw = (totalW - (blocks - 1) * 8) / blocks;
    const widths = p.legendWidths.map((w) => (w / p.legendWidths.reduce((a, b) => a + b, 0)) * bw);
    doc.font("th").fontSize(f);
    const per = Math.ceil(p.legend.length / blocks);
    let h = 0;
    for (let b = 0; b < blocks; b++) {
      let bh = lh + 3;
      for (const row of p.legend.slice(b * per, (b + 1) * per)) bh += Math.max(...row.map((cell, i) => wrap(doc, cell, widths[i] - 4, 2).lines.length || 1)) * lh + 2;
      h = Math.max(h, bh);
    }
    if (!best || h < best.h) best = { blocks, h };
  }
  const { blocks, h } = best!;
  if (h > maxH) c.overflow += h - maxH;
  if (!c.draw) return h;
  const bw = (totalW - (blocks - 1) * 8) / blocks;
  const widths = p.legendWidths.map((w) => (w / p.legendWidths.reduce((a, b) => a + b, 0)) * bw);
  const per = Math.ceil(p.legend.length / blocks);
  for (let b = 0; b < blocks; b++) {
    const x0 = M + b * (bw + 8);
    let yy = y;
    doc.rect(x0, yy, bw, lh + 3).fill("#FFF7ED");
    let x = x0;
    doc.font("th-bold").fontSize(f).fillColor(ORANGE);
    p.legendHeader.forEach((t, i) => {
      doc.text(t, x + 2, yy + 1.5, { width: widths[i] - 4, lineBreak: false });
      x += widths[i];
    });
    yy += lh + 3;
    doc.font("th").fontSize(f).fillColor(SLATE);
    for (const row of p.legend.slice(b * per, (b + 1) * per)) {
      const wrapped = row.map((cell, i) => wrap(doc, cell, widths[i] - 4, 2).lines);
      const rh = Math.max(...wrapped.map((l) => l.length || 1)) * lh + 2;
      if (yy + rh > y + maxH + 0.5) break;
      x = x0;
      wrapped.forEach((ls, i) => {
        ls.forEach((ln, k) => doc.text(ln, x + 2, yy + 1 + k * lh, { width: widths[i] - 4, lineBreak: false }));
        x += widths[i];
      });
      yy += rh;
      doc.moveTo(x0, yy).lineTo(x0 + bw, yy).lineWidth(0.3).strokeColor(GRID).stroke();
    }
  }
  return h;
}

function cellBlock(c: Ctx, cell: GridCell, x: number, y: number, w: number, h: number, f: number, compact: boolean) {
  const { doc } = c;
  const col = COLORS[cell.kind] ?? COLORS.theory;
  const lh = f * 1.22;
  const maxLines = Math.max(1, Math.floor((h - 3) / lh));
  // first line bold (subject code), name may take 2 lines
  doc.font("th").fontSize(f);
  const out: { text: string; bold: boolean }[] = [];
  cell.lines.forEach((t, i) => {
    doc.font(i === 0 ? "th-bold" : "th").fontSize(f);
    const lim = compact ? 2 : i === 1 ? 2 : 1;
    for (const l of wrap(doc, t, w - 4, lim).lines) out.push({ text: l, bold: i === 0 });
  });
  const need = out.length * lh + 3;
  if (need > h + 0.5) c.overflow += need - h;
  if (!c.draw) return;
  doc.roundedRect(x + 0.8, y + 0.8, w - 1.6, h - 1.6, 2).fillAndStroke(col.bg, col.border);
  const shown = out.slice(0, maxLines);
  if (out.length > maxLines && shown.length) shown[shown.length - 1] = { ...shown[shown.length - 1], text: shown[shown.length - 1].text.replace(/.{0,1}$/, "…") };
  const startY = y + Math.max(1.5, (h - shown.length * lh) / 2);
  shown.forEach((l, k) => {
    doc.font(l.bold ? "th-bold" : "th").fontSize(f).fillColor(col.text).text(l.text, x + 2, startY + k * lh, { width: w - 4, align: "center", lineBreak: false });
  });
}

function gridLayout(c: Ctx, p: PdfPage, top: number, bottom: number) {
  const { doc, W, s } = c;
  const f = Math.max(5.5, 8.2 * s);
  const hf = Math.max(5.5, 7.4 * s);
  const totalW = W - 2 * M;
  const dayW = Math.max(42, 58 * s);
  const units = p.columns.map((col) => (col.kind === "teach" || col.kind === "special" ? 1 : 0.38));
  const unitW = (totalW - dayW) / units.reduce((a, b) => a + b, 0);
  const colX: number[] = [];
  let x = M + dayW;
  p.columns.forEach((_, i) => {
    colX.push(x);
    x += units[i] * unitW;
  });
  const headH = hf * 1.25 * 2 + 5;
  // legend first: it decides how much height the grid gets
  const legendMax = (bottom - top) * 0.45;
  const lgH = (() => {
    const save = c.draw;
    c.draw = false;
    const before = c.overflow;
    const h = legend(c, p, 0, legendMax);
    c.overflow = before + Math.max(0, h - legendMax);
    c.draw = save;
    return Math.min(h, legendMax);
  })();
  const gridH = bottom - top - lgH - 8;
  const rowH = Math.min((gridH - headH) / Math.max(1, p.days.length), 120 * s + 20);
  if (rowH < f * 1.22 * 2.5) c.overflow += f * 3 - rowH;
  if (c.draw) {
    // header row
    doc.rect(M, top, totalW, headH).fill(ORANGE);
    doc.font("th-bold").fontSize(hf).fillColor("#FFFFFF").text("วัน / เวลา", M + 2, top + headH / 2 - hf * 0.65, { width: dayW - 4, align: "center", lineBreak: false });
    p.columns.forEach((col, i) => {
      const w = units[i] * unitW;
      const parts = col.label.split("\n");
      parts.forEach((t, k) => doc.font(k === 0 ? "th-bold" : "th").fontSize(hf).fillColor("#FFFFFF").text(t, colX[i] + 1, top + 2.5 + k * hf * 1.25, { width: w - 2, align: "center", lineBreak: false }));
    });
    // day rows
    p.days.forEach((d, r) => {
      const y = top + headH + r * rowH;
      doc.rect(M, y, dayW, rowH).fill(r % 2 ? "#FFF7ED" : "#FFEDD5");
      doc.font("th-bold").fontSize(Math.max(7, 10 * s)).fillColor(ORANGE).text(DAY_NAMES_TH[d], M, y + rowH / 2 - 6 * s, { width: dayW, align: "center", lineBreak: false });
      p.columns.forEach((col, i) => {
        const w = units[i] * unitW;
        if (col.kind === "break") doc.rect(colX[i], y, w, rowH).fill("#F1F5F9");
        doc.rect(colX[i], y, w, rowH).lineWidth(0.4).strokeColor(GRID).stroke();
      });
      if (r === 0) {
        const bi = p.columns.findIndex((col) => col.kind === "break");
        if (bi >= 0) {
          const bx = colX[bi] + (units[bi] * unitW) / 2;
          doc.save();
          doc.font("th").fontSize(Math.max(6, 8 * s)).fillColor("#94A3B8");
          const label = "พักกลางวัน";
          doc.rotate(-90, { origin: [bx, top + headH + (rowH * p.days.length) / 2] });
          doc.text(label, bx - 40, top + headH + (rowH * p.days.length) / 2 - 4, { width: 80, align: "center", lineBreak: false });
          doc.restore();
        }
      }
    });
    doc.rect(M, top, totalW, headH + rowH * p.days.length).lineWidth(0.8).strokeColor("#94A3B8").stroke();
  }
  // cells
  for (const cell of p.cells) {
    const r = p.days.indexOf(cell.day);
    if (r < 0) continue;
    const i0 = p.columns.findIndex((col) => col.end > cell.start);
    let i1 = p.columns.findIndex((col) => col.end >= cell.end);
    if (i0 < 0) continue;
    if (i1 < 0) i1 = p.columns.length - 1;
    const x0 = colX[i0];
    const x1 = colX[i1] + units[i1] * unitW;
    cellBlock(c, cell, x0, top + headH + r * rowH, x1 - x0, rowH, f, false);
  }
  const lgTop = top + headH + rowH * p.days.length + 8;
  if (c.draw) legend(c, p, lgTop, bottom - lgTop);
}

function matrixLayout(c: Ctx, p: PdfPage, top: number, bottom: number) {
  const { doc, W, s } = c;
  const rows = p.matrixRows ?? [];
  const f = Math.max(4.6, 6.6 * s);
  const hf = Math.max(5, 7 * s);
  const totalW = W - 2 * M;
  const labelW = Math.max(46, 70 * s);
  const perDay = p.columns.length;
  const nCols = perDay * p.days.length;
  const colW = (totalW - labelW) / Math.max(1, nCols);
  const headH = hf * 1.3 * 2 + 4;
  const legendMax = (bottom - top) * 0.4;
  const save = c.draw;
  c.draw = false;
  const lgRaw = legend(c, p, 0, Number.POSITIVE_INFINITY);
  c.draw = save;
  const lgH = Math.min(lgRaw, legendMax);
  if (lgRaw > legendMax) c.overflow += lgRaw - legendMax;
  const noteH = p.note ? hf * 1.4 : 0;
  const rowH = (bottom - top - lgH - headH - noteH - 10) / Math.max(1, rows.length);
  const minRow = f * 1.2 * 2 + 2;
  if (rowH < minRow) c.overflow += (minRow - rowH) * rows.length;
  const xOf = (day: number, minute: number, end: boolean) => {
    const d = p.days.indexOf(day);
    let i = p.columns.findIndex((col) => (end ? col.end >= minute : col.end > minute));
    if (i < 0) i = perDay - 1;
    return M + labelW + (d * perDay + i + (end ? 1 : 0)) * colW;
  };
  if (c.draw) {
    doc.rect(M, top, totalW, headH).fill(ORANGE);
    doc.font("th-bold").fontSize(hf).fillColor("#FFFFFF").text("กลุ่ม/วัน", M + 1, top + headH / 2 - hf * 0.6, { width: labelW - 2, align: "center", lineBreak: false });
    p.days.forEach((d, di) => {
      const x = M + labelW + di * perDay * colW;
      doc.font("th-bold").fontSize(hf).fillColor("#FFFFFF").text(DAY_NAMES_TH[d], x, top + 2, { width: perDay * colW, align: "center", lineBreak: false });
      p.columns.forEach((_, k) => doc.font("th").fontSize(hf * 0.9).text(String(k + 1), x + k * colW, top + 2 + hf * 1.3, { width: colW, align: "center", lineBreak: false }));
      doc.moveTo(x, top).lineTo(x, top + headH + rowH * rows.length).lineWidth(0.9).strokeColor("#94A3B8").stroke();
    });
    rows.forEach((r, ri) => {
      const y = top + headH + ri * rowH;
      doc.rect(M, y, labelW, rowH).fill(ri % 2 ? "#FFF7ED" : "#FFEDD5");
      doc.font("th-bold").fontSize(f).fillColor(SLATE);
      const lab = wrap(doc, r.label, labelW - 4, Math.max(1, Math.floor(rowH / (f * 1.2)))).lines;
      lab.forEach((l, k) => doc.text(l, M + 2, y + (rowH - lab.length * f * 1.2) / 2 + k * f * 1.2, { width: labelW - 4, lineBreak: false }));
      doc.moveTo(M, y + rowH).lineTo(W - M, y + rowH).lineWidth(0.3).strokeColor(GRID).stroke();
    });
    for (let k = 0; k <= nCols; k++) {
      const x = M + labelW + k * colW;
      doc.moveTo(x, top + headH).lineTo(x, top + headH + rowH * rows.length).lineWidth(0.15).strokeColor(GRID).stroke();
    }
    doc.rect(M, top, totalW, headH + rowH * rows.length).lineWidth(0.8).strokeColor("#94A3B8").stroke();
  }
  rows.forEach((r, ri) => {
    const y = top + headH + ri * rowH;
    for (const cell of r.cells) {
      if (p.days.indexOf(cell.day) < 0) continue;
      const x0 = xOf(cell.day, cell.start, false);
      const x1 = xOf(cell.day, cell.end, true);
      cellBlock(c, cell, x0, y, x1 - x0, rowH, f, true);
    }
  });
  const ly = top + headH + rowH * rows.length + 4;
  if (c.draw && p.note) doc.font("th").fontSize(hf).fillColor("#64748B").text(p.note, M, ly, { width: totalW, lineBreak: false });
  if (c.draw) legend(c, p, ly + noteH + 2, bottom - ly - noteH - 2);
}

function layoutPage(c: Ctx, p: PdfPage) {
  const top = header(c, p);
  const signatures = p.layout === "grid";
  const bottom = c.H - M - (signatures ? 22 : 6);
  if (p.layout === "grid") gridLayout(c, p, top, bottom);
  else matrixLayout(c, p, top, bottom);
}

/** Largest scale at which nothing is truncated on the given paper (or null). */
function fitScale(doc: Doc, p: PdfPage, paper: "A4" | "A3"): number | null {
  const [W, H] = SIZES[paper];
  for (let s = 1.15; s >= 0.55; s -= 0.05) {
    const c: Ctx = { doc, W, H, s, draw: false, overflow: 0 };
    layoutPage(c, p);
    if (c.overflow <= 0.5) return s;
  }
  return null;
}

/**
 * Renders pages into one PDF; every timetable is exactly one page. Fonts and spacing shrink
 * automatically; with paper "auto" a dense timetable moves to A3 instead of becoming unreadable.
 */
export async function renderPdf(pages: PdfPage[], opts: { paper: Paper; generatedAt: Date; title: string }): Promise<Buffer> {
  const doc = new PDFDocument({ autoFirstPage: false, margin: 0, info: { Title: opts.title, Author: "ระบบจัดตารางสอนอัตโนมัติ", Creator: "Timetable Scheduler" } });
  doc.registerFont("th", fontPath("Sarabun-Regular.ttf"));
  doc.registerFont("th-bold", fontPath("Sarabun-Bold.ttf"));
  doc.font("th");
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((res, rej) => {
    doc.on("end", () => res(Buffer.concat(chunks)));
    doc.on("error", rej);
  });
  const generatedAt = new Intl.DateTimeFormat("th-TH", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(opts.generatedAt);
  pages.forEach((p, idx) => {
    let paper: "A4" | "A3" = opts.paper === "A3" ? "A3" : "A4";
    let s = fitScale(doc, p, paper);
    if (opts.paper === "auto" && (s == null || s < 0.7)) {
      const s3 = fitScale(doc, p, "A3");
      if (s3 != null || s == null) {
        paper = "A3";
        s = s3;
      }
    }
    const [W, H] = SIZES[paper];
    doc.addPage({ size: paper, layout: "landscape", margin: 0 });
    const c: Ctx = { doc, W, H, s: s ?? 0.55, draw: true, overflow: 0 };
    layoutPage(c, p);
    footer(c, generatedAt, idx + 1, pages.length, p.layout === "grid");
  });
  doc.end();
  return done;
}
