import { describe, expect, it } from "vitest";
import {
  anonymizedIdentity, cutoff, defaultRetention, deletionBlockers, describeUserAgent, normalizePhone, profileSchema, readRetention, validateRetention,
} from "@/lib/account-rules";

const base = { firstName: "Arda", lastName: "Yıldız", phone: "", bio: "", github: "", portfolio: "" };

describe("profil doğrulaması", () => {
  it("boş isteğe bağlı alanları null yapar", () => {
    const r = profileSchema.parse(base);
    expect(r).toMatchObject({ phone: null, bio: null, github: null, portfolio: null });
  });
  it("telefonu tek biçime çevirir", () => {
    expect(normalizePhone("0555 123 45 67")).toBe("05551234567");
    expect(normalizePhone("+90 (555) 123-45-67")).toBe("05551234567");
    expect(normalizePhone("905551234567")).toBe("05551234567");
    expect(normalizePhone("5551234567")).toBeNull();
    expect(normalizePhone("0555 abc")).toBeNull();
    expect(profileSchema.parse({ ...base, phone: "0555 123 45 67" }).phone).toBe("05551234567");
  });
  it("kısa adı ve hatalı telefonu reddeder", () => {
    expect(profileSchema.safeParse({ ...base, firstName: "A" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, phone: "123" }).success).toBe(false);
  });
  it("yalnızca https GitHub profil adresini kabul eder", () => {
    expect(profileSchema.safeParse({ ...base, github: "https://github.com/arda-y" }).success).toBe(true);
    expect(profileSchema.safeParse({ ...base, github: "http://github.com/arda" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, github: "https://github.com.evil.io/arda" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, github: "https://github.com/arda/repo" }).success).toBe(false);
  });
  it("betik şemalı portfolyo adresini reddeder", () => {
    expect(profileSchema.safeParse({ ...base, portfolio: "javascript:alert(1)" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, portfolio: 'https://a.io/"><script>' }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, portfolio: "https://arda.dev/oyunlar" }).success).toBe(true);
  });
  it("300 karakteri aşan tanıtımı reddeder", () => {
    expect(profileSchema.safeParse({ ...base, bio: "a".repeat(301) }).success).toBe(false);
  });
});

describe("hesap silme koşulları", () => {
  it("engel yoksa boş liste döner", () => {
    expect(deletionBlockers({ isSystemAdmin: false, activeRoles: [], unpaidEarnings: 0 })).toEqual([]);
  });
  it("yönetici, süren görev ve ödenmemiş hakedişi ayrı ayrı bildirir", () => {
    const b = deletionBlockers({ isSystemAdmin: true, activeRoles: [{ eventName: "Kış Kampı", role: "JURY" }, { eventName: "Kış Kampı", role: "PARTICIPANT" }], unpaidEarnings: 2 });
    expect(b).toHaveLength(3);
    expect(b[1].match(/Kış Kampı/g)).toHaveLength(1);
  });
  it("silinen kimlik kişiyle ilişkilendirilemez ve benzersizdir", () => {
    const a = anonymizedIdentity("abc"), b = anonymizedIdentity("xyz");
    expect(a.email).not.toBe(b.email);
    expect(a.email.endsWith(".invalid")).toBe(true);
    expect(a.firstName + a.lastName).not.toMatch(/abc/);
  });
});

describe("cihaz adı", () => {
  it("yaygın tarayıcıları tanır", () => {
    expect(describeUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36 Edg/130")).toBe("Edge · Windows");
    expect(describeUserAgent("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36")).toBe("Chrome · Android");
    expect(describeUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17 Mobile Safari/604")).toBe("Safari · iOS");
    expect(describeUserAgent(null)).toBe("Bilinmeyen cihaz");
  });
});

describe("veri saklama ayarları", () => {
  it("eksik ve bozuk değerleri varsayılanla tamamlar", () => {
    const d = defaultRetention();
    expect(readRetention(null)).toEqual(d);
    expect(readRetention({ transcriptDays: 90, emailDays: "x", auditDays: 1 })).toEqual({ ...d, transcriptDays: 90 });
  });
  it("sınır dışı değeri alan bazında reddeder", () => {
    const r = validateRetention({ ...defaultRetention(), auditDays: 10, loginAttemptDays: 1.5 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(Object.keys(r.errors).sort()).toEqual(["auditDays", "loginAttemptDays"]);
  });
  it("geçerli değerleri sayıya çevirir", () => {
    const r = validateRetention({ transcriptDays: "400", emailDays: "60", loginAttemptDays: "30", sessionDays: "14", auditDays: "365" });
    expect(r).toEqual({ ok: true, value: { transcriptDays: 400, emailDays: 60, loginAttemptDays: 30, sessionDays: 14, auditDays: 365 } });
  });
  it("kesim tarihini gün olarak hesaplar", () => {
    expect(cutoff(new Date("2027-03-11T00:00:00Z"), 10).toISOString()).toBe("2027-03-01T00:00:00.000Z");
  });
});
