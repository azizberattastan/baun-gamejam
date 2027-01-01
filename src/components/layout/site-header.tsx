import Link from "next/link";
import { LayoutDashboard, LogOut, Menu, UserRound } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { unreadSummary } from "@/server/services/notifications";
import { NotificationBell } from "@/components/notify/notification-bell";
import { logoutAction } from "@/server/actions/auth";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme-toggle";
import { AchievementsButton, SoundToggle } from "@/components/arcade/arcade-controls";
import { ButtonLink, buttonClass } from "@/components/ui/primitives";

const NAV = [
  { href: "/etkinlikler", label: "Etkinlikler" },
  { href: "/oyunlar", label: "Oyunlar" },
  { href: "/medya", label: "Galeri" },
  { href: "/#nasil-calisir", label: "Nasıl Çalışır?" },
  // Orta genişlikte başlık taşmasın diye son iki bağlantı yalnızca geniş ekranda gösterilir (mobil menüde hep var).
  { href: "/arsiv", label: "Arşiv", wide: true },
  { href: "/#sss", label: "SSS", wide: true },
];

export async function SiteHeader() {
  const user = await getCurrentUser();
  const bell = user ? await unreadSummary(user.id) : null;
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-xl">
      <a href="#icerik" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-ink">
        İçeriğe atla
      </a>
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
        <Logo />
        <nav aria-label="Ana menü" className="ml-2 hidden items-center gap-0.5 lg:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`whitespace-nowrap rounded-md px-2.5 py-2 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg${"wide" in n && n.wide ? " max-xl:hidden" : ""}`}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <SoundToggle className="max-sm:hidden" />
          {/* Küçük ekranda yer açmak için: oturum açıkken başarımlar düğmesi yerine bildirim zili gösterilir */}
          <span className={user ? "max-sm:hidden" : undefined}><AchievementsButton /></span>
          <ThemeToggle />
          {user ? (
            <>
              {bell && <NotificationBell initial={bell} />}
              <ButtonLink href="/panel" variant="secondary" size="sm" className="max-sm:hidden">
                <LayoutDashboard className="size-4" /> Panel
              </ButtonLink>
              <form action={logoutAction} className="hidden sm:block">
                <button className={buttonClass("ghost", "sm")} aria-label="Çıkış yap" title="Çıkış yap">
                  <LogOut className="size-4" />
                </button>
              </form>
            </>
          ) : (
            <>
              <Link href="/giris" className={buttonClass("ghost", "sm", "max-sm:hidden")}>
                Giriş
              </Link>
              <ButtonLink href="/kayit" size="sm" className="max-sm:hidden">
                <UserRound className="size-4" /> Kayıt Ol
              </ButtonLink>
            </>
          )}

          {/* Mobil menü: JS gerektirmeyen <details> */}
          <details className="group relative lg:hidden">
            <summary className="press grid size-10 cursor-pointer place-items-center rounded-lg border border-line text-muted hover:text-fg" aria-label="Menüyü aç">
              <Menu className="size-5" />
            </summary>
            <div className="absolute right-0 mt-2 w-64 rounded-xl border border-line bg-surface p-2 shadow-xl">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="block rounded-md px-3 py-2.5 text-sm font-medium hover:bg-surface-2">
                  {n.label}
                </Link>
              ))}
              <div className="my-2 border-t border-line" />
              {user ? (
                <>
                  <Link href="/panel" className="block rounded-md px-3 py-2.5 text-sm font-medium hover:bg-surface-2">
                    Panel
                  </Link>
                  <Link href="/panel/bildirimler" className="block rounded-md px-3 py-2.5 text-sm font-medium hover:bg-surface-2">
                    Bildirimler{bell && bell.unread > 0 ? ` (${bell.unread})` : ""}
                  </Link>
                  <form action={logoutAction}>
                    <button className="w-full rounded-md px-3 py-2.5 text-left text-sm font-medium text-danger hover:bg-surface-2">Çıkış yap</button>
                  </form>
                </>
              ) : (
                <>
                  <Link href="/giris" className="block rounded-md px-3 py-2.5 text-sm font-medium hover:bg-surface-2">
                    Giriş yap
                  </Link>
                  <Link href="/kayit" className="block rounded-md px-3 py-2.5 text-sm font-semibold text-primary hover:bg-surface-2">
                    Kayıt ol
                  </Link>
                </>
              )}
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
