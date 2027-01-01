"use client";

import { useRef, useState } from "react";
import { Lock, Trophy, Volume2, VolumeX, X } from "lucide-react";
import { ACHIEVEMENTS, TOTAL_XP, rankFor } from "./achievements";
import { useArcade } from "./arcade-provider";
import { XpBar, cn } from "@/components/ui/primitives";

const iconBtn = "press relative grid size-10 place-items-center rounded-lg border border-line text-muted hover:border-primary hover:text-fg";

export function SoundToggle({ className }: { className?: string }) {
  const { sound, setSound } = useArcade();
  return (
    <button
      type="button"
      onClick={() => setSound(!sound)}
      aria-pressed={sound}
      aria-label="Ses efektleri"
      title={sound ? "Ses efektlerini kapat" : "Ses efektlerini aç"}
      className={cn(iconBtn, sound && "border-primary/60 text-primary", className)}
    >
      {sound ? <Volume2 className="size-4.5" /> : <VolumeX className="size-4.5" />}
    </button>
  );
}

/** Kupa düğmesi + başarım paneli (yerel <dialog>: odak tuzağı ve Esc ile kapanma tarayıcıdan gelir). */
export function AchievementsButton() {
  const { unlocked, xp, sound, setSound, cheat } = useArcade();
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const rank = rankFor(xp);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          ref.current?.showModal();
          setOpen(true);
        }}
        className={iconBtn}
        aria-label={`Başarımlar: ${unlocked.size} / ${ACHIEVEMENTS.length}`}
        title="Başarımlar"
      >
        <Trophy className="size-4.5" />
        {unlocked.size > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 font-pixel text-base leading-none text-primary-ink" aria-hidden>
            {unlocked.size}
          </span>
        )}
      </button>

      <dialog
        ref={ref}
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === ref.current && ref.current?.close()}
        aria-labelledby="ach-title"
        className="m-auto w-[min(34rem,calc(100vw-2rem))] bg-transparent p-0 text-fg backdrop:bg-black/60 backdrop:backdrop-blur-sm"
      >
        {open && (
          <div className="hud-frame">
            <div className="hud max-h-[85dvh] overflow-y-auto p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="pixel-label text-accent">Oyuncu profili</p>
                  <h2 id="ach-title" className="mt-1 font-display text-2xl">Başarımlar</h2>
                </div>
                <button type="button" onClick={() => ref.current?.close()} className={iconBtn} aria-label="Kapat">
                  <X className="size-4.5" />
                </button>
              </div>

              <div className="mt-5 rounded-xl border border-line bg-surface-2/60 p-4">
                <div className="flex items-end justify-between gap-3">
                  <p className="font-display text-lg">
                    <span className="font-pixel text-xl text-primary">LVL {rank.level}</span> · {rank.title}
                  </p>
                  <p className="font-pixel text-lg text-muted">
                    {xp} / {TOTAL_XP} XP
                  </p>
                </div>
                {rank.nextTitle ? (
                  <XpBar className="mt-3" value={rank.into} max={rank.span} label={`Sonraki seviye: ${rank.nextTitle}`} />
                ) : (
                  <p className="pixel-label mt-3 text-success">Maksimum seviye!</p>
                )}
              </div>

              <ul className="mt-5 space-y-2">
                {ACHIEVEMENTS.map((a) => {
                  const done = unlocked.has(a.id);
                  return (
                    <li key={a.id} className={cn("flex items-center gap-4 rounded-xl border p-3", done ? "border-primary/40 bg-primary/6" : "border-line opacity-70")}>
                      <div className={cn("grid size-10 shrink-0 place-items-center rounded-lg", done ? "bg-warning/15 text-warning" : "bg-surface-2 text-muted")}>
                        {done ? <Trophy className="size-5" aria-hidden /> : <Lock className="size-4" aria-hidden />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{done || !a.secret ? a.title : "???"}</p>
                        <p className="text-xs text-muted">{done ? a.desc : a.hint}</p>
                      </div>
                      <span className={cn("font-pixel text-lg", done ? "text-accent" : "text-muted")}>
                        {done ? "+" : ""}
                        {a.xp} XP
                      </span>
                      <span className="sr-only">{done ? "kazanıldı" : "kilitli"}</span>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <button type="button" onClick={() => setSound(!sound)} aria-pressed={sound} className="press inline-flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm font-medium hover:border-primary">
                  {sound ? <Volume2 className="size-4 text-primary" /> : <VolumeX className="size-4" />} Ses efektleri: {sound ? "açık" : "kapalı"}
                </button>
                <p className="text-xs text-muted">{cheat ? "Hile modu açık — kodu tekrar girince kapanır." : "İpucu: bazı başarımlar gizli. ↑↑↓↓…"}</p>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}

/** Alt bilgideki "jeton at" yazısı: 5 kez basınca hile modu (Konami kodunun dokunmatik karşılığı). */
export function InsertCoin() {
  const { play, toggleCheat } = useArcade();
  const [credits, setCredits] = useState(0);
  return (
    <button
      type="button"
      onClick={() => {
        play("coin");
        if (credits + 1 >= 5) {
          setCredits(0);
          toggleCheat();
        } else setCredits(credits + 1);
      }}
      lang="en"
      className="pixel-label mt-6 text-left text-muted hover:text-fg"
    >
      {credits ? `Credit ${credits}` : "Insert coin to continue"}
      <span className="blink" aria-hidden>_</span>
    </button>
  );
}
