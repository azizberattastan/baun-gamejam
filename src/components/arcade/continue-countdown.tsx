"use client";

import { useEffect, useState } from "react";

/** Atari salonlarındaki "CONTINUE? 9…0" sayacı. Sıfıra inince "INSERT COIN" yazar; yönlendirme yapmaz. */
export function ContinueCountdown() {
  const [n, setN] = useState(9);
  useEffect(() => {
    if (n <= 0) return;
    const t = setTimeout(() => setN((v) => v - 1), 1000);
    return () => clearTimeout(t);
  }, [n]);
  return (
    <p lang="en" className="pixel-label text-muted" aria-hidden>
      {n > 0 ? <>Continue? <span className="inline-block w-4 text-center text-warning">{n}</span></> : <span className="blink text-warning">Insert coin</span>}
    </p>
  );
}
