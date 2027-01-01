"use client";

import Link from "next/link";
import { Button, buttonClass } from "@/components/ui/primitives";
import { PixelSprite } from "@/components/arcade/pixel-art";

/**
 * Merkezi hata ekranı. Kullanıcıya iç ayrıntı (hata metni, yığın izi) gösterilmez; yalnızca sunucu
 * kayıtlarıyla eşleştirilebilen kısa bir olay kodu verilir.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="scanlines relative grid min-h-[70dvh] place-items-center overflow-hidden px-4 py-16 text-center">
      <div className="bg-grid absolute inset-0 -z-10 opacity-60" aria-hidden />
      <div>
        <PixelSprite name="bug" size={9} className="mx-auto" />
        <p lang="en" className="pixel-label mt-8 text-danger">System error · bug encountered</p>
        <h1 className="mt-3 font-display text-3xl font-bold sm:text-4xl">Bir böcek yakaladık.</h1>
        <p className="mx-auto mt-3 max-w-md text-muted">Beklenmeyen bir hata oluştu; yaptığın işlem kaydedilmemiş olabilir. Tekrar denemek ister misin?</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Button onClick={reset}>Tekrar dene</Button>
          <Link href="/" className={buttonClass("secondary")}>Ana sayfa</Link>
        </div>
        {error.digest && <p className="mt-8 font-mono text-xs text-muted">Olay kodu: {error.digest}</p>}
      </div>
    </div>
  );
}
