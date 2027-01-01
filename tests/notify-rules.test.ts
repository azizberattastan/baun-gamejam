import { describe, expect, it } from "vitest";
import { EMAIL_TEMPLATES, templateDef } from "@/lib/email-templates";
import {
  announcementState, audienceMatches, audienceText, cleanSubject, isInternalPath, normalizeAudience, reminderDue, reminderKey, renderTemplate,
  resolvePublishAt, templateVariables, validateReminderHours, validateTemplate,
} from "@/lib/notify-rules";

const T = (h: number) => new Date(Date.UTC(2030, 0, 1, h));

describe("hedef kitle", () => {
  it("geçerli anahtarlar kabul edilir, tekrarlar atılır", () => {
    expect(normalizeAudience(["JURY", "PARTICIPANT", "JURY"])).toEqual({ ok: true, audience: ["JURY", "PARTICIPANT"] });
    expect(normalizeAudience([])).toEqual({ ok: true, audience: [] });
  });
  it("bilinmeyen anahtar reddedilir", () => {
    expect(normalizeAudience(["JURY", "ADMIN"])).toMatchObject({ ok: false });
    expect(normalizeAudience(["jury"])).toMatchObject({ ok: false });
  });
  it("rol bazlı duyuru yalnızca o role görünür", () => {
    expect(audienceMatches(["JURY"], ["JURY"])).toBe(true);
    expect(audienceMatches(["JURY"], ["PARTICIPANT"])).toBe(false);
    expect(audienceMatches(["JURY", "INSTRUCTOR"], ["INSTRUCTOR", "PARTICIPANT"])).toBe(true);
    expect(audienceMatches(["APPLICANT"], ["PARTICIPANT"])).toBe(false);
  });
  it("boş hedef kitle etkinlikle ilişkili herkese görünür; ilişkisi olmayan hiçbir duyuruyu göremez", () => {
    expect(audienceMatches([], ["APPLICANT"])).toBe(true);
    expect(audienceMatches([], [])).toBe(false);
    expect(audienceMatches(["PARTICIPANT"], [])).toBe(false);
  });
  it("hedef kitle metni", () => {
    expect(audienceText([])).toBe("Etkinlikteki herkes");
    expect(audienceText(["JURY", "PARTICIPANT"])).toBe("Jüri, Katılımcılar");
  });
});

describe("planlanmış yayın", () => {
  it("durum: taslak → planlandı → yayında", () => {
    expect(announcementState({ publishAt: null }, T(10))).toBe("draft");
    expect(announcementState({ publishAt: T(12) }, T(10))).toBe("scheduled");
    expect(announcementState({ publishAt: T(12) }, T(12))).toBe("published");
    expect(announcementState({ publishAt: T(9) }, T(10))).toBe("published");
  });
  it("yayın zamanının belirlenmesi", () => {
    expect(resolvePublishAt("draft", T(12), T(10))).toEqual({ ok: true, publishAt: null });
    expect(resolvePublishAt("now", null, T(10))).toEqual({ ok: true, publishAt: T(10) });
    expect(resolvePublishAt("schedule", T(12), T(10))).toEqual({ ok: true, publishAt: T(12) });
  });
  it("geçmişe ya da tarihsiz planlama reddedilir", () => {
    expect(resolvePublishAt("schedule", T(9), T(10))).toMatchObject({ ok: false, error: expect.stringMatching(/gelecekte/) });
    expect(resolvePublishAt("schedule", T(10), T(10))).toMatchObject({ ok: false });
    expect(resolvePublishAt("schedule", null, T(10))).toMatchObject({ ok: false, error: expect.stringMatching(/tarih ve saat/) });
  });
});

describe("bildirim bağlantısı", () => {
  it("yalnızca site içi yol kabul edilir", () => {
    expect(isInternalPath("/panel/duyurular")).toBe(true);
    expect(isInternalPath("/etkinlikler/x/sonuclar#oduller")).toBe(true);
    for (const bad of ["https://kotu.example", "//kotu.example", "javascript:alert(1)", "panel", "/\\kotu.example", "/a b", ""]) expect(isInternalPath(bad), bad).toBe(false);
  });
});

describe("hatırlatma zamanlaması", () => {
  it("hedeften N saat önce başlar, hedef an geçince biter", () => {
    expect(reminderDue(T(20), 6, T(13))).toBe(false); // henüz erken
    expect(reminderDue(T(20), 6, T(14))).toBe(true); // tam eşik
    expect(reminderDue(T(20), 6, T(19))).toBe(true);
    expect(reminderDue(T(20), 6, T(20))).toBe(false); // süre doldu
    expect(reminderDue(T(20), 6, T(21))).toBe(false);
  });
  it("hedef tarih yoksa hatırlatma yoktur", () => {
    expect(reminderDue(null, 24, T(10))).toBe(false);
  });
  it("süre sınırları", () => {
    expect(validateReminderHours(24)).toBeNull();
    expect(validateReminderHours(1)).toBeNull();
    for (const bad of [0, -3, 1.5, 337, Number.NaN]) expect(validateReminderHours(bad), String(bad)).toMatch(/1 ile 336/);
  });
  it("mükerrer anahtarı hedef tarihi içerir: tarih değişirse yeniden hatırlatılır", () => {
    const a = reminderKey("SUBMISSION_DEADLINE", "ev1", T(18));
    expect(reminderKey("SUBMISSION_DEADLINE", "ev1", T(18))).toBe(a);
    expect(reminderKey("SUBMISSION_DEADLINE", "ev1", T(20))).not.toBe(a); // süre uzatıldı
    expect(reminderKey("SUBMISSION_DEADLINE", "ev2", T(18))).not.toBe(a);
    expect(reminderKey("JURY_PENDING", "ev1", T(18))).not.toBe(a);
  });
});

