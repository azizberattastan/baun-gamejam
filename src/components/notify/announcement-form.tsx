"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock, FileText, Send } from "lucide-react";
import { AUDIENCE_KEYS, AUDIENCE_LABELS } from "@/lib/notify-rules";
import { saveAnnouncementAction } from "@/server/actions/notify";
import { SubmitButton, useFormAction } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { Alert, cn } from "@/components/ui/primitives";

export type AnnouncementFormValue = {
  id: string; title: string; body: string; audience: string[]; isPublic: boolean; sendEmail: boolean; pinned: boolean; publishAtLocal: string;
};

const MODES = [
  { value: "now", label: "Şimdi yayınla", icon: Send, hint: "Hedef kitleye hemen bildirilir." },
  { value: "schedule", label: "Planla", icon: CalendarClock, hint: "Seçtiğin zamanda kendiliğinden yayınlanır." },
  { value: "draft", label: "Taslak", icon: FileText, hint: "Kimse görmez; sonra düzenleyip yayınlarsın." },
] as const;

/**
 * Duyuru formu. `locked`: duyuru zaten dağıtıldıysa hedef kitle ve zaman değiştirilemez,
 * yalnızca metin ve görünürlük düzeltilebilir.
 */
export function AnnouncementForm({ eventId, initial, locked }: { eventId: string; initial?: AnnouncementFormValue; locked?: boolean }) {
  const { state, action, pending, onSubmit } = useFormAction(saveAnnouncementAction.bind(null, eventId));
  const [mode, setMode] = useState<(typeof MODES)[number]["value"]>(initial?.publishAtLocal ? "schedule" : initial ? "draft" : "now");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok && !initial) form.current?.reset(); // yeni duyuru gönderildi: formu temizle
  }, [state, initial]);

  return (
    <form ref={form} action={action} onSubmit={onSubmit} noValidate className="space-y-4">
      <input type="hidden" name="id" value={initial?.id ?? ""} />
      <label className="block text-sm font-medium">Başlık
        <input name="title" defaultValue={initial?.title} required maxLength={120} placeholder="ör. Açılış töreni saati değişti" className={`${inputClass} mt-1.5`} />
      </label>
      <label className="block text-sm font-medium">Metin
        <textarea name="body" defaultValue={initial?.body} required rows={4} maxLength={4000} className={`${inputClass} mt-1.5`} />
      </label>

      {!locked && (
        <fieldset>
          <legend className="text-sm font-medium">Hedef kitle <span className="font-normal text-muted">(hiçbiri seçilmezse etkinlikle ilişkili herkes)</span></legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {AUDIENCE_KEYS.map((k) => (
              <label key={k} className="relative">
                <input type="checkbox" name="audience" value={k} defaultChecked={initial?.audience.includes(k)} className="peer sr-only" />
                <span className="inline-flex cursor-pointer items-center rounded-lg border border-line-strong bg-surface-2 px-3 py-1.5 text-sm text-muted transition-colors hover:text-fg peer-checked:border-primary peer-checked:bg-primary/15 peer-checked:text-primary peer-focus-visible:ring-2 peer-focus-visible:ring-primary">
                  {AUDIENCE_LABELS[k]}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {!locked && <label className="flex items-center gap-2"><input type="checkbox" name="sendEmail" defaultChecked={initial?.sendEmail} className="size-4 accent-[var(--primary)]" /> E-postayla da gönder</label>}
        <label className="flex items-center gap-2"><input type="checkbox" name="isPublic" defaultChecked={initial?.isPublic} className="size-4 accent-[var(--primary)]" /> Etkinlik sayfasında herkese göster</label>
        <label className="flex items-center gap-2"><input type="checkbox" name="pinned" defaultChecked={initial?.pinned} className="size-4 accent-[var(--primary)]" /> Üste sabitle</label>
      </div>

      {locked ? (
        <input type="hidden" name="mode" value="draft" />
      ) : (
        <fieldset>
          <legend className="text-sm font-medium">Yayın</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {MODES.map((m) => (
              <label key={m.value} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 transition-colors", mode === m.value ? "border-primary bg-primary/10" : "border-line hover:border-line-strong")}>
                <input type="radio" name="mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} className="sr-only" />
                <m.icon className={cn("mt-0.5 size-5 shrink-0", mode === m.value ? "text-primary" : "text-muted")} aria-hidden />
                <span><span className="block text-sm font-semibold">{m.label}</span><span className="block text-xs text-muted">{m.hint}</span></span>
              </label>
            ))}
          </div>
          {mode === "schedule" && (
            <label className="mt-3 block text-sm font-medium">Yayın zamanı
              <input type="datetime-local" name="publishAt" defaultValue={initial?.publishAtLocal} required className={`${inputClass} mt-1.5 max-w-xs`} />
            </label>
          )}
        </fieldset>
      )}

      {state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}
      <SubmitButton pending={pending} pendingText="Kaydediliyor…">
        {locked ? "Düzeltmeyi kaydet" : mode === "now" ? "Yayınla" : mode === "schedule" ? "Planla" : "Taslağı kaydet"}
      </SubmitButton>
    </form>
  );
}
