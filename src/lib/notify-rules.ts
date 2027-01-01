/**
 * Duyuru, bildirim, e-posta şablonu ve hatırlatma kuralları — saf fonksiyonlar (veritabanı yok).
 */

// ─────────────────────────── Hedef kitle ───────────────────────────

export const AUDIENCE_KEYS = ["ORGANIZER", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR", "JURY", "PARTICIPANT", "APPLICANT"] as const;
export type AudienceKey = (typeof AUDIENCE_KEYS)[number];

export const AUDIENCE_LABELS: Record<AudienceKey, string> = {
  ORGANIZER: "Organizatörler",
  INSTRUCTOR: "Eğitmenler",
  ASSISTANT_INSTRUCTOR: "Yardımcı eğitmenler",
  JURY: "Jüri",
  PARTICIPANT: "Katılımcılar",
  APPLICANT: "Başvuru sahipleri",
};

/** Geçersiz anahtarları reddeder, tekrarları atar. Boş liste "etkinlikle ilişkili herkes" demektir. */
export function normalizeAudience(keys: string[]): { ok: true; audience: AudienceKey[] } | { ok: false; error: string } {
  const out: AudienceKey[] = [];
  for (const k of keys) {
    if (!(AUDIENCE_KEYS as readonly string[]).includes(k)) return { ok: false, error: "Geçersiz hedef kitle." };
    if (!out.includes(k as AudienceKey)) out.push(k as AudienceKey);
  }
  return { ok: true, audience: out };
}

/**
 * Kişi duyurunun hedef kitlesinde mi? `viewerKeys`: kişinin o etkinlikteki rolleri ve (başvurusu
 * varsa) "APPLICANT". Etkinlikle hiçbir ilişkisi olmayan kişi hiçbir duyuruyu göremez.
 */
export function audienceMatches(audience: string[], viewerKeys: string[]): boolean {
  if (viewerKeys.length === 0) return false;
  return audience.length === 0 || audience.some((a) => viewerKeys.includes(a));
}

export const audienceText = (audience: string[]) =>
  audience.length === 0 ? "Etkinlikteki herkes" : audience.map((a) => AUDIENCE_LABELS[a as AudienceKey] ?? a).join(", ");

// ─────────────────────────── Duyuru durumu ───────────────────────────

export type AnnouncementState = "draft" | "scheduled" | "published";

/** Taslak (zaman yok) → planlandı (zamanı gelmedi) → yayında. Planlanan duyuru zamanı gelmeden görünmez. */
export function announcementState(a: { publishAt: Date | null }, now = new Date()): AnnouncementState {
  if (!a.publishAt) return "draft";
  return a.publishAt <= now ? "published" : "scheduled";
}

export type PublishMode = "draft" | "now" | "schedule";

/** Kaydedilecek yayın zamanı; geçersizse hata mesajı. */
export function resolvePublishAt(mode: PublishMode, scheduled: Date | null, now = new Date()): { ok: true; publishAt: Date | null } | { ok: false; error: string } {
  if (mode === "draft") return { ok: true, publishAt: null };
  if (mode === "now") return { ok: true, publishAt: now };
  if (!scheduled) return { ok: false, error: "Planlı yayın için tarih ve saat seçin." };
  if (scheduled <= now) return { ok: false, error: "Planlanan yayın zamanı gelecekte olmalı." };
  return { ok: true, publishAt: scheduled };
}

/** Bildirim bağlantısı yalnızca site içi göreli yol olabilir (açık yönlendirme / javascript: engeli). */
export const isInternalPath = (href: string) => /^\/(?!\/)[^\s\\]*$/.test(href);

// ─────────────────────────── Hatırlatmalar ───────────────────────────

export const REMINDER_KINDS = ["APPLICATION_DEADLINE", "CONFIRMATION_DEADLINE", "TRAINING_START", "SUBMISSION_DEADLINE", "JURY_PENDING"] as const;
export type ReminderKindKey = (typeof REMINDER_KINDS)[number];

export const REMINDER_META: Record<ReminderKindKey, { label: string; description: string; hoursBefore: number }> = {
  APPLICATION_DEADLINE: { label: "Başvuru son günü", description: "Hesabı olup henüz başvurmamış kişilere, başvurular kapanmadan önce.", hoursBefore: 48 },
  CONFIRMATION_DEADLINE: { label: "Katılım onayı", description: "Kabul edilip katılımını henüz onaylamamış adaylara, onay süresi dolmadan önce.", hoursBefore: 24 },
  TRAINING_START: { label: "Eğitim", description: "Katılımcılara ve eğitmenlere, eğitim başlamadan önce.", hoursBefore: 24 },
  SUBMISSION_DEADLINE: { label: "Oyun teslimi", description: "Takım üyelerine, teslim süresi dolmadan önce (teslim durumuyla birlikte).", hoursBefore: 6 },
  JURY_PENDING: { label: "Jüri değerlendirmesi", description: "Onaylanmamış değerlendirmesi olan jüri üyelerine, sonuç açıklama zamanından önce.", hoursBefore: 24 },
};

export const MAX_REMINDER_HOURS = 24 * 14;

export function validateReminderHours(hours: number): string | null {
  if (!Number.isInteger(hours) || hours < 1 || hours > MAX_REMINDER_HOURS) return `Hatırlatma süresi 1 ile ${MAX_REMINDER_HOURS} saat arasında olmalı.`;
  return null;
}

/** Hatırlatma zamanı geldi mi? Hedeften `hoursBefore` saat önce başlar, hedef an geçince biter. */
export function reminderDue(target: Date | null, hoursBefore: number, now = new Date()): boolean {
  if (!target) return false;
  return now < target && now.getTime() >= target.getTime() - hoursBefore * 3_600_000;
}

/**
 * Mükerrer engeli anahtarı. Hedef tarih anahtarın parçasıdır: tarih değişirse (ör. teslim süresi
 * uzatılırsa) yeni tarih için yeniden hatırlatılır, aynı tarih için ikinci kez gönderilmez.
 */
export const reminderKey = (kind: ReminderKindKey, targetId: string, target: Date) => `reminder:${kind}:${targetId}:${target.toISOString()}`;

// ─────────────────────────── E-posta şablonları ───────────────────────────

const VAR = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** Şablondaki değişken adları (tekrarsız). */
export function templateVariables(text: string): string[] {
  return [...new Set([...text.matchAll(VAR)].map((m) => m[1]))];
}

/** {{degisken}} yer tutucularını doldurur. Değerler yeniden taranmaz (değerin içindeki {{…}} olduğu gibi kalır). */
export function renderTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(VAR, (whole, name: string) => (name in vars ? vars[name] : whole));
}

