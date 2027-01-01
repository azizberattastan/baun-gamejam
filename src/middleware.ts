import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/cookie-name";

/**
 * Panel yollarında ilk savunma hattı: oturum çerezi hiç olmayan istek, sayfa işlenmeden gerçek bir HTTP
 * yönlendirmesiyle (307) girişe gönderilir ve giriş sonrası dönülecek adres korunur.
 *
 * Bu yalnızca bir kısa yoldur, YETKİ KONTROLÜ DEĞİLDİR: çerezin geçerliliği, hesabın etkinliği ve rol
 * denetimi her sayfada ve her sunucu işleminde veritabanına karşı yeniden yapılır (session.ts, authz.ts).
 * Ara katman veritabanına bağlanmaz; sahte bir çerez buradan geçse de sayfadaki denetime takılır.
 */
export function middleware(req: NextRequest) {
  if (req.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const url = req.nextUrl.clone();
  const next = req.nextUrl.pathname + req.nextUrl.search;
  url.pathname = "/giris";
  url.search = `?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/panel/:path*"] };
