import { chromium, type Browser, type BrowserContext, type Locator, type Page } from "playwright-core";

try {
  process.loadEnvFile(".env");
} catch {
  /* .env yoksa ortam değişkenleri kullanılır */
}

export const BASE = (process.env.E2E_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
/** Demo hesapların ortak şifresi yalnızca ortamdan okunur; koda ve çıktıya yazılmaz. */
const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "";
export const ACCOUNTS = {
  student: "ogrenci@ogr.balikesir.edu.tr",
  organizer: "organizator@balikesir.edu.tr",
  admin: "admin@balikesir.edu.tr",
  jury: "juri@balikesir.edu.tr",
} as const;

export async function launch(): Promise<Browser> {
  if (!PASSWORD) throw new Error("SEED_DEMO_PASSWORD tanımlı değil (.env). Önce npm run db:seed ile demo hesapları oluşturun.");
  let lastError: unknown;
  for (const channel of ["msedge", "chrome"] as const) {
    try {
      return await chromium.launch({ channel, headless: true });
    } catch (e) {
      lastError = e;
    }
  }
  throw new Error(`Edge ya da Chrome bulunamadı: ${String(lastError).slice(0, 200)}`);
}

export async function newContext(browser: Browser, opts: { mobile?: boolean } = {}): Promise<BrowserContext> {
  return browser.newContext({
    baseURL: BASE, locale: "tr-TR", timezoneId: "Europe/Istanbul",
    viewport: opts.mobile ? { width: 375, height: 812 } : { width: 1366, height: 900 },
    ...(opts.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
}

export async function login(page: Page, who: keyof typeof ACCOUNTS, next = "/panel") {
  await page.goto(`/giris?next=${encodeURIComponent(next)}`);
  await page.waitForLoadState("networkidle");
  await page.locator('input[name="email"]').fill(ACCOUNTS[who]);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/giris"), { timeout: 60_000 }), page.getByRole("button", { name: "Giriş yap" }).click()]);
}

/** Sayfa içinden (oturum çereziyle) istek atar: indirme uçlarını denemek için. */
export const fetchIn = (page: Page, url: string) =>
  page.evaluate(async (u) => {
    const r = await fetch(u);
    const buf = new Uint8Array(await r.arrayBuffer());
    return { status: r.status, type: r.headers.get("content-type") ?? "", disposition: r.headers.get("content-disposition") ?? "", cache: r.headers.get("cache-control") ?? "", size: buf.length, head: new TextDecoder().decode(buf.slice(0, 1500)) };
  }, url);

export const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/**
 * Öğenin görünür olmasını bekler. Sayfalar akışla (streaming) geldiği için içerik ilk yanıttan biraz sonra
 * yerleşir; anlık sayım yerine görünürlük beklenir. Bulunamazsa zaman aşımıyla test başarısız olur.
 */
export const see = (locator: Locator) => locator.first().waitFor({ state: "visible", timeout: 30_000 });

/** Form doldurmadan önce: sayfa akışı ve istemci tarafı etkileşim kodu (hydration) yerleşsin. */
export async function openForm(page: Page, path: string) {
  await page.goto(path);
  await page.waitForLoadState("networkidle");
}
