import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CERTIFICATE_KINDS, CERTIFICATE_META, certificateNumber, composeCertificate, dateRange, defaultTemplate, ineligibleReason, normalizeNumber, readableOnWhite, trNumber,
  validateCertificateTemplate, type CertificateTemplateData,
} from "@/lib/certificate-rules";
import { renderTemplate } from "@/lib/notify-rules";

const number = () => certificateNumber(2027, randomBytes(11));

describe("belge numarası", () => {
  it("biçim: BGJ + yıl + 12 simge; karıştırılan harfler kullanılmaz", () => {
    for (let i = 0; i < 200; i++) expect(number()).toMatch(/^BGJ27-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(certificateNumber(2005, new Uint8Array(11))).toMatch(/^BGJ05-0000-0000-000/);
  });
  it("numaralar rastgeledir, çakışmaz", () => {
    expect(new Set(Array.from({ length: 5000 }, number)).size).toBe(5000);
  });
  it("elle yazım farkları düzeltilir: küçük harf, boşluk, tiresiz, O/0 ve I/L/1", () => {
    const n = certificateNumber(2027, new Uint8Array([0, 1, 10, 0, 1, 20, 5, 0, 1, 7, 3]));
    expect(normalizeNumber(n)).toBe(n);
    expect(normalizeNumber(` ${n.toLowerCase()} `)).toBe(n);
    expect(normalizeNumber(n.replace(/-/g, ""))).toBe(n);
    const body = n.slice(5);
    expect(normalizeNumber("BGJ27" + body.replace(/0/g, "O").replace(/1/g, "l"))).toBe(n);
    expect(normalizeNumber("bgj27" + body.replace(/1/g, "ı"))).toBe(n); // Türkçe klavye
  });
  it("tek simge hatasının tamamı yakalanır", () => {
    const n = number();
    const chars = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    for (const i of [6, 7, 8, 9, 11, 12, 13, 14, 16, 17, 18, 19]) for (const c of chars) if (c !== n[i]) expect(normalizeNumber(n.slice(0, i) + c + n.slice(i + 1))).toBeNull();
  });
  it("geçersiz girdiler reddedilir", () => {
    for (const bad of ["", "BGJ27", "BGJ27-0000-0000", "XYZ27-0000-0000-0000", "BGJ27-UUUU-UUUU-UUUU", "' OR 1=1 --", "x".repeat(500), "../../etc/passwd"]) expect(normalizeNumber(bad), bad).toBeNull();
  });
});

describe("şablon doğrulama", () => {
  const t = (over: Partial<CertificateTemplateData> = {}) => ({ ...defaultTemplate("PARTICIPANT"), ...over });
  it("her türün varsayılan şablonu geçerlidir ve örnek verisi tamdır", () => {
    for (const k of CERTIFICATE_KINDS) {
      expect(validateCertificateTemplate(k, defaultTemplate(k)), k).toBeNull();
      const m = CERTIFICATE_META[k];
      expect(renderTemplate(`${m.title} ${m.body}`, m.sample), k).not.toMatch(/\{\{/);
      expect(Object.keys(m.sample).sort(), k).toEqual(Object.keys(m.variables).sort());
    }
  });
  it("türe ait olmayan ya da bilinmeyen değişken reddedilir", () => {
    expect(validateCertificateTemplate("PARTICIPANT", t({ body: "{{etkinlik}} etkinliğinde {{odul}} kazandı." }))).toMatch(/bilinmeyen değişken: \{\{odul\}\}/);
    expect(validateCertificateTemplate("AWARD", t({ title: "{{sifre}} belgesi" }))).toMatch(/bilinmeyen değişken/);
    expect(validateCertificateTemplate("PARTICIPANT", t({ body: "{{etkinlik} etkinliğine katılmıştır, teşekkürler." }))).toMatch(/Hatalı yer tutucu/);
  });
  it("sınırlar", () => {
    expect(validateCertificateTemplate("PARTICIPANT", t({ title: "a" }))).toMatch(/3 ile 80/);
    expect(validateCertificateTemplate("PARTICIPANT", t({ title: "Katılım\nBelgesi" }))).toMatch(/tek satır/);
    expect(validateCertificateTemplate("PARTICIPANT", t({ body: "x".repeat(601) }))).toMatch(/20 ile 600/);
    expect(validateCertificateTemplate("PARTICIPANT", t({ minAttendance: 101 }))).toMatch(/0 ile 100/);
    expect(validateCertificateTemplate("PARTICIPANT", t({ minAttendance: 0 }))).toBeNull();
    expect(validateCertificateTemplate("JURY", { ...defaultTemplate("JURY"), minCount: 0 })).toMatch(/1 ile 100/);
    expect(validateCertificateTemplate("PARTICIPANT", t({ signer1Title: "Dekan" }))).toMatch(/adı da yazılmalı/);
  });
});

describe("belge koşulları", () => {
  const p = (over: Partial<CertificateTemplateData> = {}) => ({ ...defaultTemplate("PARTICIPANT"), ...over });
  it("katılım belgesi: süre, devam eşiği ve teslim koşulu", () => {
    expect(ineligibleReason("PARTICIPANT", p(), 80, { timeReached: false, attendance: 100 })).toMatch(/henüz bitmedi/);
    expect(ineligibleReason("PARTICIPANT", p(), 80, { timeReached: true, attendance: 79.9 })).toBe("Devam oranı %79,9; en az %80 gerekiyor.");
    expect(ineligibleReason("PARTICIPANT", p(), 80, { timeReached: true, attendance: 80 })).toBeNull();
    expect(ineligibleReason("PARTICIPANT", p({ minAttendance: 60 }), 80, { timeReached: true, attendance: 65 })).toBeNull(); // şablon eşiği önceliklidir
    expect(ineligibleReason("PARTICIPANT", p({ minAttendance: 0 }), 80, { timeReached: true, attendance: 0 })).toBeNull(); // 0, "belirtilmedi" değildir
    expect(ineligibleReason("PARTICIPANT", p({ requireSubmission: true }), 80, { timeReached: true, attendance: 95, submitted: false })).toMatch(/teslim etmedi/);
    expect(ineligibleReason("PARTICIPANT", p({ requireSubmission: true }), 80, { timeReached: true, attendance: 95, submitted: true })).toBeNull();
  });
  it("eğitmen ve jüri: en az sayı koşulu", () => {
    const t = { ...defaultTemplate("INSTRUCTOR"), minCount: 2 };
    expect(ineligibleReason("INSTRUCTOR", t, 80, { timeReached: true, count: 1 })).toMatch(/1 eğitimde görev aldı; en az 2/);
    expect(ineligibleReason("INSTRUCTOR", t, 80, { timeReached: true, count: 2 })).toBeNull();
    expect(ineligibleReason("JURY", defaultTemplate("JURY"), 80, { timeReached: true, count: 0 })).toMatch(/0 onaylı değerlendirmesi/);
  });
  it("ödül belgesi sonuçlar açıklanmadan verilemez; kapalı tür hiç verilemez", () => {
    expect(ineligibleReason("AWARD", defaultTemplate("AWARD"), 80, { timeReached: false })).toMatch(/açıklanmadı/);
    expect(ineligibleReason("AWARD", defaultTemplate("AWARD"), 80, { timeReached: true })).toBeNull();
    expect(ineligibleReason("AWARD", { ...defaultTemplate("AWARD"), enabled: false }, 80, { timeReached: true })).toMatch(/kapalı/);
  });
});

describe("belge içeriği", () => {
  it("metin ve tasarım birleştirilir; değerin içindeki yer tutucu işlenmez", () => {
    const c = composeCertificate({ ...defaultTemplate("AWARD"), signer1Name: "Ayşe Yılmaz", signer1Title: "Koordinatör" }, { primaryColor: "#f97316", accentColor: "#ec4899" }, { etkinlik: "Jam", takim: "{{oyun}}", oyun: "Fener", odul: "Birincilik" });
    expect(c.body).toBe("Jam yarışmasında {{oyun}} takımıyla geliştirdiği “Fener” oyunuyla “Birincilik” ödülünü kazanmıştır. Başarısından dolayı kutlarız.");
    expect(c.style).toEqual({ design: "arcade", primary: "#f97316", accent: "#ec4899", signers: [{ name: "Ayşe Yılmaz", title: "Koordinatör" }] });
  });
  it("tema yoksa ya da rengi bozuksa varsayılan renkler kullanılır", () => {
    expect(composeCertificate(defaultTemplate("JURY"), null, {}).style.primary).toBe("#7c3aed");
    expect(composeCertificate(defaultTemplate("JURY"), { primaryColor: "red", accentColor: "x" }, {}).style).toMatchObject({ primary: "#7c3aed", accent: "#22d3ee" });
  });
  it("tarih aralığı ve sayı biçimi", () => {
    const d = (s: string) => new Date(`${s}T12:00:00+03:00`);
    expect(dateRange(d("2027-02-03"), d("2027-02-15"))).toBe("3 – 15 Şubat 2027");
    expect(dateRange(d("2027-01-24"), d("2027-02-15"))).toBe("24 Ocak – 15 Şubat 2027");
    expect(dateRange(d("2026-12-28"), d("2027-01-03"))).toBe("28 Aralık 2026 – 3 Ocak 2027");
    expect(dateRange(d("2027-02-03"), d("2027-02-03"))).toBe("3 Şubat 2027");
    expect([trNumber(92.5), trNumber(100), trNumber(33.333)]).toEqual(["92,5", "100", "33,3"]);
  });
  it("açık tema rengi kâğıtta okunur hâle getirilir, koyu renk değişmez", () => {
    expect(readableOnWhite("#1e3a8a")).toBe("#1e3a8a");
    expect(readableOnWhite("#facc15")).not.toBe("#facc15");
    expect(readableOnWhite("#ffffff")).toMatch(/^#[0-9a-f]{6}$/);
  });
});
