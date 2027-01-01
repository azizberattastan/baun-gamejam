import { ButtonLink } from "@/components/ui/primitives";
import { Unlock } from "@/components/arcade/arcade-provider";
import { ContinueCountdown } from "@/components/arcade/continue-countdown";
import { PixelSprite } from "@/components/arcade/pixel-art";

export const metadata = { title: "Sayfa bulunamadı" };

export default function NotFound() {
  return (
    <div className="scanlines relative grid min-h-[76dvh] place-items-center overflow-hidden px-4 py-16">
      <Unlock id="lost-level" />
      <div className="bg-grid hero-glow absolute inset-0 -z-10" aria-hidden />
      <div className="text-center">
        <div className="mx-auto flex items-end justify-center gap-6" aria-hidden>
          <PixelSprite name="invader" size={5} className="float opacity-60 [animation-delay:-2s]" />
          <PixelSprite name="ghost" size={9} className="float" />
          <PixelSprite name="invader" size={5} className="float opacity-60 [animation-delay:-4s]" />
        </div>
        <p lang="en" className="pixel-label mt-8 text-accent">Error 404 · level not found</p>
        <h1 className="glitch mt-4 font-pixel text-6xl leading-none text-primary sm:text-8xl" data-text="GAME OVER">GAME OVER</h1>
        <p className="mx-auto mt-6 max-w-md text-muted">Aradığın sayfa bu haritada yok. Belki taşındı, belki hiç var olmadı. Canın hâlâ duruyor; bir yerden devam edebilirsin.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/">Ana sayfadan devam et</ButtonLink>
          <ButtonLink href="/etkinlikler" variant="secondary">Etkinlikler</ButtonLink>
          <ButtonLink href="/oyunlar" variant="secondary">Oyunlar</ButtonLink>
        </div>
        <div className="mt-10"><ContinueCountdown /></div>
      </div>
    </div>
  );
}
