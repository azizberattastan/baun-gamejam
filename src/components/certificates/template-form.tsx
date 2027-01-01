"use client";

import { useRef, useState } from "react";
import { Eye, FileText } from "lucide-react";
import { CERTIFICATE_META, DESIGN_LABELS, type CertificateDesign, type CertificateKindKey, type CertificateTemplateData } from "@/lib/certificate-rules";
import { renderTemplate } from "@/lib/notify-rules";
import { saveCertificateTemplateAction } from "@/server/actions/certificates";
import { SubmitButton, useFormAction } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { Alert, buttonClass } from "@/components/ui/primitives";

/** Belge şablonu ve verilme koşulları. Metin, örnek verilerle canlı gösterilir; asıl görünüm PDF ön izlemesindedir. */
export function CertificateTemplateForm({ eventId, eventName, kind, template, eventThreshold }: { eventId: string; eventName: string; kind: CertificateKindKey; template: CertificateTemplateData; eventThreshold: number }) {
  const { state, action, pending, onSubmit } = useFormAction(saveCertificateTemplateAction.bind(null, eventId, kind));
  const meta = CERTIFICATE_META[kind];
  const [title, setTitle] = useState(template.title);
  const [body, setBody] = useState(template.body);
  const area = useRef<HTMLTextAreaElement>(null);
  const sample: Record<string, string> = { ...meta.sample, etkinlik: eventName };

  const insert = (name: string) => {
    const el = area.current;
    const token = `{{${name}}}`;
    const start = el?.selectionStart ?? body.length, end = el?.selectionEnd ?? body.length;
    setBody(body.slice(0, start) + token + body.slice(end));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length); });
  };
  const check = (name: string, label: string, hint: string, on: boolean) => (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" name={name} defaultChecked={on} className="mt-0.5 size-4 accent-[var(--primary)]" />
      <span><span className="block font-semibold">{label}</span><span className="block text-xs text-muted">{hint}</span></span>
    </label>
  );

  return (
    <form action={action} onSubmit={onSubmit} noValidate className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-4">
          <label className="block text-sm font-medium">Belge başlığı<input name="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} className={`${inputClass} mt-1.5`} /></label>
          <label className="block text-sm font-medium">Belge metni<textarea ref={area} name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={5} maxLength={600} className={`${inputClass} mt-1.5`} /></label>
          <div>
            <p className="text-xs font-medium text-muted">Değişkenler (tıklayınca metne eklenir)</p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {Object.entries(meta.variables).map(([name, desc]) => (
                <li key={name}><button type="button" onClick={() => insert(name)} title={desc} className="rounded-md border border-line-strong bg-surface-2 px-2 py-1 font-mono text-xs hover:border-primary hover:text-primary">{`{{${name}}}`}</button></li>
              ))}
            </ul>
          </div>
        </div>
        <div className="flex flex-col justify-center rounded-xl border-2 border-line-strong bg-surface-2/60 p-6 text-center" aria-live="polite">
          <p className="flex items-center justify-center gap-1.5 text-xs font-medium text-muted"><Eye className="size-3.5" aria-hidden /> Örnek verilerle</p>
          <p className="mt-3 font-display text-2xl text-primary">{renderTemplate(title, sample) || "—"}</p>
          <p className="mt-3 text-lg font-semibold">{sample.ad_soyad}</p>
          <p className="mt-2 break-words text-sm leading-relaxed text-muted">{renderTemplate(body, sample)}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {[1, 2].map((n) => (
          <fieldset key={n} className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
            <legend className="px-1 text-sm font-medium">{n}. imza <span className="text-xs font-normal text-muted">(isteğe bağlı)</span></legend>
            <label className="block text-xs font-medium">Ad soyad<input name={`signer${n}Name`} defaultValue={(n === 1 ? template.signer1Name : template.signer2Name) ?? ""} maxLength={60} className={`${inputClass} mt-1`} /></label>
            <label className="block text-xs font-medium">Unvan<input name={`signer${n}Title`} defaultValue={(n === 1 ? template.signer1Title : template.signer2Title) ?? ""} maxLength={60} className={`${inputClass} mt-1`} /></label>
          </fieldset>
        ))}
      </div>

      <div className="grid gap-4 rounded-xl border border-line p-4 sm:grid-cols-2">
        <label className="block text-sm font-medium">Tasarım
          <select name="design" defaultValue={template.design} className={`${inputClass} mt-1.5`}>{(Object.keys(DESIGN_LABELS) as CertificateDesign[]).map((d) => <option key={d} value={d}>{DESIGN_LABELS[d]}</option>)}</select>
          <span className="mt-1 block text-xs font-normal text-muted">Renkler etkinliğin görsel temasından gelir.</span>
        </label>
        {kind === "PARTICIPANT" && (
          <label className="block text-sm font-medium">En düşük devam oranı (%)
            <input type="number" name="minAttendance" min={0} max={100} defaultValue={template.minAttendance ?? ""} placeholder={String(eventThreshold)} className={`${inputClass} mt-1.5`} />
            <span className="mt-1 block text-xs font-normal text-muted">Boş bırakılırsa etkinliğin devam eşiği (%{eventThreshold}) geçerlidir.</span>
          </label>
        )}
        {(kind === "INSTRUCTOR" || kind === "ASSISTANT_INSTRUCTOR" || kind === "JURY") && (
          <label className="block text-sm font-medium">{kind === "JURY" ? "En az onaylı değerlendirme" : "En az eğitim sayısı"}
            <input type="number" name="minCount" min={1} max={100} defaultValue={template.minCount} className={`${inputClass} mt-1.5`} />
          </label>
        )}
        {kind === "PARTICIPANT" && check("requireSubmission", "Oyun teslimi şart", "Takımı oyun teslim etmeyen katılımcıya belge verilmez.", template.requireSubmission)}
        {check("enabled", "Bu belge türü açık", "Kapalıyken yeni belge verilmez; verilmiş belgeler geçerli kalır.", template.enabled)}
        {check("autoIssue", "Koşulu sağlayana kendiliğinden ver", "Açıkken koşullar dakikada bir denetlenir; uygun kişilere belge tanımlanır ve bildirilir.", template.autoIssue)}
      </div>

      {state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending={pending} pendingText="Kaydediliyor…">Şablonu kaydet</SubmitButton>
        <a href={`/api/certificates/preview?etkinlik=${eventId}&tur=${kind}`} target="_blank" rel="noopener" className={buttonClass("secondary", "md")}><FileText className="size-4" aria-hidden /> PDF ön izleme</a>
        <span className="text-xs text-muted">Ön izleme, kaydedilmiş şablonu kullanır.</span>
      </div>
    </form>
  );
}
