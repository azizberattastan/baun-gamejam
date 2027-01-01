"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Globe, ImagePlus, Lock, Send, X } from "lucide-react";
import { inputClass } from "@/components/ui/styles";
import { Alert, Button, cn } from "@/components/ui/primitives";

export type PostingEvent = { id: string; name: string; albums: { id: string; title: string }[]; teams: { id: string; name: string }[]; people: { id: string; name: string }[] };

const PHOTO_MB = 10, VIDEO_MB = 40;

/**
 * Fotoğraf / video paylaşım formu. Dosya XMLHttpRequest ile gönderilir (ilerleme çubuğu, iptal).
 * Buradaki denetimler yalnızca kullanıcıya erken geri bildirim içindir; asıl doğrulama sunucudadır.
 */
export function MediaUploader({ events, defaultEventId }: { events: PostingEvent[]; defaultEventId?: string }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const [eventId, setEventId] = useState(events.find((e) => e.id === defaultEventId)?.id ?? events[0]?.id ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [visibility, setVisibility] = useState<"EVENT" | "PUBLIC">("EVENT");
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [query, setQuery] = useState("");
  const event = events.find((e) => e.id === eventId);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  function pick(f: File | null) {
    setResult(null);
    if (f) {
      const video = f.type.startsWith("video/");
      if (!video && !f.type.startsWith("image/")) return setResult({ ok: false, message: "Yalnızca fotoğraf ya da video seçebilirsin." });
      if (f.size > (video ? VIDEO_MB : PHOTO_MB) * 1024 * 1024) return setResult({ ok: false, message: video ? `Video en fazla ${VIDEO_MB} MB olabilir.` : `Fotoğraf en fazla ${PHOTO_MB} MB olabilir.` });
    }
    setFile(f);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!file) return setResult({ ok: false, message: "Bir fotoğraf ya da video seç." });
    if (visibility === "PUBLIC" && !window.confirm("Bu paylaşım herkese açık galeride, giriş yapmamış ziyaretçilere de görünecek. Karedeki kişilerin izni var mı?")) return;
    const fd = new FormData(e.currentTarget);
    fd.set("file", file);
    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    setResult(null);
    setProgress(0);
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setProgress(Math.round((ev.loaded / ev.total) * 100));
    const finish = (ok: boolean, message: string) => {
      setProgress(null);
      setResult({ ok, message });
      if (ok) {
        setFile(null);
        setQuery("");
        formRef.current?.reset();
        router.refresh();
      }
    };
    xhr.onload = () => {
      let body: { ok?: boolean; message?: string } = {};
      try { body = JSON.parse(xhr.responseText); } catch {}
      finish(xhr.status === 200 && body.ok === true, body.message ?? "Yükleme başarısız oldu.");
    };
    xhr.onerror = () => finish(false, "Bağlantı hatası. Lütfen tekrar dene.");
    xhr.onabort = () => finish(false, "Yükleme iptal edildi.");
    xhr.open("POST", "/api/media-posts");
    xhr.send(fd);
  }

  const busy = progress !== null;
  const q = query.trim().toLocaleLowerCase("tr");
  if (!event) return null;
  return (
    <form ref={formRef} onSubmit={submit} noValidate className="space-y-5">
      <div className="grid gap-5 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
        <label
          className={cn("relative flex min-h-52 cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-xl border-2 border-dashed p-4 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
            file ? "border-success" : "border-line-strong hover:border-primary", busy && "pointer-events-none opacity-60")}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0] ?? null); }}
        >
          {preview && file ? (
            file.type.startsWith("video/")
              ? <video src={preview} muted playsInline className="absolute inset-0 size-full bg-black object-contain" />
              // eslint-disable-next-line @next/next/no-img-element -- yerel ön izleme (blob:)
              : <img src={preview} alt="Seçilen fotoğrafın ön izlemesi" className="absolute inset-0 size-full object-contain" />
          ) : (
            <>
              <ImagePlus className="size-9 text-primary" aria-hidden />
              <span><b className="text-primary">Fotoğraf ya da video seç</b><span className="block text-sm text-muted">veya buraya sürükle</span></span>
              <span className="text-xs text-muted">Fotoğraf: en fazla {PHOTO_MB} MB · Video (MP4, WebM): en fazla {VIDEO_MB} MB</span>
            </>
          )}
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" className="sr-only" aria-label="Paylaşılacak fotoğraf ya da video" disabled={busy} onChange={(e) => pick(e.target.files?.[0] ?? null)} />
        </label>

        <div className="space-y-4">
          {file && !busy && (
            <p className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate text-muted">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</span>
              <button type="button" onClick={() => pick(null)} className="inline-flex shrink-0 items-center gap-1 text-muted hover:text-danger"><X className="size-4" aria-hidden /> Kaldır</button>
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">Etkinlik
              <select name="eventId" value={eventId} onChange={(e) => setEventId(e.target.value)} disabled={busy} className={`${inputClass} mt-1.5`}>
                {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium">Albüm <span className="text-xs font-normal text-muted">(isteğe bağlı)</span>
              <select name="albumId" defaultValue="" key={eventId} disabled={busy || event.albums.length === 0} className={`${inputClass} mt-1.5`}>
                <option value="">{event.albums.length ? "Albümsüz" : "Bu etkinlikte albüm yok"}</option>
                {event.albums.map((a) => <option key={a.id} value={a.id}>{a.title}</option>)}
              </select>
            </label>
          </div>
          <label className="block text-sm font-medium">Açıklama <span className="text-xs font-normal text-muted">(isteğe bağlı)</span>
            <textarea name="caption" rows={2} maxLength={500} disabled={busy} placeholder="Bu karede ne oluyor?" className={`${inputClass} mt-1.5`} />
          </label>
          <fieldset>
            <legend className="text-sm font-medium">Kimler görsün?</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {([["EVENT", Lock, "Etkinliğe özel", "Yalnızca bu etkinliğin üyeleri görür."], ["PUBLIC", Globe, "Herkese açık", "Galeride ve canlı duvarda herkes görür."]] as const).map(([value, Icon, label, hint]) => (
                <label key={value} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors", visibility === value ? "border-primary bg-primary/10" : "border-line hover:border-line-strong")}>
                  <input type="radio" name="visibility" value={value} checked={visibility === value} onChange={() => setVisibility(value)} className="sr-only" />
                  <Icon className={cn("mt-0.5 size-5 shrink-0", visibility === value ? "text-primary" : "text-muted")} aria-hidden />
                  <span><span className="block text-sm font-semibold">{label}</span><span className="block text-xs text-muted">{hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </div>

      {(event.people.length > 0 || event.teams.length > 0) && (
        <fieldset key={eventId} disabled={busy}>
          <legend className="text-sm font-medium">Etiketle <span className="font-normal text-muted">(en fazla 12; etiketlenen kişiye bildirim gider ve etiketini kaldırabilir)</span></legend>
          {event.people.length > 8 && (
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Kişi ara…" aria-label="Etiketlenecek kişiyi ara" className={`${inputClass} mt-2 max-w-xs`} />
          )}
          <div className="mt-2 flex max-h-40 flex-wrap gap-2 overflow-y-auto rounded-xl border border-line p-3">
            {event.teams.map((t) => (
              <label key={t.id} className="relative">
                <input type="checkbox" name="tagTeam" value={t.id} className="peer sr-only" />
                <span className="inline-flex cursor-pointer items-center rounded-lg border border-accent/40 bg-accent/8 px-2.5 py-1 text-sm text-muted hover:text-fg peer-checked:border-accent peer-checked:bg-accent/25 peer-checked:text-fg peer-focus-visible:ring-2 peer-focus-visible:ring-accent">#{t.name}</span>
              </label>
            ))}
            {event.people.map((p) => (
              <label key={p.id} className={cn("relative", q && !p.name.toLocaleLowerCase("tr").includes(q) && "hidden")}>
                <input type="checkbox" name="tagUser" value={p.id} className="peer sr-only" />
                <span className="inline-flex cursor-pointer items-center rounded-lg border border-line-strong bg-surface-2 px-2.5 py-1 text-sm text-muted hover:text-fg peer-checked:border-primary peer-checked:bg-primary/15 peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary">{p.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {busy && (
        <div>
          <div className="mb-1.5 flex justify-between text-xs text-muted"><span>{progress! < 100 ? "Yükleniyor…" : "İşleniyor…"}</span><span className="font-mono">%{progress}</span></div>
          <div className="h-3 overflow-hidden rounded-sm border border-line-strong bg-surface-2 p-[2px]" role="progressbar" aria-valuenow={progress!} aria-valuemin={0} aria-valuemax={100} aria-label="Yükleme ilerlemesi">
            <div className="xp-fill h-full rounded-[1px]" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      {result && <Alert kind={result.ok ? "success" : "error"}>{result.message}</Alert>}
      <p className="text-xs text-muted">Fotoğraflar yüklenirken küçültülür; çekim konumu gibi gizli bilgiler (EXIF) dosyadan silinir.</p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}><Send className="size-4" aria-hidden /> {busy ? "Paylaşılıyor…" : "Paylaş"}</Button>
        {busy && <Button type="button" variant="ghost" onClick={() => xhrRef.current?.abort()}>İptal</Button>}
      </div>
    </form>
  );
}
