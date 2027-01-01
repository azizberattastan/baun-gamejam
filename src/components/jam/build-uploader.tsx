"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { FileArchive, Rocket, X } from "lucide-react";
import { inputClass } from "@/components/ui/styles";
import { Alert, Button, cn } from "@/components/ui/primitives";

const MAX_MB = 50;

/**
 * Yeni sürüm teslimi: HTML5 derleme zip'i ve/veya indirme bağlantısı.
 * Dosya XMLHttpRequest ile gönderilir; böylece yükleme ilerlemesi gösterilebilir ve iptal edilebilir.
 */
export function BuildUploader({ teamId }: { teamId: string }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  function pick(f: File | null) {
    setResult(null);
    if (f && !f.name.toLowerCase().endsWith(".zip")) return setResult({ ok: false, message: "Yalnızca .zip dosyası yükleyebilirsin." });
    if (f && f.size > MAX_MB * 1024 * 1024) return setResult({ ok: false, message: `Zip dosyası en fazla ${MAX_MB} MB olabilir.` });
    setFile(f);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.delete("build");
    if (file) fd.set("build", file);
    if (!file && !String(fd.get("downloadUrl") ?? "").trim()) return setResult({ ok: false, message: "Bir zip dosyası seç ya da indirme bağlantısı gir." });
    if (!window.confirm("Yeni sürüm teslim edilecek ve jüriye sunulacak sürüm olarak işaretlenecek. Emin misin?")) return;

    const xhr = new XMLHttpRequest();
    xhrRef.current = xhr;
    setResult(null);
    setProgress(0);
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setProgress(Math.round((ev.loaded / ev.total) * 100));
    xhr.onload = () => {
      setProgress(null);
      let body: { ok?: boolean; message?: string } = {};
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      const ok = xhr.status === 200 && body.ok === true;
      setResult({ ok, message: body.message ?? "Yükleme başarısız oldu." });
      if (ok) {
        setFile(null);
        formRef.current?.reset();
        router.refresh();
      }
    };
    xhr.onerror = () => {
      setProgress(null);
      setResult({ ok: false, message: "Bağlantı hatası. Lütfen tekrar dene." });
    };
    xhr.onabort = () => {
      setProgress(null);
      setResult({ ok: false, message: "Yükleme iptal edildi." });
    };
    xhr.open("POST", `/api/teams/${teamId}/build`);
    xhr.send(fd);
  }

  const busy = progress !== null;
  return (
    <form ref={formRef} onSubmit={submit} className="mt-5 space-y-4" noValidate>
      <label
        className={cn(
          "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent",
          file ? "border-success bg-success/6" : "border-line-strong hover:border-primary",
          busy && "pointer-events-none opacity-60",
        )}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pick(e.dataTransfer.files?.[0] ?? null);
        }}
      >
        <FileArchive className={cn("size-8", file ? "text-success" : "text-primary")} aria-hidden />
        {file ? (
          <span className="font-semibold">
            {file.name} <span className="font-normal text-muted">({(file.size / 1024 / 1024).toFixed(1)} MB)</span>
          </span>
        ) : (
          <span>
            <b className="text-primary">HTML5 derlemesini seç</b> veya buraya sürükle
            <span className="block text-sm text-muted">.zip · en fazla {MAX_MB} MB · kökünde index.html olmalı · site içinde oynanabilir olur</span>
          </span>
        )}
        <input type="file" name="build" accept=".zip,application/zip" className="sr-only" aria-label="HTML5 derleme zip dosyası" disabled={busy} onChange={(e) => pick(e.target.files?.[0] ?? null)} />
      </label>
      {file && !busy && (
        <button type="button" onClick={() => pick(null)} className="inline-flex items-center gap-1 text-sm text-muted hover:text-danger">
          <X className="size-4" aria-hidden /> Dosyayı kaldır
        </button>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          İndirme bağlantısı <span className="text-xs font-normal text-muted">(isteğe bağlı; masaüstü sürüm için)</span>
          <input name="downloadUrl" type="url" maxLength={300} placeholder="https://… (itch.io, GitHub Releases)" disabled={busy} className={`${inputClass} mt-1.5`} />
        </label>
        <label className="block text-sm font-medium">
          Sürüm notu <span className="text-xs font-normal text-muted">(isteğe bağlı)</span>
          <input name="notes" maxLength={1000} placeholder="Bu sürümde neler değişti?" disabled={busy} className={`${inputClass} mt-1.5`} />
        </label>
      </div>

      {busy && (
        <div>
          <div className="mb-1.5 flex justify-between text-xs text-muted">
            <span>{progress! < 100 ? "Yükleniyor…" : "Dosyalar denetleniyor…"}</span>
            <span className="font-mono">%{progress}</span>
          </div>
          <div className="h-3 overflow-hidden rounded-sm border border-line-strong bg-surface-2 p-[2px]" role="progressbar" aria-valuenow={progress!} aria-valuemin={0} aria-valuemax={100} aria-label="Yükleme ilerlemesi">
            <div className="xp-fill h-full rounded-[1px]" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}
      {result && <Alert kind={result.ok ? "success" : "error"}>{result.message}</Alert>}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy} aria-busy={busy}>
          <Rocket className="size-4" aria-hidden /> {busy ? "Teslim ediliyor…" : "Yeni sürüm teslim et"}
        </Button>
        {busy && (
          <Button type="button" variant="ghost" onClick={() => xhrRef.current?.abort()}>
            İptal
          </Button>
        )}
      </div>
    </form>
  );
}