describe("e-posta şablonları", () => {
  const shape = { variables: { ad: "Ad", link: "Bağlantı", etkinlik: "Etkinlik" }, required: ["link"] };
  it("yer tutucular doldurulur; boşluklu yazım da çalışır", () => {
    expect(renderTemplate("Merhaba {{ad}}, {{ etkinlik }} başlıyor: {{link}}", { ad: "Ece", etkinlik: "Jam", link: "https://x" })).toBe("Merhaba Ece, Jam başlıyor: https://x");
  });
  it("değerin içindeki yer tutucu yeniden işlenmez (şablon enjeksiyonu yok)", () => {
    expect(renderTemplate("Merhaba {{ad}} — {{link}}", { ad: "{{link}}", link: "GİZLİ" })).toBe("Merhaba {{link}} — GİZLİ");
  });
  it("verilmeyen değişken olduğu gibi kalır", () => {
    expect(renderTemplate("{{ad}} {{soyad}}", { ad: "Ece" })).toBe("Ece {{soyad}}");
  });
  it("değişken listesi", () => {
    expect(templateVariables("{{ad}} {{link}} {{ad}}")).toEqual(["ad", "link"]);
  });
  it("konu tek satıra indirgenir (başlık enjeksiyonu)", () => {
    expect(cleanSubject("Duyuru\r\nBcc: kotu@example.com")).toBe("Duyuru Bcc: kotu@example.com");
  });
  it("geçerli şablon kabul edilir", () => {
    expect(validateTemplate(shape, "{{etkinlik}} daveti", "Merhaba {{ad}},\nBağlantın: {{link}}")).toBeNull();
  });
  it("bilinmeyen değişken reddedilir", () => {
    expect(validateTemplate(shape, "Konu başlığı", "Merhaba {{ad}} {{sifre}} {{link}}")).toMatch(/Bilinmeyen değişken: \{\{sifre\}\}/);
    expect(validateTemplate(shape, "Merhaba {{parola}}", "Bağlantın: {{link}}")).toMatch(/Bilinmeyen değişken/);
  });
  it("zorunlu değişken metinden çıkarılamaz (ör. doğrulama bağlantısı)", () => {
    expect(validateTemplate(shape, "Konu başlığı", "Merhaba {{ad}}, hoş geldin.")).toMatch(/Zorunlu değişken metinde yok: \{\{link\}\}/);
    expect(validateTemplate(shape, "Bağlantı {{link}}", "Merhaba {{ad}}, hoş geldin.")).toMatch(/Zorunlu/); // yalnızca konuda olması yetmez
  });
  it("boş, çok uzun ya da çok satırlı konu reddedilir", () => {
    expect(validateTemplate(shape, "", "Bağlantın: {{link}}")).toMatch(/Konu en az/);
    expect(validateTemplate(shape, "a\nb konu", "Bağlantın: {{link}}")).toMatch(/tek satır/);
    expect(validateTemplate(shape, "x".repeat(151), "Bağlantın: {{link}}")).toMatch(/150/);
    expect(validateTemplate(shape, "Konu başlığı", "kısa")).toMatch(/Metin en az/);
    expect(validateTemplate(shape, "Konu başlığı", "{{link}} " + "x".repeat(5000))).toMatch(/5000/);
  });
  it("yarım yazılmış yer tutucu reddedilir", () => {
    expect(validateTemplate(shape, "Konu başlığı", "Merhaba {{ad}, bağlantın {{link}}")).toMatch(/Hatalı yer tutucu/);
  });
});

describe("varsayılan şablonlar", () => {
  it("her varsayılan şablon kendi kurallarından geçer ve örnek verisi tamdır", () => {
    for (const t of EMAIL_TEMPLATES) {
      expect(validateTemplate(t, t.subject, t.body), t.key).toBeNull();
      const rendered = renderTemplate(`${t.subject}\n${t.body}`, t.sample);
      expect(rendered, t.key).not.toMatch(/\{\{/);
    }
  });
  it("anahtarlar benzersizdir; hesap şablonları bağlantıyı zorunlu tutar", () => {
    expect(new Set(EMAIL_TEMPLATES.map((t) => t.key)).size).toBe(EMAIL_TEMPLATES.length);
    for (const key of ["email_verify", "password_reset", "activation"]) expect(templateDef(key)?.required, key).toContain("link");
    expect(templateDef("yok")).toBeUndefined();
  });
});
