import type { Metadata, Viewport } from "next";
// Yazı tipleri projeye gömülüdür (npm paketinden); derleme ve çalışma sırasında Google'a istek atılmaz,
// internet olmasa da site doğru fontlarla görünür. Dosyalar unicode-range ile bölünmüştür: tarayıcı
// yalnızca sayfada geçen karakter kümelerini (latin, latin-ext) indirir.
import "@fontsource/russo-one/400.css";
import "@fontsource-variable/rubik/wght.css";
import "@fontsource/jersey-15/400.css";
import "./globals.css";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { themeInitScript } from "@/components/layout/theme-script";
import { StatusTicker } from "@/components/layout/status-ticker";
import { ArcadeProvider } from "@/components/arcade/arcade-provider";
import { NavProgress } from "@/components/layout/nav-progress";

export const metadata: Metadata = {
  title: { default: "BAÜN Game Jam", template: "%s · BAÜN Game Jam" },
  description: "Balıkesir Üniversitesi oyun geliştirme kampı ve Game Jam yönetim platformu.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0a0913" },
    { media: "(prefers-color-scheme: light)", color: "#f5f3ff" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* Tema, ilk boyamadan önce uygulanır (yanıp sönme olmaz) */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <ArcadeProvider>
          <NavProgress />
          <SiteHeader />
          <StatusTicker />
          <main id="icerik" className="flex-1">
            {children}
          </main>
          <SiteFooter />
        </ArcadeProvider>
      </body>
    </html>
  );
}
