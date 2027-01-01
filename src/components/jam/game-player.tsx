"use client";

import { useState } from "react";
import { Maximize2, Play, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/primitives";

/**
 * Tarayıcıda oynatıcı. Oyun, `sandbox` öznitelikli bir iframe içinde ve ayrı (opak) bir kökende
 * çalışır: sitenin çerezlerine, verisine ve bu sayfaya erişemez. Oyun yalnızca kullanıcı
 * "Oyna"ya basınca yüklenir (sayfa açılışında yabancı kod çalışmaz, veri harcanmaz).
 */
export function GamePlayer({ token, title }: { token: string; title: string }) {
  const [run, setRun] = useState(0); // 0: yüklenmedi; her artış iframe'i yeniden kurar
  const src = `/play/${token}/index.html`;

  return (
    <div className="hud-frame">
      <div className="hud overflow-hidden">
        <div className="relative aspect-video bg-black">
          {run > 0 ? (
            <iframe
              key={run}
              id="game-frame"
              src={src}
              title={`${title} — oyun`}
              sandbox="allow-scripts allow-pointer-lock"
              allow="fullscreen; gamepad; autoplay"
              referrerPolicy="no-referrer"
              loading="lazy"
              className="absolute inset-0 size-full border-0"
            />
          ) : (
            <div className="bg-grid absolute inset-0 grid place-items-center">
              <div className="text-center">
                <Button size="lg" onClick={() => setRun(1)}>
                  <Play className="size-5" aria-hidden /> Oyna
                </Button>
                <p lang="en" className="pixel-label mt-4 text-muted">
                  Press start<span className="blink">_</span>
                </p>
              </div>
            </div>
          )}
        </div>
        {run > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-3">
            <p className="text-xs text-muted">Oyun yalıtılmış bir alanda çalışır; hesabına ve site verilerine erişemez.</p>
            <div className="flex gap-2">
              <Button variant="ghost" size="sm" onClick={() => setRun((r) => r + 1)}>
                <RotateCcw className="size-4" aria-hidden /> Yeniden başlat
              </Button>
              <Button variant="secondary" size="sm" onClick={() => document.getElementById("game-frame")?.requestFullscreen?.()}>
                <Maximize2 className="size-4" aria-hidden /> Tam ekran
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
