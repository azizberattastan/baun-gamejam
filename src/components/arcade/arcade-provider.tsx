"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Trophy, X } from "lucide-react";
import { ACHIEVEMENTS, type Achievement, type AchievementId } from "./achievements";
import { playSfx, setSfxEnabled, type Sfx } from "./sfx";

const KEY_ACH = "arcade.achievements";
const KEY_SFX = "arcade.sfx";
const KONAMI = ["arrowup", "arrowup", "arrowdown", "arrowdown", "arrowleft", "arrowright", "arrowleft", "arrowright", "b", "a"];

type Toast = { key: number; ach: Achievement };
type Arcade = {
  unlocked: ReadonlySet<AchievementId>;
  xp: number;
  unlock: (id: AchievementId) => void;
  sound: boolean;
  setSound: (v: boolean) => void;
  play: (name: Sfx) => void;
  cheat: boolean;
  toggleCheat: () => void;
};

const Ctx = createContext<Arcade | null>(null);

export function useArcade(): Arcade {
  const v = useContext(Ctx);
  if (!v) throw new Error("useArcade, ArcadeProvider içinde kullanılmalı");
  return v;
}

const store = {
  get(key: string) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; // gizli sekme / engellenmiş depolama
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  },
};

/**
 * Sitenin "oyun katmanı": başarımlar + XP, ses, bildirimler, Konami kodu.
 * Kök layout'ta bir kez kurulur; sayfalar arası geçişte durumunu korur.
 */
export function ArcadeProvider({ children }: { children: ReactNode }) {
  const [unlocked, setUnlocked] = useState<Set<AchievementId>>(new Set());
  const unlockedRef = useRef(unlocked);
  const ready = useRef(false);
  const pending = useRef<AchievementId[]>([]);
  const [sound, setSoundState] = useState(false);
  const [cheat, setCheat] = useState(false);
  const cheatRef = useRef(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastKey = useRef(0);

  const unlock = useCallback((id: AchievementId) => {
    // Depolama okunmadan gelen istekler sıraya alınır (yoksa her sayfa açılışında tekrar kazanılırdı).
    if (!ready.current) return void pending.current.push(id);
    if (unlockedRef.current.has(id)) return;
    const ach = ACHIEVEMENTS.find((a) => a.id === id);
    if (!ach) return;
    const next = new Set(unlockedRef.current).add(id);
    unlockedRef.current = next;
    setUnlocked(next);
    store.set(KEY_ACH, JSON.stringify([...next]));
    const key = ++toastKey.current;
    setToasts((t) => [...t.slice(-2), { key, ach }]);
    playSfx("achievement");
    setTimeout(() => setToasts((t) => t.filter((x) => x.key !== key)), 5000);
  }, []);

  // İlk yükleme: kayıtlı başarımlar ve ses tercihi
  useEffect(() => {
    const valid = new Set(ACHIEVEMENTS.map((a) => a.id));
    let saved: AchievementId[] = [];
    try {
      saved = (JSON.parse(store.get(KEY_ACH) ?? "[]") as AchievementId[]).filter((id) => valid.has(id));
    } catch {}
    unlockedRef.current = new Set(saved);
    setUnlocked(unlockedRef.current);
    if (store.get(KEY_SFX) === "on") {
      setSoundState(true);
      setSfxEnabled(true);
    }
    ready.current = true;
    const timer = setTimeout(() => {
      unlock("player-one");
      pending.current.splice(0).forEach(unlock);
    }, 1200);
    return () => clearTimeout(timer);
  }, [unlock]);

  const setSound = useCallback(
    (v: boolean) => {
      setSoundState(v);
      setSfxEnabled(v);
      store.set(KEY_SFX, v ? "on" : "off");
      if (v) {
        setTimeout(() => playSfx("coin"), 60);
        unlock("dj");
      }
    },
    [unlock],
  );

  const toggleCheat = useCallback(() => {
    const next = !cheatRef.current;
    cheatRef.current = next;
    setCheat(next);
    if (next) document.documentElement.dataset.cheat = "on";
    else delete document.documentElement.dataset.cheat;
    if (next) playSfx("cheat");
    unlock("cheat-code");
  }, [unlock]);

  // Konami kodu (↑↑↓↓←→←→BA) + SSS açma + buton tık sesi
  useEffect(() => {
    let pos = 0;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const k = e.key.toLowerCase();
      pos = k === KONAMI[pos] ? pos + 1 : k === KONAMI[0] ? 1 : 0;
      if (pos === KONAMI.length) {
        pos = 0;
        toggleCheat();
      }
    };
    const onToggle = (e: Event) => {
      const el = e.target as HTMLDetailsElement;
      if (el.tagName === "DETAILS" && el.open && el.dataset.faq !== undefined) unlock("curious");
    };
    const onPress = (e: PointerEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.(".press")) playSfx("click");
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("toggle", onToggle, true);
    document.addEventListener("pointerdown", onPress);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("toggle", onToggle, true);
      document.removeEventListener("pointerdown", onPress);
    };
  }, [toggleCheat, unlock]);

  const value = useMemo<Arcade>(
    () => ({
      unlocked,
      xp: ACHIEVEMENTS.filter((a) => unlocked.has(a.id)).reduce((s, a) => s + a.xp, 0),
      unlock,
      sound,
      setSound,
      play: playSfx,
      cheat,
      toggleCheat,
    }),
    [unlocked, unlock, sound, setSound, cheat, toggleCheat],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {/* Başarım bildirimleri: ekran okuyucuya da duyurulur */}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-center gap-3 sm:inset-x-auto sm:right-6 sm:items-end">
        {toasts.map(({ key, ach }) => (
          <div key={key} className="toast-in hud-frame pointer-events-auto w-full max-w-sm shadow-2xl">
            <div className="hud flex items-center gap-4 p-4">
              <div className="grid size-12 shrink-0 place-items-center rounded-lg bg-warning/15 text-warning">
                <Trophy className="size-6" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <p className="pixel-label text-warning">Başarım açıldı</p>
                <p className="mt-0.5 truncate font-display">{ach.title}</p>
                <p className="truncate text-xs text-muted">{ach.desc}</p>
              </div>
              <span className="font-pixel text-lg text-accent">+{ach.xp} XP</span>
              <button
                type="button"
                onClick={() => setToasts((t) => t.filter((x) => x.key !== key))}
                className="grid size-7 shrink-0 place-items-center rounded text-muted hover:text-fg"
                aria-label="Bildirimi kapat"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

/** Sunucu bileşeni sayfalardan başarım tetiklemek için: <Unlock id="explorer" /> */
export function Unlock({ id }: { id: AchievementId }) {
  const { unlock } = useArcade();
  useEffect(() => unlock(id), [id, unlock]);
  return null;
}
