/**
 * Hesap, profil ve veri saklama kuralları (saf fonksiyonlar; veritabanına dokunmaz).
 */
import { z } from "zod";

const text = (max: number) => z.string().trim().max(max, `En fazla ${max} karakter olabilir.`);
const emptyToNull = (v: string) => (v === "" ? null : v);

/** Türkiye cep/sabit telefonu: 05XXXXXXXXX, +905XXXXXXXXX ya da boşluklu/tireli yazımı. */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[\s()-]/g, "").replace(/^\+90/, "0").replace(/^90(?=\d{10}$)/, "0");
  return /^0\d{10}$/.test(digits) ? digits : null;
}

export const profileSchema = z.object({
  firstName: text(60).min(2, "Ad en az 2 karakter olmalı."),
  lastName: text(60).min(2, "Soyad en az 2 karakter olmalı."),
  phone: text(20)
    .transform(emptyToNull)
    .refine((v) => v === null || normalizePhone(v) !== null, "Telefonu 05XX XXX XX XX biçiminde girin.")
    .transform((v) => (v === null ? null : normalizePhone(v))),
  bio: text(300).transform(emptyToNull),
  github: text(120)
    .transform(emptyToNull)
    .refine((v) => v === null || /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/?$/.test(v), "https://github.com/kullaniciadi biçiminde girin."),
  portfolio: text(200)
    .transform(emptyToNull)
    .refine((v) => v === null || /^https:\/\/[^\s<>"']+$/i.test(v), "https:// ile başlayan geçerli bir bağlantı girin."),
});
export type ProfileInput = z.infer<typeof profileSchema>;

/** Silinen hesabın yerine yazılan kimlik: kişiyle ilişkilendirilemez, e-posta benzersiz kalır. */
export function anonymizedIdentity(userId: string) {
  return { email: `silindi-${userId}@silindi.invalid`, firstName: "Silinmiş", lastName: "Kullanıcı" };
}

export type DeletionContext = {
  isSystemAdmin: boolean;
  /** Yayındaki (süren) etkinliklerdeki roller */
  activeRoles: { eventName: string; role: string }[];
  /** Ödenmemiş (bekleyen ya da onaylı) hakediş sayısı */
  unpaidEarnings: number;
};

/** Hesabın neden şu an silinemeyeceğini açıklar; boş liste = silinebilir. */
export function deletionBlockers(ctx: DeletionContext): string[] {
  const out: string[] = [];
  if (ctx.isSystemAdmin) out.push("Sistem yöneticisi hesabı silinemez; önce yöneticilik başka bir hesaba devredilmeli.");
  if (ctx.activeRoles.length) {
    const names = [...new Set(ctx.activeRoles.map((r) => r.eventName))].join(", ");
    out.push(`Süren bir etkinlikte görevin var (${names}). Etkinlik tamamlanınca ya da organizatör seni etkinlikten çıkarınca silebilirsin.`);
  }
  if (ctx.unpaidEarnings > 0) out.push(`Ödenmemiş ${ctx.unpaidEarnings} hakediş kaydın var; ödeme tamamlanınca silebilirsin.`);
  return out;
}

/** Oturum listesinde gösterilecek kısa cihaz adı ("Chrome · Windows"). */
export function describeUserAgent(ua: string | null | undefined): string {
  if (!ua) return "Bilinmeyen cihaz";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Tarayıcı";
  const os = /Android/.test(ua) ? "Android" : /iPhone|iPad|iOS/.test(ua) ? "iOS" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Bilinmeyen sistem";
  return `${browser} · ${os}`;
}

// ─────────────────────────── Veri saklama ───────────────────────────

export const RETENTION_KEYS = ["transcriptDays", "emailDays", "loginAttemptDays", "sessionDays", "auditDays"] as const;
export type RetentionKey = (typeof RETENTION_KEYS)[number];
export type RetentionPolicy = Record<RetentionKey, number>;

export const RETENTION_META: Record<RetentionKey, { label: string; hint: string; min: number; max: number; default: number }> = {
  transcriptDays: { label: "Transkriptler", hint: "Etkinlik arşivlendikten kaç gün sonra transkript dosyaları silinsin", min: 30, max: 3650, default: 365 },
  emailDays: { label: "Gönderilmiş e-postalar", hint: "Gönderilen e-postaların içeriği kaç gün saklansın", min: 30, max: 1825, default: 180 },
  loginAttemptDays: { label: "Giriş denemeleri", hint: "Giriş denemesi kayıtları (e-posta ve IP) kaç gün saklansın", min: 7, max: 365, default: 90 },
  sessionDays: { label: "Kapanmış oturumlar", hint: "Süresi dolmuş ya da kapatılmış oturum kayıtları kaç gün saklansın", min: 7, max: 365, default: 30 },
  auditDays: { label: "Denetim kayıtları", hint: "Kritik işlem kayıtları kaç gün saklansın", min: 180, max: 3650, default: 730 },
};

export const defaultRetention = (): RetentionPolicy =>
  Object.fromEntries(RETENTION_KEYS.map((k) => [k, RETENTION_META[k].default])) as RetentionPolicy;

/** Veritabanından gelen (güvenilmeyen biçimli) değeri eksikleri varsayılanla tamamlayarak okur. */
export function readRetention(raw: unknown): RetentionPolicy {
  const out = defaultRetention();
  if (raw && typeof raw === "object") {
    for (const k of RETENTION_KEYS) {
      const v = (raw as Record<string, unknown>)[k];
      const m = RETENTION_META[k];
      if (typeof v === "number" && Number.isInteger(v) && v >= m.min && v <= m.max) out[k] = v;
    }
  }
  return out;
}

export function validateRetention(input: Record<string, unknown>): { ok: true; value: RetentionPolicy } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const value = defaultRetention();
  for (const k of RETENTION_KEYS) {
    const m = RETENTION_META[k];
    const n = Number(input[k]);
    if (!Number.isInteger(n) || n < m.min || n > m.max) errors[k] = `${m.min} ile ${m.max} gün arasında bir tam sayı girin.`;
    else value[k] = n;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}

export const cutoff = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);