/** E-posta konusu tek satırdır (başlık enjeksiyonuna karşı satır sonları temizlenir). */
export const cleanSubject = (s: string) => s.replace(/[\r\n]+/g, " ").trim().slice(0, 200);

export type TemplateShape = { variables: Record<string, string>; required: string[] };

/** Şablon doğrulaması: boş olamaz, yalnızca tanımlı değişkenler kullanılabilir, zorunlu değişkenler gövdede yer almalı. */
export function validateTemplate(def: TemplateShape, subject: string, body: string): string | null {
  if (subject.trim().length < 3) return "Konu en az 3 karakter olmalı.";
  if (subject.length > 150) return "Konu en fazla 150 karakter olabilir.";
  if (/[\r\n]/.test(subject)) return "Konu tek satır olmalı.";
  if (body.trim().length < 10) return "Metin en az 10 karakter olmalı.";
  if (body.length > 5000) return "Metin en fazla 5000 karakter olabilir.";
  const used = [...templateVariables(subject), ...templateVariables(body)];
  const unknown = used.find((v) => !(v in def.variables));
  if (unknown) return `Bilinmeyen değişken: {{${unknown}}}. Kullanılabilir: ${Object.keys(def.variables).map((v) => `{{${v}}}`).join(", ")}.`;
  const missing = def.required.find((v) => !templateVariables(body).includes(v));
  if (missing) return `Zorunlu değişken metinde yok: {{${missing}}} (${def.variables[missing]}).`;
  // Yarım yazılmış yer tutucu (ör. "{{ad}" ya da "{ad}}") büyük olasılıkla yazım hatasıdır.
  const stripped = (subject + "\n" + body).replace(VAR, "");
  if (/\{\{|\}\}/.test(stripped)) return "Hatalı yer tutucu var. Değişkenler {{ad}} biçiminde yazılmalı.";
  return null;
}
