import Link from "next/link";
import { LogoMark } from "./logo";
import { InsertCoin } from "@/components/arcade/arcade-controls";

export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-line bg-bg-elev">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.5fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5">
            <LogoMark className="size-8" />
            <span className="font-display text-lg font-bold">BAÜN Game Jam</span>
          </div>
          <p className="mt-3 max-w-sm text-sm text-muted">
            Balıkesir Üniversitesi oyun geliştirme kampı ve Game Jam yönetim platformu. Başvurudan arşive, tüm süreç tek yerde.
          </p>
          <InsertCoin />
        </div>
        <nav aria-label="Platform">
          <p className="mb-3 text-sm font-semibold">Platform</p>
          <ul className="space-y-2 text-sm text-muted">
            <li><Link className="hover:text-fg" href="/etkinlikler">Etkinlikler</Link></li>
            <li><Link className="hover:text-fg" href="/oyunlar">Oyunlar</Link></li>
            <li><Link className="hover:text-fg" href="/medya">Galeri</Link></li>
            <li><Link className="hover:text-fg" href="/arsiv">Etkinlik arşivi</Link></li>
            <li><Link className="hover:text-fg" href="/kayit">Kayıt ol</Link></li>
          </ul>
        </nav>
        <nav aria-label="Destek">
          <p className="mb-3 text-sm font-semibold">Destek</p>
          <ul className="space-y-2 text-sm text-muted">
            <li><Link className="hover:text-fg" href="/#sss">Sık sorulan sorular</Link></li>
            <li><Link className="hover:text-fg" href="/belge">Belge doğrulama</Link></li>
            <li><Link className="hover:text-fg" href="/sifremi-unuttum">Şifremi unuttum</Link></li>
            <li><Link className="hover:text-fg" href="/kvkk">Kişisel verilerin korunması</Link></li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-line py-5 text-center text-xs text-muted">
        © {new Date().getFullYear()} BAÜN Bilgisayar Mühendisliği · İleri İnternet Programlama dönem projesi
      </div>
    </footer>
  );
}
