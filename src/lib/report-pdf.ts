/**
 * Tablolu rapor PDF'i (A4 dikey). Girdi olarak yalnızca hazır tablolar alır; veritabanına erişmez.
 * Yazı tipleri projeye gömülü TTF dosyalarıdır (Türkçe harflerin tamamı vardır).
 */
import path from "node:path";
import PDFDocument from "pdfkit";
import type { Cell, Sheet } from "./tabular";

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
const INK = "#1b1830", MUTED = "#5f5b78", LINE = "#d9d4ec", HEAD = "#efeafd", ACCENT = "#6d28d9";
const W = 595.28, H = 841.89, M = 40;
const nf = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 });
const show = (v: Cell) => (v === null || v === undefined ? "" : typeof v === "number" ? nf.format(v) : v);

export type ReportPdfInput = { title: string; subtitle: string; generatedAt: Date; note?: string; highlights?: [string, string][]; tables: Sheet[] };

export async function renderReportPdf(r: ReportPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", margin: M, lang: "tr-TR", displayTitle: true, bufferPages: true, info: { Title: `${r.title} — ${r.subtitle}`, Author: "BAÜN Game Jam Yönetim Platformu", CreationDate: r.generatedAt } });
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("body", path.join(FONT_DIR, "Rubik_400Regular.ttf"));
  doc.registerFont("bold", path.join(FONT_DIR, "Rubik_600SemiBold.ttf"));
  doc.registerFont("display", path.join(FONT_DIR, "RussoOne_400Regular.ttf"));

  const width = W - 2 * M;
  let y = M;
  const ensure = (need: number) => {
    if (y + need > H - M - 24) {
      doc.addPage();
      y = M;
    }
  };

  // Başlık
  doc.rect(0, 0, W, 6).fill(ACCENT);
  doc.font("display").fontSize(20).fillColor(INK).text(r.title, M, y + 6, { width });
  y = doc.y + 2;
  doc.font("body").fontSize(11).fillColor(MUTED).text(r.subtitle, M, y, { width });
  y = doc.y + 2;
  doc.fontSize(8.5).text(`Oluşturulma: ${new Intl.DateTimeFormat("tr-TR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Istanbul" }).format(r.generatedAt)}${r.note ? ` · ${r.note}` : ""}`, M, y, { width });
  y = doc.y + 14;

  // Öne çıkan sayılar
  if (r.highlights?.length) {
    const per = Math.min(4, r.highlights.length), gap = 8, bw = (width - gap * (per - 1)) / per;
    r.highlights.forEach(([label, value], i) => {
      const col = i % per;
      if (col === 0 && i > 0) y += 52;
      if (col === 0) ensure(52);
      const x = M + col * (bw + gap);
      doc.roundedRect(x, y, bw, 44, 5).lineWidth(0.7).strokeColor(LINE).stroke();
      doc.font("body").fontSize(7.5).fillColor(MUTED).text(label, x + 8, y + 7, { width: bw - 16, lineBreak: false, ellipsis: true });
      doc.font("bold").fontSize(13).fillColor(INK).text(value, x + 8, y + 20, { width: bw - 16, lineBreak: false, ellipsis: true });
    });
    y += 60;
  }

  for (const t of r.tables) {
    if (t.rows.length === 0) continue;
    ensure(70);
    doc.font("bold").fontSize(11).fillColor(INK).text(t.name, M, y, { width });
    y = doc.y + 5;
    // İlk sütun metin (geniş), diğerleri eşit; sayılar sağa yaslı
    const n = t.columns.length;
    const numeric = t.columns.map((_, c) => c > 0 && t.rows.every((row) => row[c] === "" || row[c] === null || row[c] === undefined || typeof row[c] === "number"));
    const first = n === 1 ? width : Math.max(width * 0.3, width - (n - 1) * 78);
    const rest = n === 1 ? 0 : (width - first) / (n - 1);
    const xOf = (c: number) => M + (c === 0 ? 0 : first + (c - 1) * rest);
    const wOf = (c: number) => (c === 0 ? first : rest);
    const drawRow = (cells: Cell[], opts: { head?: boolean; zebra?: boolean; strong?: boolean }) => {
      const rowH = opts.head ? 20 : 16;
      ensure(rowH);
      if (opts.head) doc.rect(M, y, width, rowH).fill(HEAD);
      else if (opts.zebra) doc.rect(M, y, width, rowH).fill("#faf8ff");
      doc.font(opts.head || opts.strong ? "bold" : "body").fontSize(opts.head ? 7.5 : 8.5).fillColor(opts.head ? MUTED : INK);
      cells.forEach((v, c) => {
        doc.text(show(v), xOf(c) + 5, y + (opts.head ? 6 : 4), { width: wOf(c) - 10, align: numeric[c] ? "right" : "left", lineBreak: false, ellipsis: true });
      });
      y += rowH;
      doc.moveTo(M, y).lineTo(M + width, y).lineWidth(0.4).strokeColor(LINE).stroke();
    };
    drawRow(t.columns, { head: true });
    t.rows.forEach((row, i) => {
      const before = y;
      const strong = typeof row[0] === "string" && /^(TOPLAM|KASA)/.test(row[0]);
      // Sayfa sonuna gelindiyse başlık satırı yeni sayfada yinelenir
      if (y + 16 > H - M - 24) {
        doc.addPage();
        y = M;
        drawRow(t.columns, { head: true });
      }
      void before;
      drawRow(row, { zebra: i % 2 === 1, strong });
    });
    y += 18;
  }

  // Sayfa numaraları
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    doc.font("body").fontSize(7.5).fillColor(MUTED).text(`${r.title} · ${r.subtitle}`, M, H - M + 6, { width: width - 60, lineBreak: false, ellipsis: true });
    doc.text(`${i + 1} / ${range.count}`, M, H - M + 6, { width, align: "right", lineBreak: false });
  }
  doc.end();
  return finished;
}
