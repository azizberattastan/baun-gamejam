/**
 * Tablo dışa aktarımı: CSV ve Excel (XLSX). Saf fonksiyonlar; dosya sistemi ya da veritabanı kullanmaz.
 * XLSX, Office Open XML biçiminin en küçük geçerli alt kümesidir (zip içinde birkaç XML dosyası).
 */
import { strToU8, zipSync } from "fflate";

export type Cell = string | number | null | undefined;
export type Sheet = { name: string; columns: string[]; rows: Cell[][] };

/**
 * Hesap tablosu programında formül olarak çalışabilecek metinleri etkisizleştirir ("CSV/formula injection"):
 * =, +, -, @, sekme ya da satır başı ile başlayan METİN değerlerinin başına tek tırnak eklenir.
 * Sayılar (number türü) olduğu gibi kalır; negatif sayı formül değildir.
 */
export function neutralize(v: Cell): string | number {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return Number.isFinite(v) ? v : "";
  return /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
}

export function toCsv(columns: string[], rows: Cell[][]): string {
  const cell = (v: Cell) => {
    const s = neutralize(v);
    return typeof s === "number" ? String(s).replace(".", ",") : `"${s.replace(/"/g, '""')}"`;
  };
  // BOM: Excel'in Türkçe karakterleri doğru açması için; ayırıcı ";" (Türkçe yerel ayar)
  return "\uFEFF" + [columns.map(cell).join(";"), ...rows.map((r) => r.map(cell).join(";"))].join("\r\n");
}

const xml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!)
    // XML 1.0'da geçersiz denetim karakterleri dosyayı bozar
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");

/** A, B, …, Z, AA, AB … */
export function columnName(index: number): string {
  let n = index + 1, out = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Excel sayfa adı kuralları: en çok 31 karakter, \ / ? * [ ] : içeremez, benzersiz olmalı. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw, i) => {
    let base = raw.replace(/[\\/?*[\]:]/g, " ").replace(/\s+/g, " ").trim().slice(0, 31) || `Sayfa ${i + 1}`;
    let name = base, n = 2;
    while (used.has(name.toLocaleLowerCase("tr-TR"))) {
      const suffix = ` (${n++})`;
      base = base.slice(0, 31 - suffix.length);
      name = base + suffix;
    }
    used.add(name.toLocaleLowerCase("tr-TR"));
    return name;
  });
}

function sheetXml(sheet: Sheet): string {
  const row = (cells: Cell[], r: number, header: boolean) =>
    `<row r="${r}">${cells.map((v, c) => {
      const ref = `${columnName(c)}${r}`;
      const val = neutralize(v);
      if (typeof val === "number") return `<c r="${ref}"><v>${val}</v></c>`;
      return `<c r="${ref}" t="inlineStr"${header ? ' s="1"' : ""}><is><t xml:space="preserve">${xml(val)}</t></is></c>`;
    }).join("")}</row>`;
  const widths = sheet.columns.map((h, c) => Math.min(60, Math.max(10, h.length + 2, ...sheet.rows.slice(0, 200).map((r) => String(r[c] ?? "").length + 2))));
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` +
    `<sheetData>${row(sheet.columns, 1, true)}${sheet.rows.map((r, i) => row(r, i + 2, false)).join("")}</sheetData></worksheet>`;
}

/** Bir ya da daha çok sayfalı XLSX dosyası üretir. Başlık satırı kalın ve sabittir. */
export function toXlsx(sheets: Sheet[]): Uint8Array {
  if (sheets.length === 0) throw new Error("En az bir sayfa gerekli.");
  const names = sheetNames(sheets.map((s) => s.name));
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`),
    "_rels/.rels": strToU8(`${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`${head}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(`${head}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s))));
  return zipSync(files, { level: 6 });
}

// ─────────────────────────── Sayım yardımcıları (raporlar) ───────────────────────────

/** Değerleri sayar ve çoktan aza sıralar (eşitlikte ada göre). */
export function countBy<T>(items: T[], key: (x: T) => string): { label: string; value: number }[] {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = key(it);
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "tr"));
}

/** İlk `n` satırı tutar, kalanını "Diğer" altında toplar. */
export function topN(rows: { label: string; value: number }[], n: number, otherLabel = "Diğer") {
  if (rows.length <= n) return rows;
  const rest = rows.slice(n).reduce((s, r) => s + r.value, 0);
  return [...rows.slice(0, n), { label: `${otherLabel} (${rows.length - n})`, value: rest }];
}

export const percent = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/** Günlük sayım: aralıktaki her gün (İstanbul saatiyle) için bir satır; kayıt olmayan gün 0. */
export function dailySeries(dates: Date[], from: Date, to: Date): { label: string; value: number }[] {
  const day = (d: Date) => new Date(d.getTime() + 3 * 3_600_000).toISOString().slice(0, 10);
  const counts = new Map<string, number>();
  for (const d of dates) counts.set(day(d), (counts.get(day(d)) ?? 0) + 1);
  const out: { label: string; value: number }[] = [];
  const end = day(to);
  for (let t = new Date(from.getTime()), guard = 0; guard < 120; t = new Date(t.getTime() + 86_400_000), guard++) {
    const k = day(t);
    if (k > end) break;
    out.push({ label: `${k.slice(8, 10)}.${k.slice(5, 7)}`, value: counts.get(k) ?? 0 });
  }
  return out;
}
