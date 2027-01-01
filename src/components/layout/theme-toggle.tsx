"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useArcade } from "@/components/arcade/arcade-provider";

/** Açık/koyu tema. Tercih localStorage'da; ilk boyamadan önce layout'taki küçük betik uygular. */
export function ThemeToggle() {
  const { unlock } = useArcade();
  const [theme, setTheme] = useState<"light" | "dark" | null>(null);
  useEffect(() => {
    setTheme(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  }, []);

  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {}
    setTheme(next);
    unlock("theme-switch");
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className="press grid size-10 place-items-center rounded-lg border border-line text-muted hover:border-primary hover:text-fg"
      aria-label={theme === "dark" ? "Açık temaya geç" : "Koyu temaya geç"}
      title="Temayı değiştir"
    >
      {theme === "light" ? <Moon className="size-4.5" /> : <Sun className="size-4.5" />}
    </button>
  );
}
