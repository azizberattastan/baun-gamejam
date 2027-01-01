/**
 * Uçtan uca: ziyaretçi, öğrenci ve organizatör yolculukları gerçek tarayıcıda.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Browser, BrowserContext, Page } from "playwright-core";
import { BASE, fetchIn, launch, login, newContext, openForm, overflowX, see } from "./support";

let browser: Browser;
beforeAll(async () => {
  browser = await launch();
});
afterAll(async () => {
  await browser?.close();
});

describe("ziyaretçi", () => {
  let ctx: BrowserContext, page: Page;
  beforeAll(async () => {
    ctx = await newContext(browser);
    page = await ctx.newPage();
  });
  afterAll(() => ctx.close());

  it("ana sayfa açılır; güvenlik başlıkları gönderilir", async () => {
    const res = await page.goto("/");
    expect(res!.status()).toBe(200);
    const h = res!.headers();
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["x-powered-by"]).toBeUndefined();
    await expect.poll(() => page.getByRole("heading", { level: 1 }).innerText()).toContain("oyun başlasın");
    await see(page.getByRole("heading", { name: "Şeref kürsüsü" }));
  });

  it("etkinlik sayfasından başvuruya giden ziyaretçi girişe yönlendirilir ve dönüş adresi korunur", async () => {
    await page.goto("/etkinlikler/baun-game-jam-2027");
    await page.getByRole("link", { name: "Başvuru formuna git" }).click();
    await page.waitForURL(/\/giris\?next=/);
    expect(decodeURIComponent(page.url())).toContain("next=/etkinlikler/baun-game-jam-2027/basvuru");
  });

  it("açıklanmamış yarışma teması sayfada yer almaz (önbellekli sayfada da)", async () => {
    // İki kez açılır: ikinci istek veri önbelleğinden gelir; tema yine kilitli görünmelidir.
    for (let i = 0; i < 2; i++) {
      await page.goto("/etkinlikler/baun-game-jam-2027");
      await see(page.getByText("??? ???"));
      expect(await page.getByText(/tarihinde açıklandı/).count()).toBe(0);
    }
    // Arşivlenmiş etkinlikte tema açıklanmıştır.
    await page.goto("/etkinlikler/baun-game-jam-2025");
    await see(page.getByText(/tarihinde açıklandı/));
  });

  it("arşiv araması sunucuda süzer", async () => {
    await page.goto("/arsiv?q=Tek%20Tuş");
    await see(page.getByRole("heading", { name: "BAÜN Game Jam 2025" }));
    await page.goto("/arsiv?q=boyle-bir-etkinlik-yok");
    await see(page.getByText("Eşleşen arşiv kaydı yok"));
  });

  it("arşiv kaydı eğitim programını, takımları ve sayıları gösterir; kişisel veri göstermez", async () => {
    await page.goto("/etkinlikler/baun-game-jam-2025");
    for (const name of ["Eğitim programı", "Takımlar", "Sayılarla etkinlik"]) await see(page.getByRole("heading", { name }));
    const text = await page.locator("main").innerText();
    expect(text).not.toMatch(/@ogr\.balikesir\.edu\.tr/);
    expect(text).not.toMatch(/\b2099\d{6,}\b/); // sentetik öğrenci numarası biçimi
  });

  it("olmayan sayfa 404 döner ve oyun temalı hata ekranını gösterir", async () => {
    const res = await page.goto("/boyle-bir-sayfa-yok");
    expect(res!.status()).toBe(404);
    await see(page.getByRole("heading", { name: "GAME OVER" }));
  });

  it("giriş yapmamış ziyaretçi özel dosya ve rapor uçlarına ulaşamaz", async () => {
    await page.goto("/");
    for (const url of ["/api/files/cmxxxxxxxxxxxxxxxxxxxxxxx", "/api/export/report?rapor=karsilastirma&bicim=csv", "/api/export/applications?etkinlik=x", "/api/certificates/preview?tur=PARTICIPANT"]) {
      expect((await fetchIn(page, url)).status, url).toBe(404);
    }
    // Oturum çerezi olmayan istek sayfa işlenmeden GERÇEK bir HTTP yönlendirmesi alır; dönüş adresi korunur.
    const raw = await ctx.request.get("/panel/butce?sekme=envanter", { maxRedirects: 0 });
    expect(raw.status()).toBe(307);
    expect(decodeURIComponent(raw.headers()["location"])).toContain("/giris?next=/panel/butce?sekme=envanter");
    await page.goto("/panel/butce");
    expect(new URL(page.url()).pathname).toBe("/giris");
  });

  it("yayınlanmış HTML5 oyun yalıtılmış çerçevede sunulur", async () => {
    await page.goto("/oyunlar");
    await page.locator('a[href^="/oyunlar/"]').first().click();
    await page.waitForURL(/\/oyunlar\/.+/);
    await see(page.getByRole("heading", { level: 1 }));
    const play = page.getByRole("button", { name: /oyna/i }).first();
    if (await play.count()) await play.click();
    const frame = page.locator("iframe").first();
    await frame.waitFor({ state: "attached", timeout: 8000 }).catch(() => {});
    if (await frame.count()) {
      const sandbox = (await frame.getAttribute("sandbox")) ?? "";
      expect(sandbox).toContain("allow-scripts");
      expect(sandbox).not.toContain("allow-same-origin");
      const src = await frame.getAttribute("src");
      const res = await ctx.request.get(src!.startsWith("http") ? src! : `${BASE}${src}`);
      expect(res.headers()["content-security-policy"]).toContain("sandbox");
    }
  });
});

describe("öğrenci", () => {
  let ctx: BrowserContext, page: Page;
  beforeAll(async () => {
    ctx = await newContext(browser);
    page = await ctx.newPage();
  });
  afterAll(() => ctx.close());

  it("yanlış şifre genel bir hata verir (hesap var/yok ayrımı yapılmaz)", async () => {
    await openForm(page, "/giris");
    // Her koşuda farklı adres: e-posta başına başarısız giriş sınırı (15 dakikada 5) testi kilitlemesin.
    await page.locator('input[name="email"]').fill(`olmayan.${Date.now()}@ogr.balikesir.edu.tr`);
    await page.locator('input[name="password"]').fill("Yanlis-Sifre-12345");
    await page.getByRole("button", { name: "Giriş yap" }).click();
    await see(page.getByText("E-posta veya şifre hatalı."));
    expect(page.url()).toContain("/giris");
  });

  it("giriş yapar; panelde görev günlüğünü görür", async () => {
    await login(page, "student");
    expect(new URL(page.url()).pathname).toBe("/panel");
    await see(page.getByRole("heading", { name: "Görev günlüğü" }));
    await see(page.getByText("E-postanı doğrula"));
    const cookies = await ctx.cookies();
    const session = cookies.find((c) => c.name === "gj_session")!;
    expect(session.httpOnly).toBe(true);
    expect(session.sameSite).toBe("Lax");
  });

  it("profilini günceller ve değer kalıcıdır", async () => {
    const bio = `E2E ${Date.now()} — piksel art ve bulmaca oyunları.`;
    await openForm(page, "/panel/hesap");
    await page.getByLabel("Kısa tanıtım").fill(bio);
    await page.getByRole("button", { name: "Profili kaydet" }).click();
    await see(page.getByText("Profilin güncellendi."));
    await page.reload();
    expect(await page.getByLabel("Kısa tanıtım").inputValue()).toBe(bio);
  });

  it("geçersiz profil girdisi alan bazında hata gösterir ve kaydedilmez", async () => {
    await openForm(page, "/panel/hesap");
    await page.getByLabel("GitHub").fill("http://evil.example/arda");
    await page.getByRole("button", { name: "Profili kaydet" }).click();
    await see(page.getByText("https://github.com/kullaniciadi biçiminde girin."));
    await page.reload();
    expect(await page.getByLabel("GitHub").inputValue()).not.toContain("evil");
  });

  it("yönetim sayfalarına ve başkasının verisine erişemez", async () => {
    // Yönetici sayfası: gerçek 404 döner, "bulunamadı" ekranı gösterilir (sayfanın varlığı da söylenmez).
    const users = await page.goto("/panel/kullanicilar");
    expect(users!.status()).toBe(404);
    await see(page.getByRole("heading", { name: "GAME OVER" }));
    expect(await page.getByRole("button", { name: "Pasifleştir" }).count()).toBe(0);
    expect(await page.getByRole("heading", { name: "Kullanıcılar" }).count()).toBe(0);
    await page.goto("/panel/butce");
    await see(page.getByText("Bu sayfaya erişimin yok"));
    await page.goto("/panel/raporlar");
    await see(page.getByText("Bu sayfaya erişimin yok"));
    expect((await fetchIn(page, "/api/export/report?rapor=karsilastirma&bicim=csv")).status).toBe(404);
    expect((await fetchIn(page, "/api/files/cmxxxxxxxxxxxxxxxxxxxxxxx")).status).toBe(404);
  });

  it("çıkış yapınca oturum çerezi geçersiz olur", async () => {
    await page.goto("/panel");
    const before = (await ctx.cookies()).find((c) => c.name === "gj_session")!.value;
    await page.getByRole("button", { name: /Çıkış/ }).first().click();
    await page.waitForURL((u) => !u.pathname.startsWith("/panel"));
    await page.goto("/panel/hesap");
    expect(new URL(page.url()).pathname).toBe("/giris");
    // Eski çerez elle geri konsa bile sunucuda iptal edilmiştir: panele girilemez.
    await ctx.addCookies([{ name: "gj_session", value: before, url: BASE }]);
    await page.goto("/panel/hesap");
    await page.waitForURL((u) => u.pathname === "/giris", { timeout: 30_000 });
  });
});

describe("öğrenci — mobil", () => {
  it("başvuru formu ve panel 375 piksel genişlikte yatay taşma yapmaz", async () => {
    const ctx = await newContext(browser, { mobile: true });
    const page = await ctx.newPage();
    await login(page, "student", "/etkinlikler/baun-game-jam-2027/basvuru");
    expect(new URL(page.url()).pathname).toBe("/etkinlikler/baun-game-jam-2027/basvuru");
    expect(await overflowX(page)).toBeLessThanOrEqual(1);
    await page.locator('input[type="file"]').first().waitFor({ state: "attached", timeout: 30_000 });
    await page.goto("/panel");
    expect(await overflowX(page)).toBeLessThanOrEqual(1);
    await page.goto("/");
    expect(await overflowX(page)).toBeLessThanOrEqual(1);
    await ctx.close();
  });
});

describe("organizatör", () => {
  let ctx: BrowserContext, page: Page;
  beforeAll(async () => {
    ctx = await newContext(browser);
    page = await ctx.newPage();
    await login(page, "organizer", "/panel/raporlar");
  });
  afterAll(() => ctx.close());

  it("raporları görür; süzgeç sayıları değiştirir", async () => {
    await see(page.getByRole("heading", { name: "Raporlar" }));
    await page.getByRole("navigation", { name: "Etkinlik seçimi" }).getByRole("link", { name: "BAÜN Game Jam 2027" }).click();
    await page.waitForURL(/etkinlik=/);
    const total = async () => {
      const tile = page.locator("p", { hasText: /^Toplam başvuru$/ }).first();
      await tile.waitFor({ state: "visible", timeout: 30_000 });
      return tile.locator("xpath=following-sibling::p[1]").innerText();
    };
    const all = Number(await total());
    expect(all).toBeGreaterThan(5);
    await page.getByLabel("Kategori").selectOption("DESIGNER");
    await page.getByRole("button", { name: "Uygula" }).click();
    await page.waitForURL(/kategori=DESIGNER/);
    const designers = Number(await total());
    expect(designers).toBeGreaterThan(0);
    expect(designers).toBeLessThan(all);
  });

  it("raporu CSV, Excel ve PDF olarak indirir", async () => {
    const eventId = new URL(page.url()).searchParams.get("etkinlik")!;
    const csv = await fetchIn(page, `/api/export/report?etkinlik=${eventId}&rapor=basvuru&bicim=csv`);
    expect(csv.status).toBe(200);
    expect(csv.type).toContain("text/csv");
    expect(csv.cache).toContain("no-store");
    expect(csv.head).toContain("Toplam başvuru");
    const xlsx = await fetchIn(page, `/api/export/report?etkinlik=${eventId}&rapor=tam&bicim=xlsx`);
    expect(xlsx.type).toContain("spreadsheetml");
    expect(xlsx.head.startsWith("PK")).toBe(true);
    const pdf = await fetchIn(page, `/api/export/report?etkinlik=${eventId}&rapor=maliyet&bicim=pdf`);
    expect(pdf.head.startsWith("%PDF-")).toBe(true);
    expect(pdf.disposition).toContain("attachment");
    // geçersiz rapor anahtarı ve başka biçim reddedilir
    expect((await fetchIn(page, `/api/export/report?etkinlik=${eventId}&rapor=gizli&bicim=csv`)).status).toBe(404);
    expect((await fetchIn(page, `/api/export/report?etkinlik=${eventId}&rapor=basvuru&bicim=exe`)).status).toBe(404);
  });

  it("bütçe panosu özet ve grafiklerle açılır; yıllar arası karşılaştırma tablosu dolu", async () => {
    await page.goto("/panel/butce");
    const link = page.getByRole("navigation", { name: "Etkinlik seçimi" }).getByRole("link", { name: "BAÜN Game Jam 2025" });
    await see(link);
    await page.goto((await link.getAttribute("href"))!);
    await see(page.getByText("Kasa (gelir − gider)"));
    await see(page.getByRole("heading", { name: "Giderler: planlanan ve gerçekleşen" }));
    await page.goto("/panel/raporlar?sekme=karsilastirma");
    const table = page.locator("table", { has: page.locator("caption", { hasText: "Yıllar arası karşılaştırma" }) });
    await table.first().waitFor({ state: "attached", timeout: 30_000 });
    const rows = await table.first().locator("tbody tr").count();
    expect(rows).toBeGreaterThanOrEqual(3);
  });

  it("sistem yöneticisine ait kullanıcı yönetimi sayfasını göremez; başka etkinliğin kimliğiyle ayar sayfası açılmaz", async () => {
    const res = await page.goto("/panel/kullanicilar");
    expect(res!.status()).toBe(404);
    expect((await page.goto("/panel/etkinlikler/boyle-bir-etkinlik-yok"))!.status()).toBe(404);
    await page.goto("/panel/kullanicilar");
    await see(page.getByRole("heading", { name: "GAME OVER" }));
    expect(await page.getByRole("button", { name: "Pasifleştir" }).count()).toBe(0);
  });
});

describe("organizatör — kayıt ve önbellek", () => {
  it("etkinlik ayarı kaydedilir, başarı mesajı görünür ve değişiklik herkese açık sayfaya hemen yansır", async () => {
    const orgCtx = await newContext(browser), visitorCtx = await newContext(browser);
    const org = await orgCtx.newPage(), visitor = await visitorCtx.newPage();
    // Ziyaretçi sayfayı açar: herkese açık veri önbelleğe girer.
    await visitor.goto("/etkinlikler/baun-game-jam-2027");
    await see(visitor.getByRole("heading", { level: 1 }));
    await login(org, "organizer", "/panel/etkinlikler");
    await org.locator('a[href^="/panel/etkinlikler/"]', { hasText: "BAÜN Game Jam 2027" }).first().click();
    await org.waitForURL(/\/panel\/etkinlikler\/.+/);
    await org.waitForLoadState("networkidle");
    const field = org.locator('#genel input[name="tagline"]');
    const original = await field.inputValue();
    const changed = `E2E slogan ${Date.now()}`;
    const save = async (value: string) => {
      await field.fill(value);
      await org.locator("#genel").getByRole("button", { name: "Kaydet" }).click();
      // İşlem tamamlanır: düğme bekleme durumundan çıkar ve mesaj görünür.
      await see(org.locator("#genel").getByText("Genel bilgiler kaydedildi."));
      await see(org.locator("#genel").getByRole("button", { name: "Kaydet" }));
    };
    try {
      await save(changed);
      await visitor.goto("/etkinlikler/baun-game-jam-2027");
      await see(visitor.getByText(changed));
      await visitor.goto("/");
      await see(visitor.getByText(changed));
    } finally {
      await org.reload();
      await org.waitForLoadState("networkidle");
      await save(original);
      await orgCtx.close();
      await visitorCtx.close();
    }
  });
});
