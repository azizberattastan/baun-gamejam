"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Gamepad2, Heart, RotateCcw, X } from "lucide-react";
import { BugHunter, type Colors, type HudState, type Mode } from "./bug-hunter-engine";
import { Button, cn } from "@/components/ui/primitives";
import { useArcade } from "@/components/arcade/arcade-provider";
import { playSfx } from "@/components/arcade/sfx";

const BEST_KEY = "bugHunterBest";
const GameCtx = createContext<{ start: () => void } | null>(null);

function readColors(el: Element): Colors {
  const cs = getComputedStyle(el);
  return {
    primary: cs.getPropertyValue("--primary").trim() || "#8b5cf6",
    accent: cs.getPropertyValue("--accent").trim() || "#22d3ee",
    text: cs.getPropertyValue("--text").trim() || "#ffffff",
    font: cs.getPropertyValue("--font-pixel-family").trim() || "monospace",
  };
}

function readBest() {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Hero bölümünü saran oyun alanı. Arka planda demo modunda kendi kendine oynar;
 * "Press start" ile oyuncu kontrolüne geçer, içerik gizlenir. Esc ile çıkılır.
 */
export function GameHero({ children, className }: { children: ReactNode; className?: string }) {
  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<BugHunter | null>(null);
  const modeRef = useRef<Mode>("attract");
  const [mode, setMode] = useState<Mode>("attract");
  const [hud, setHud] = useState<HudState>({ score: 0, lives: 3, over: false });
  const { unlock, play, cheat } = useArcade();
  const cheatRef = useRef(cheat);
  cheatRef.current = cheat;
  const [best, setBest] = useState(0);

  // ── Motor, döngü, boyut ve tema takibi ──
  useEffect(() => {
    const canvas = canvasRef.current!;
    const section = sectionRef.current!;
    const ctx = canvas.getContext("2d")!;
    const engine = new BugHunter(setHud, playSfx);
    engineRef.current = engine;
    setBest(readBest());

    let colors = readColors(section);
    let visible = true;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = false;
      engine.resize(width, height);
      engine.draw(ctx, colors);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    engine.start("attract");
    // Demo modunda ekranda birkaç bug ile başla
    for (let i = 0; i < 90; i++) engine.update(1 / 30);

    // Hero ekran dışındaysa çizim yapma (performans)
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(section);
    // Tema değişince renkleri yeniden oku
    const mo = new MutationObserver(() => (colors = readColors(section)));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-cheat"] });

    let raf = 0;
    let colorsAt = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const animate = modeRef.current === "play" || !reduced; // hareket azaltma tercihine saygı
      // Hile modunda renkler sürekli değişir; saniyede birkaç kez yeniden oku
      if (now - colorsAt > 200 && document.documentElement.dataset.cheat) {
        colors = readColors(section);
        colorsAt = now;
      }
      if (visible && !document.hidden && animate) {
        // Düşük kare hızında oyun yavaşlamasın: geçen süreyi küçük adımlara böl (en fazla 0.25 sn).
        let remaining = Math.min(dt, 0.25);
        while (remaining > 0) {
          const step = Math.min(remaining, 1 / 60);
          engine.update(step);
          remaining -= step;
        }
        engine.draw(ctx, colors);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
    };
  }, []);

  const start = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.start("play", cheatRef.current ? 30 : 3); // hile kodu: 30 can
    modeRef.current = "play";
    setMode("play");
    play("start");
    unlock("bug-hunter");
    requestAnimationFrame(() => sectionRef.current?.focus({ preventScroll: true }));
  }, [play, unlock]);

  const restart = useCallback(() => {
    engineRef.current?.start("play", cheatRef.current ? 30 : 3);
    play("start");
  }, [play]);

  const exit = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.start("attract");
    modeRef.current = "attract";
    setMode("attract");
  }, []);

  // Skor başarımları
  useEffect(() => {
    if (mode !== "play") return;
    if (hud.score >= 100) unlock("sharpshooter");
    if (hud.score >= 500) unlock("debug-master");
  }, [mode, hud.score, unlock]);

  // En yüksek skoru kaydet
  useEffect(() => {
    if (hud.over && hud.score > best) {
      setBest(hud.score);
      try {
        localStorage.setItem(BEST_KEY, String(hud.score));
      } catch {}
    }
  }, [hud.over, hud.score, best]);

  // Oyun sırasında sayfa kaydırılmasın (oyun alanı tam ekran)
  useEffect(() => {
    if (mode !== "play") return;
    const html = document.documentElement;
    const prev = html.style.overflow;
    html.style.overflow = "hidden";
    return () => {
      html.style.overflow = prev;
    };
  }, [mode]);

  // ── Klavye: yalnızca oyun modunda yakalanır ──
  useEffect(() => {
    if (mode !== "play") return;
    const engine = engineRef.current!;
    const set = (e: KeyboardEvent, down: boolean) => {
      const k = e.key.toLowerCase();
      if (k === "arrowleft" || k === "a") engine.input.left = down;
      else if (k === "arrowright" || k === "d") engine.input.right = down;
      else if (k === " " || k === "arrowup" || k === "w") engine.input.fire = down;
      else if (down && k === "escape") exit();
      else if (down && k === "enter" && engine.over) restart();
      else return;
      e.preventDefault(); // oyun sırasında sayfa kaymasın
    };
    const kd = (e: KeyboardEvent) => set(e, true);
    const ku = (e: KeyboardEvent) => set(e, false);
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    return () => {
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
    };
  }, [mode, exit, restart]);

  // ── Dokunmatik / fare: gemi parmağı takip eder, otomatik ateş ──
  const onPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const engine = engineRef.current;
    if (!engine || modeRef.current !== "play") return;
    const rect = e.currentTarget.getBoundingClientRect();
    engine.targetX = e.clientX - rect.left - engine.ship.w / 2;
    if (e.pointerType !== "mouse" || e.buttons) engine.autoFire = true;
  };

  const playing = mode === "play";

  return (
    <GameCtx.Provider value={{ start }}>
      <section
        ref={sectionRef}
        tabIndex={-1}
        aria-label={playing ? "Bug Avcısı oyunu" : undefined}
        className={cn("relative isolate overflow-hidden outline-none", playing && "z-30", className)}
      >
        <canvas
          ref={canvasRef}
          aria-hidden
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerUp={(e) => e.pointerType === "mouse" && engineRef.current && (engineRef.current.autoFire = false)}
          className={cn(
            "w-full transition-opacity duration-500 [image-rendering:pixelated]",
            playing ? "fixed inset-x-0 bottom-0 top-16 z-30 h-[calc(100dvh-4rem)] cursor-crosshair touch-none bg-bg opacity-100" : "absolute inset-0 -z-10 h-full opacity-30 dark:opacity-40",
          )}
        />

        {/* Sayfa içeriği: oyun sırasında gizlenir ve etkileşime kapanır */}
        <div inert={playing} className={cn("transition-opacity duration-500", playing && "pointer-events-none opacity-0")}>
          {children}
        </div>

        {/* Oyun HUD'u */}
        {playing && (
          <div className="pointer-events-none fixed inset-x-0 bottom-0 top-16 z-30">
            <div className="flex items-start justify-between gap-4 p-4 sm:p-6">
              <div className="rounded-lg border border-line bg-bg/70 px-4 py-3 backdrop-blur">
                <p lang="en" className="pixel-label text-muted">Score</p>
                <p className="mt-1 font-pixel text-3xl text-primary" aria-live="polite">{String(hud.score).padStart(5, "0")}</p>
                <p lang="en" className="pixel-label mt-2 text-muted">Hi {String(Math.max(best, hud.score)).padStart(5, "0")}</p>
              </div>
              <div className="flex items-center gap-3">
                <div className="flex gap-1 rounded-lg border border-line bg-bg/70 px-3 py-2.5 backdrop-blur" aria-label={`${hud.lives} can`}>
                  {hud.lives > 3 ? (
                    <>
                      <Heart className="size-5 fill-danger text-danger" aria-hidden />
                      <span className="font-pixel text-lg text-fg">×{hud.lives}</span>
                    </>
                  ) : (
                    [0, 1, 2].map((i) => (
                      <Heart key={i} className={cn("size-5", i < hud.lives ? "fill-danger text-danger" : "text-line-strong")} aria-hidden />
                    ))
                  )}
                </div>
                <Button variant="secondary" size="sm" className="pointer-events-auto" onClick={exit}>
                  <X className="size-4" /> Çık <kbd className="font-pixel text-base text-muted">ESC</kbd>
                </Button>
              </div>
            </div>

            {!hud.over && hud.score === 0 && (
              <p className="absolute inset-x-0 top-1/3 px-4 text-center text-sm text-muted">
                <span lang="en" className="pixel-label mb-3 block text-accent">Bug hunter</span>
                <span className="max-sm:hidden">← → ile hareket et, Boşluk ile ateş et.</span>
                <span className="sm:hidden">Gemiyi parmağınla sürükle, otomatik ateş eder.</span>
                <span className="mt-1 block">Kodu korumak için düşen bug&apos;ları vur!</span>
              </p>
            )}

            {hud.over && (
              <div className="absolute inset-0 grid place-items-center bg-bg/60 backdrop-blur-sm">
                <div className="pointer-events-auto text-center" role="alert">
                  <p className="font-pixel text-3xl text-primary sm:text-4xl">GAME OVER</p>
                  <p className="mt-5 text-muted">
                    Skor <b className="font-pixel text-fg">{hud.score}</b>
                    {hud.score >= best && hud.score > 0 && <span lang="en" className="pixel-label ml-3 text-accent">New high score!</span>}
                  </p>
                  <div className="mt-8 flex justify-center gap-3">
                    <Button onClick={restart} autoFocus>
                      <RotateCcw className="size-4" /> Tekrar oyna
                    </Button>
                    <Button variant="secondary" onClick={exit}>
                      Siteye dön
                    </Button>
                  </div>
                  <p className="mt-4 text-xs text-muted">Enter: tekrar · Esc: çık</p>
                </div>
              </div>
            )}
          </div>
        )}
      </section>
    </GameCtx.Provider>
  );
}

/** Hero içindeki "Press start" butonu — oyunu başlatır. */
export function PressStartButton() {
  const ctx = useContext(GameCtx);
  return (
    <button
      type="button"
      onClick={() => ctx?.start()}
      className="press group inline-flex items-center gap-3 rounded-lg border border-dashed border-line-strong bg-surface/50 px-4 py-3 text-left backdrop-blur hover:border-primary hover:bg-primary/10"
    >
      <Gamepad2 className="size-5 text-primary transition-transform group-hover:-rotate-12" aria-hidden />
      <span>
        <span lang="en" className="pixel-label block text-fg">
          Press start<span className="blink">_</span>
        </span>
        <span className="mt-1 block text-xs text-muted">Arka plandaki oyunu oyna</span>
      </span>
    </button>
  );
}
