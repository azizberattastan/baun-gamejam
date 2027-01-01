/**
 * Belge PDF'i (A4 yatay). Yalnızca kayıttaki anlık görüntüden çizilir; veritabanına erişmez.
 * Yazı tipleri projeye gömülü tam TTF dosyalarıdır (assets/fonts, OFL) — Türkçe harflerin tamamı vardır.
 */
import path from "node:path";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { readableOnWhite, type CertificateStyle } from "./certificate-rules";

export type CertificatePdfInput = {
  number: string; recipientName: string; title: string; body: string; eventName: string; style: CertificateStyle; issuedAt: Date;
  /** QR kodun götürdüğü doğrulama adresi */
  verifyUrl: string;
  /** Belgenin üstüne çapraz basılan uyarı: iptal edilmiş belge ya da şablon ön izlemesi */
  stamp?: "İPTAL EDİLDİ" | "ÖRNEKTİR";
};

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
const INK = "#1b1830", MUTED = "#5f5b78";
const W = 841.89, H = 595.28;

export async function renderCertificatePdf(c: CertificatePdfInput): Promise<Buffer> {
  const qr = await QRCode.toBuffer(c.verifyUrl, { margin: 0, width: 300, errorCorrectionLevel: "M" });
  const doc = new PDFDocument({
    size: "A4", layout: "landscape", margin: 0, lang: "tr-TR", displayTitle: true,
    info: { Title: `${c.title} — ${c.recipientName}`, Author: c.eventName, Subject: `Belge no: ${c.number}`, CreationDate: c.issuedAt, ModDate: c.issuedAt },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("body", path.join(FONT_DIR, "Rubik_400Regular.ttf"));
  doc.registerFont("bold", path.join(FONT_DIR, "Rubik_600SemiBold.ttf"));
  doc.registerFont("display", path.join(FONT_DIR, "RussoOne_400Regular.ttf"));

  const primary = readableOnWhite(c.style.primary);
  /** Ortalanmış tek satır; sığmıyorsa punto küçülür (ad ve başlık hiçbir zaman kesilmez). */
  const line = (text: string, y: number, font: string, size: number, color: string, opts: { x?: number; width?: number; spacing?: number } = {}) => {
    const { x = 90, width = W - 180, spacing = 0 } = opts;
    doc.font(font);
    let s = size;
    const measure = () => doc.fontSize(s).widthOfString(text, { characterSpacing: spacing });
    while (s > 4 && measure() > width) s -= 0.5;
    doc.fillColor(color).text(text, x + (width - measure()) / 2, y + (size - s) * 0.6, { lineBreak: false, characterSpacing: spacing });
  };

  doc.rect(0, 0, W, H).fill("#ffffff");
  if (c.style.design === "arcade") arcadeFrame(doc, c.style.primary, c.style.accent);
  else classicFrame(doc, primary, c.style.accent);

  line(c.eventName.toLocaleUpperCase("tr"), 78, "bold", 13, MUTED, { spacing: 1.5 });
  line(c.title, 106, "display", 38, primary);
  line("Sayın", 180, "body", 13, MUTED);
  line(c.recipientName, 200, "bold", 34, INK);
  doc.moveTo(W / 2 - 150, 252).lineTo(W / 2 + 150, 252).lineWidth(1.2).strokeColor(c.style.accent).stroke();

  // Metin: alana sığana kadar punto küçülür (en fazla 600 karakterlik şablon + değişkenler)
  const bodyWidth = 580, bodyHeight = 116;
  let size = 15;
  doc.font("body");
  while (size > 8 && doc.fontSize(size).heightOfString(c.body, { width: bodyWidth, align: "center", lineGap: 4 }) > bodyHeight) size -= 0.5;
  doc.fillColor(INK).text(c.body, (W - bodyWidth) / 2, 272, { width: bodyWidth, height: bodyHeight + 4, align: "center", lineGap: 4, ellipsis: true });

  // İmzalar (en fazla iki) ve doğrulama alanı
  const signers = c.style.signers.slice(0, 2);
  const slots = signers.length === 2 ? [90, 330] : [210];
  signers.forEach((s, i) => {
    const x = slots[i];
    doc.moveTo(x, 452).lineTo(x + 200, 452).lineWidth(0.8).strokeColor("#b9b5cc").stroke();
    line(s.name, 460, "bold", 12, INK, { x, width: 200 });
    if (s.title) line(s.title, 477, "body", 10, MUTED, { x, width: 200 });
  });
  const qx = 652, qs = 82;
  doc.image(qr, qx, 408, { width: qs, height: qs });
  line("Doğrulamak için okutun", 495, "body", 8, MUTED, { x: qx - 35, width: qs + 70 });

  const date = new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Istanbul" }).format(c.issuedAt);
  doc.font("body").fontSize(9).fillColor(MUTED).text(`Belge no: ${c.number}   ·   Veriliş tarihi: ${date}`, 128, 518, { lineBreak: false });
  doc.fontSize(8).text(c.verifyUrl, 128, 532, { lineBreak: false, link: c.verifyUrl });

  if (c.stamp) {
    doc.save().rotate(-24, { origin: [W / 2, H / 2] }).font("display").fontSize(86).fillColor("#dc2626").fillOpacity(0.22);
    doc.text(c.stamp, 0, H / 2 - 50, { width: W, align: "center", lineBreak: false }).restore();
  }
  doc.end();
  return finished;
}

type Doc = InstanceType<typeof PDFDocument>;

/** Pahlı HUD çerçevesi ve köşelerde piksel kümeleri (sitenin arcade diliyle aynı). */
function arcadeFrame(doc: Doc, primary: string, accent: string) {
  const m = 26, cut = 26;
  doc.moveTo(m + cut, m).lineTo(W - m, m).lineTo(W - m, H - m - cut).lineTo(W - m - cut, H - m).lineTo(m, H - m).lineTo(m, m + cut).closePath().lineWidth(3).strokeColor(primary).stroke();
  const i = m + 9;
  doc.moveTo(i + cut, i).lineTo(W - i, i).lineTo(W - i, H - i - cut).lineTo(W - i - cut, H - i).lineTo(i, H - i).lineTo(i, i + cut).closePath().lineWidth(0.8).strokeColor(accent).stroke();
  // Sabit desen: kısmen dolu 8 piksellik ızgara, köşeden uzaklaştıkça seyrelir
  const px = 8, n = 9;
  for (let r = 0; r < n; r++) {
    for (let col = 0; col < n - r; col++) {
      if ((r * 7 + col * 5 + r * col) % 3 === 0) continue;
      doc.fillOpacity(Math.max(0.12, 0.75 - (r + col) * 0.075)).fillColor((r + col) % 2 ? accent : primary);
      doc.rect(W - i - 10 - (col + 1) * px, i + 10 + r * px, px - 1, px - 1).fill();
      doc.rect(i + 10 + col * px, H - i - 10 - (r + 1) * px, px - 1, px - 1).fill();
    }
  }
  doc.fillOpacity(1);
}

/** Resmî görünüm: çift çerçeve ve köşe kareleri. */
function classicFrame(doc: Doc, primary: string, accent: string) {
  doc.rect(28, 28, W - 56, H - 56).lineWidth(4).strokeColor(primary).stroke();
  doc.rect(38, 38, W - 76, H - 76).lineWidth(1).strokeColor(accent).stroke();
  for (const [x, y] of [[33, 33], [W - 45, 33], [33, H - 45], [W - 45, H - 45]]) doc.rect(x, y, 12, 12).fillAndStroke("#ffffff", primary);
}
