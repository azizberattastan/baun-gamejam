"use client";

import { useEffect, useState } from "react";
import { currentQrAction } from "@/server/actions/training";
import { Alert } from "@/components/ui/primitives";

/**
 * Büyük ekranda gösterilen QR. Kod 30 saniyede bir değiştiği için 10 saniyede bir yenilenir;
 * fotoğrafı çekilip sonradan kullanılan kod geçersiz olur.
 */
export function QrScreen({ trainingId }: { trainingId: string }) {
  const [state, setState] = useState<{ svg?: string; openUntil?: string; message?: string }>({});
  const [left, setLeft] = useState("");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await currentQrAction(trainingId);
      if (alive) setState(res.ok ? { svg: res.svg, openUntil: res.openUntil } : { message: res.message });
    };
    load();
    const id = setInterval(load, 10_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [trainingId]);

  useEffect(() => {
    if (!state.openUntil) return;
    const end = new Date(state.openUntil).getTime();
    const tick = () => {
      const s = Math.max(0, Math.floor((end - Date.now()) / 1000));
      setLeft(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [state.openUntil]);

  if (state.message) return <Alert kind="warning" title={state.message}>Eğitim sayfasından QR yoklamayı açabilirsin.</Alert>;
  if (!state.svg) return <div className="skeleton mx-auto aspect-square w-full max-w-md rounded-2xl" aria-busy="true" />;
  return (
    <div className="text-center">
      {/* SVG sunucuda üretilir (qrcode kütüphanesi); kullanıcı girdisi içermez */}
      <div className="mx-auto aspect-square w-full max-w-md overflow-hidden rounded-2xl bg-white p-4 [&>svg]:size-full" role="img" aria-label="Yoklama QR kodu" dangerouslySetInnerHTML={{ __html: state.svg }} />
      <p className="mt-6 font-pixel text-4xl text-primary" aria-live="off">{left}</p>
      <p className="mt-1 text-sm text-muted">sonra kapanır · kod her 30 saniyede yenilenir</p>
    </div>
  );
}
