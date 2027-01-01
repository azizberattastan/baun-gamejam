"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Sayfalar arası geçişte üstte görünen piksel ilerleme çubuğu ("LOADING").
 *
 * Bilinçli olarak `loading.tsx` (Suspense sınırı) kullanılmaz: kök düzeyde bir yükleniyor sınırı varken,
 * kök düzeni yenileyen sunucu işlemleri üretim derlemesinde askıda kalıyordu (form "kaydediliyor"da takılıyordu);
 * ayrıca akış başladıktan sonra yönlendirme ve 404 gerçek HTTP durum koduyla dönemiyordu. Bu bileşen yalnızca
 * istemcide çalışır: site içi bir bağlantıya tıklanınca görünür, adres değişince kaybolur.
 */
export function NavProgress() {
  const pathname = usePathname();
  const [active, setActive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setActive(false);
  };

  // Yol değişti: gezinme tamamlandı.
  useEffect(stop, [pathname]);

  useEffect(() => {
    const start = () => {
      setActive(true);
      if (timer.current) clearTimeout(timer.current);
      // Güvenlik payı: gezinme iptal olursa çubuk sonsuza dek kalmasın.
      timer.current = setTimeout(() => setActive(false), 12_000);
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, location.href);
      if (url.origin !== location.origin) return;
      // Aynı sayfa içi bağlantı (#bölüm) ya da aynı adres: gezinme yok.
      if (url.pathname === location.pathname && url.search === location.search) return;
      if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/play/")) return;
      start();
    };
    // Yalnızca sorgu değişen geçişler (süzgeçler, sekmeler) yol değiştirmez: adres değişimini geçmiş API'sinden yakala.
    const { pushState, replaceState } = history;
    history.pushState = function (...args) {
      const r = pushState.apply(this, args);
      queueMicrotask(stop);
      return r;
    };
    history.replaceState = function (...args) {
      const r = replaceState.apply(this, args);
      queueMicrotask(stop);
      return r;
    };
    document.addEventListener("click", onClick);
    window.addEventListener("popstate", stop);
    window.addEventListener("pageshow", stop);
    return () => {
      document.removeEventListener("click", onClick);
      window.removeEventListener("popstate", stop);
      window.removeEventListener("pageshow", stop);
      history.pushState = pushState;
      history.replaceState = replaceState;
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[60]" aria-hidden={!active}>
      {active && (
        <>
          <div className="nav-progress h-1 w-full" />
          <span role="status" className="sr-only">Sayfa yükleniyor…</span>
        </>
      )}
    </div>
  );
}
