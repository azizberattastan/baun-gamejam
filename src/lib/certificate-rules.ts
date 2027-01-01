/**
 * Sertifika ve belge kuralları — saf fonksiyonlar (veritabanı ve PDF yok), birim testleri kolay.
 */
import { renderTemplate, templateVariables } from "./notify-rules";

export const CERTIFICATE_KINDS = ["PARTICIPANT", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR", "JURY", "AWARD"] as const;
export type CertificateKindKey = (typeof CERTIFICATE_KINDS)[number];

// ─────────────────────────── Belge numarası ───────────────────────────

/** Karıştırılan harfler (I, L, O, U) olmadan 32 simge — elle yazarken hata azalır (Crockford Base32). */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const RANDOM_LEN = 11;

/** Denetim simgesi: tek simge hatasını her zaman yakalar (ağırlıklar tek sayı olduğundan 32'ye göre tersinirdir). */
function checkSymbol(year2: string, symbols: string): string {
  let sum = Number(year2);
  for (let i = 0; i < symbols.length; i++) sum += ALPHABET.indexOf(symbols[i]) * (2 * i + 1);
  return ALPHABET[sum % 32];
}

const format = (year2: string, s: string) => `BGJ${year2}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;

/**
 * Belge numarası: BGJ27-XXXX-XXXX-XXXX. 11 rastgele simge (55 bit) taşır: sıralı değildir, başka
 * belgelerin numarası tahmin edilemez. Son simge yazım hatasını yakalar.
 */
export function certificateNumber(year: number, random: Uint8Array): string {
  if (random.length < RANDOM_LEN) throw new Error("Yetersiz rastgele veri.");
  const year2 = String(year % 100).padStart(2, "0");
  const symbols = [...random.subarray(0, RANDOM_LEN)].map((b) => ALPHABET[b & 31]).join("");
  return format(year2, symbols + checkSymbol(year2, symbols));
}

/** Elle yazılan numarayı düzeltir (küçük harf, boşluk, O→0, I/L→1). Biçim ya da denetim simgesi tutmuyorsa null. */
export function normalizeNumber(input: string): string | null {
  const raw = input.slice(0, 60).replace(/ı/g, "i").replace(/İ/g, "I").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = /^BGJ([0-9O]{2})([A-Z0-9]{12})$/.exec(raw);
  if (!m) return null;
  const year2 = m[1].replace(/O/g, "0");
  const s = m[2].replace(/O/g, "0").replace(/[IL]/g, "1");
  if ([...s].some((c) => !ALPHABET.includes(c))) return null;
  return checkSymbol(year2, s.slice(0, RANDOM_LEN)) === s[RANDOM_LEN] ? format(year2, s) : null;
}

/** Kişinin aynı türden tek GEÇERLİ belgesi olabilir; ödül belgesinde her ödül ayrı sayılır. */
export const activeKeyOf = (eventId: string, userId: string, kind: CertificateKindKey, refKey: string) => `${eventId}:${userId}:${kind}:${refKey}`;

// ─────────────────────────── Şablon ───────────────────────────

export type CertificateDesign = "arcade" | "classic";
export const DESIGN_LABELS: Record<CertificateDesign, string> = { arcade: "Arcade (piksel süslemeli)", classic: "Klasik (çift çerçeve)" };

export type CertificateTemplateData = {
  enabled: boolean; title: string; body: string; design: CertificateDesign;
  signer1Name: string | null; signer1Title: string | null; signer2Name: string | null; signer2Title: string | null;
  minAttendance: number | null; requireSubmission: boolean; minCount: number; autoIssue: boolean;
};

const COMMON = { ad_soyad: "Belge sahibinin adı soyadı", etkinlik: "Etkinliğin adı", yil: "Etkinliğin yılı", tarihler: "Etkinliğin tarih aralığı" };
const COMMON_SAMPLE = { ad_soyad: "Deniz Örnek", etkinlik: "BAÜN Game Jam 2027", yil: "2027", tarihler: "24 Ocak – 15 Şubat 2027" };

export const CERTIFICATE_META: Record<CertificateKindKey, { label: string; plural: string; condition: string; variables: Record<string, string>; sample: Record<string, string>; title: string; body: string }> = {
  PARTICIPANT: {
    label: "Katılım belgesi", plural: "Katılımcılar", condition: "Etkinlik bittikten sonra, devam koşulunu sağlayan katılımcılara.",
    variables: { ...COMMON, devam_orani: "Devam oranı (%)", oturum_sayisi: "Yapılan eğitim sayısı", takim: "Takımın adı", oyun: "Takımın oyunu" },
    sample: { ...COMMON_SAMPLE, devam_orani: "92,5", oturum_sayisi: "8", takim: "Piksel Korsanları", oyun: "Tek Tuşla Uzay" },
    title: "Katılım Belgesi",
    body: "{{tarihler}} tarihleri arasında düzenlenen {{etkinlik}} etkinliğine katılmış, kamp ve yarışma programını %{{devam_orani}} devam oranıyla başarıyla tamamlamıştır.",
  },
  INSTRUCTOR: {
    label: "Eğitmen belgesi", plural: "Eğitmenler", condition: "Eğitim kampı bittikten sonra, belirlenen sayıda eğitim veren eğitmenlere.",
    variables: { ...COMMON, egitim_sayisi: "Verdiği eğitim sayısı", egitim_saati: "Toplam eğitim saati", egitimler: "Verdiği eğitimlerin adları" },
    sample: { ...COMMON_SAMPLE, egitim_sayisi: "3", egitim_saati: "7,5", egitimler: "Unity'ye Giriş, C# Temelleri, Oyun Fiziği" },
    title: "Eğitmen Teşekkür Belgesi",
    body: "{{etkinlik}} eğitim kampında eğitmen olarak görev almış, {{egitim_sayisi}} eğitimde toplam {{egitim_saati}} saat ders vermiştir. Bilgi ve emeği için teşekkür ederiz.",
  },
  ASSISTANT_INSTRUCTOR: {
    label: "Yardımcı eğitmen belgesi", plural: "Yardımcı eğitmenler", condition: "Eğitim kampı bittikten sonra, belirlenen sayıda eğitimde görev alan yardımcı eğitmenlere.",
    variables: { ...COMMON, egitim_sayisi: "Görev aldığı eğitim sayısı", egitim_saati: "Toplam eğitim saati", egitimler: "Görev aldığı eğitimlerin adları" },
    sample: { ...COMMON_SAMPLE, egitim_sayisi: "2", egitim_saati: "4", egitimler: "Pixel Art, Animasyon" },
    title: "Yardımcı Eğitmen Teşekkür Belgesi",
    body: "{{etkinlik}} eğitim kampında yardımcı eğitmen olarak {{egitim_sayisi}} eğitimde, toplam {{egitim_saati}} saat görev almıştır. Katkısı için teşekkür ederiz.",
  },
  JURY: {
    label: "Jüri belgesi", plural: "Jüri üyeleri", condition: "Teslim süresi dolduktan sonra, belirlenen sayıda değerlendirmeyi onaylayan jüri üyelerine.",
    variables: { ...COMMON, oyun_sayisi: "Değerlendirdiği oyun sayısı" },
    sample: { ...COMMON_SAMPLE, oyun_sayisi: "8" },
    title: "Jüri Üyeliği Teşekkür Belgesi",
    body: "{{etkinlik}} Game Jam yarışmasında jüri üyesi olarak görev almış ve {{oyun_sayisi}} oyunu değerlendirmiştir. Zamanı ve değerli geri bildirimleri için teşekkür ederiz.",
  },
  AWARD: {
    label: "Ödül belgesi", plural: "Ödül kazananlar", condition: "Sonuçlar açıklandıktan sonra, ödül kazanan takımların üyelerine (her ödül için ayrı belge).",
    variables: { ...COMMON, odul: "Kazanılan ödül", oyun: "Oyunun adı", takim: "Takımın adı" },
    sample: { ...COMMON_SAMPLE, odul: "Game Jam Şampiyonları – Birincilik", oyun: "Tek Tuşla Uzay", takim: "Piksel Korsanları" },
    title: "Başarı Belgesi",
    body: "{{etkinlik}} yarışmasında {{takim}} takımıyla geliştirdiği “{{oyun}}” oyunuyla “{{odul}}” ödülünü kazanmıştır. Başarısından dolayı kutlarız.",
  },
};

export const defaultTemplate = (kind: CertificateKindKey): CertificateTemplateData => ({
  enabled: true, title: CERTIFICATE_META[kind].title, body: CERTIFICATE_META[kind].body, design: "arcade",
  signer1Name: null, signer1Title: null, signer2Name: null, signer2Title: null,
  minAttendance: null, requireSubmission: false, minCount: 1, autoIssue: false,
});

export function validateCertificateTemplate(kind: CertificateKindKey, t: CertificateTemplateData): string | null {
  if (t.title.trim().length < 3 || t.title.length > 80) return "Belge başlığı 3 ile 80 karakter arasında olmalı.";
  if (/[\r\n]/.test(t.title)) return "Belge başlığı tek satır olmalı.";
  if (t.body.trim().length < 20 || t.body.length > 600) return "Belge metni 20 ile 600 karakter arasında olmalı.";
  const { variables } = CERTIFICATE_META[kind];
  const unknown = [...templateVariables(t.title), ...templateVariables(t.body)].find((v) => !(v in variables));
  if (unknown) return `Bu belge türünde bilinmeyen değişken: {{${unknown}}}. Kullanılabilir: ${Object.keys(variables).map((v) => `{{${v}}}`).join(", ")}.`;
  if (/\{\{|\}\}/.test(`${t.title}\n${t.body}`.replace(/\{\{\s*[a-z_]+\s*\}\}/g, ""))) return "Hatalı yer tutucu var. Değişkenler {{etkinlik}} biçiminde yazılmalı.";
  if (t.design !== "arcade" && t.design !== "classic") return "Geçersiz tasarım.";
  for (const s of [t.signer1Name, t.signer1Title, t.signer2Name, t.signer2Title]) if (s && s.length > 60) return "İmza bilgileri en fazla 60 karakter olabilir.";
  if ((t.signer1Title && !t.signer1Name) || (t.signer2Title && !t.signer2Name)) return "Unvanı girilen imzanın adı da yazılmalı.";
  if (t.minAttendance !== null && (!Number.isInteger(t.minAttendance) || t.minAttendance < 0 || t.minAttendance > 100)) return "Devam oranı 0 ile 100 arasında tam sayı olmalı.";
  if (!Number.isInteger(t.minCount) || t.minCount < 1 || t.minCount > 100) return "En az sayı 1 ile 100 arasında tam sayı olmalı.";
  return null;
}

// ─────────────────────────── Koşullar ───────────────────────────

export type Facts = {
  /** Türün zaman koşulu sağlandı mı (etkinlik bitti / kamp bitti / teslim doldu / sonuçlar açıklandı) */
  timeReached: boolean;
  attendance?: number;
  submitted?: boolean;
  count?: number;
};

const NOT_YET: Record<CertificateKindKey, string> = {
  PARTICIPANT: "Etkinlik henüz bitmedi.", INSTRUCTOR: "Eğitim kampı henüz bitmedi.", ASSISTANT_INSTRUCTOR: "Eğitim kampı henüz bitmedi.",
  JURY: "Teslim süresi henüz dolmadı.", AWARD: "Sonuçlar henüz açıklanmadı.",
};

/** Belge koşulu sağlanıyorsa null, sağlanmıyorsa nedeni. `eventThreshold`: etkinliğin genel devam eşiği. */
export function ineligibleReason(kind: CertificateKindKey, t: CertificateTemplateData, eventThreshold: number, f: Facts): string | null {
  if (!t.enabled) return "Bu belge türü kapalı.";
  if (!f.timeReached) return NOT_YET[kind];
  if (kind === "PARTICIPANT") {
    const min = t.minAttendance ?? eventThreshold;
    if ((f.attendance ?? 0) < min) return `Devam oranı %${trNumber(f.attendance ?? 0)}; en az %${min} gerekiyor.`;
    if (t.requireSubmission && !f.submitted) return "Takımı oyun teslim etmedi.";
  } else if (kind !== "AWARD" && (f.count ?? 0) < t.minCount) {
    return kind === "JURY" ? `${f.count ?? 0} onaylı değerlendirmesi var; en az ${t.minCount} gerekiyor.` : `${f.count ?? 0} eğitimde görev aldı; en az ${t.minCount} gerekiyor.`;
  }
  return null;
}

// ─────────────────────────── Belge içeriği ───────────────────────────

/** 92.5 → "92,5" */
export const trNumber = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** "3 – 15 Şubat 2027", "24 Ocak – 15 Şubat 2027" ya da "28 Aralık 2026 – 3 Ocak 2027" */
export function dateRange(start: Date, end: Date): string {
  const part = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("tr-TR", { ...o, timeZone: "Europe/Istanbul" }).format(d);
  const full = (d: Date) => part(d, { day: "numeric", month: "long", year: "numeric" });
  if (full(start) === full(end)) return full(end);
  if (part(start, { year: "numeric" }) !== part(end, { year: "numeric" })) return `${full(start)} – ${full(end)}`;
  const sameMonth = part(start, { month: "long" }) === part(end, { month: "long" });
  return `${part(start, sameMonth ? { day: "numeric" } : { day: "numeric", month: "long" })} – ${full(end)}`;
}

export type CertificateStyle = { design: CertificateDesign; primary: string; accent: string; signers: { name: string; title: string | null }[] };

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Veriliş anındaki metin ve tasarım. Sonuç kayda yazılır; sonraki şablon/tema değişiklikleri onu etkilemez. */
export function composeCertificate(t: CertificateTemplateData, theme: { primaryColor: string; accentColor: string } | null, vars: Record<string, string>): { title: string; body: string; style: CertificateStyle } {
  const signers = [[t.signer1Name, t.signer1Title], [t.signer2Name, t.signer2Title]].filter(([n]) => n).map(([name, title]) => ({ name: name!, title: title ?? null }));
  return {
    title: renderTemplate(t.title, vars), body: renderTemplate(t.body, vars),
    style: { design: t.design, primary: theme && HEX.test(theme.primaryColor) ? theme.primaryColor : "#7c3aed", accent: theme && HEX.test(theme.accentColor) ? theme.accentColor : "#22d3ee", signers },
  };
}

/** Beyaz kâğıtta okunabilir yazı rengi: tema rengi açıksa kontrast en az 4.5:1 olana dek koyulaştırılır. */
export function readableOnWhite(hex: string): string {
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const contrast = (c: number[]) => {
    const [r, g, b] = c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
  };
  while (contrast(rgb) < 4.5) rgb = rgb.map((v) => Math.floor(v * 0.92));
  return `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
