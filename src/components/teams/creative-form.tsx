"use client";

import { useState } from "react";
import { Lock, Save, Sparkles } from "lucide-react";
import { submitCreativeAction } from "@/server/actions/teams";
import { CREATIVE_LIMITS } from "@/lib/team-rules";
import { Field, SubmitButton, TextInput, inputClass, useFormAction } from "@/components/ui/form";
import { Alert, XpBar, cn } from "@/components/ui/primitives";

export type CreativeFieldView = { id: string; label: string; type: "CONCEPT" | "COLOR" | "SENTENCE" };

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Yaratıcı girdi formu. Sağdaki "ilham kartı" yazdıkça canlı güncellenir:
 * kavramlar etiket, renkler palet, cümle alıntı olarak görünür.
 */
export function CreativeForm({ eventId, fields, initial, locked }: { eventId: string; fields: CreativeFieldView[]; initial: Record<string, string>; locked: boolean }) {
  const { state, action, pending, onSubmit, fe } = useFormAction(submitCreativeAction.bind(null, eventId));
  const [values, setValues] = useState<Record<string, string>>(initial);
  const set = (id: string, v: string) => setValues((s) => ({ ...s, [id]: v }));

  const filled = fields.filter((f) => (values[f.id] ?? "").trim() !== "").length;
  const concepts = fields.filter((f) => f.type === "CONCEPT").map((f) => values[f.id]?.trim()).filter(Boolean);
  const colors = fields.filter((f) => f.type === "COLOR").map((f) => values[f.id]).filter((c): c is string => !!c && HEX.test(c));
  const sentences = fields.filter((f) => f.type === "SENTENCE").map((f) => values[f.id]?.trim()).filter(Boolean);
  const gradient = colors.length > 1 ? `linear-gradient(135deg, ${colors.join(", ")})` : colors[0];

  return (
    <form action={action} onSubmit={onSubmit} className="grid gap-6 lg:grid-cols-[1fr_340px]" noValidate>
      <div className="space-y-5 rounded-2xl border border-line bg-surface p-6">
        {locked && (
          <Alert kind="warning" title="Son tarih geçti">
            Girdilerin kilitlendi; artık düzenlenemez.
          </Alert>
        )}
        {state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}
        {fields.map((f) => (
          <Field key={f.id} label={f.label} name={`f:${f.id}`} required error={fe[f.id]} hint={f.type === "CONCEPT" ? "Tek bir kavram: en fazla 3 kelime." : f.type === "SENTENCE" ? "Oyununa ilham verecek tek bir cümle." : undefined}>
            {(p) =>
              f.type === "COLOR" ? (
                <div className="flex items-center gap-3">
                  <input
                    {...p}
                    name={values[f.id] ? p.name : undefined}
                    type="color"
                    value={HEX.test(values[f.id] ?? "") ? values[f.id] : "#8b5cf6"}
                    onChange={(e) => set(f.id, e.target.value)}
                    disabled={locked}
                    className="h-11 w-16 cursor-pointer rounded-lg border border-line-strong bg-bg-elev p-1 disabled:cursor-not-allowed"
                  />
                  {values[f.id] ? (
                    <>
                      <span className="font-mono text-sm uppercase text-muted">{values[f.id]}</span>
                      {!locked && (
                        <button type="button" onClick={() => set(f.id, "")} className="text-xs text-muted underline hover:text-fg">
                          temizle
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-sm text-muted">Henüz seçilmedi</span>
                  )}
                  {/* Renk seçilmediyse boş gönder: tarayıcının varsayılan rengi "girdi" sayılmasın */}
                  {!values[f.id] && <input type="hidden" name={`f:${f.id}`} value="" />}
                </div>
              ) : f.type === "SENTENCE" ? (
                <textarea {...p} rows={2} maxLength={CREATIVE_LIMITS.SENTENCE.max} value={values[f.id] ?? ""} onChange={(e) => set(f.id, e.target.value)} disabled={locked} className={inputClass} />
              ) : (
                <TextInput {...p} maxLength={CREATIVE_LIMITS.CONCEPT.max} value={values[f.id] ?? ""} onChange={(e) => set(f.id, e.target.value)} disabled={locked} placeholder="ör. yankı, kayıp anahtar" />
              )
            }
          </Field>
        ))}
        {!locked && (
          <SubmitButton pending={pending} pendingText="Kaydediliyor…">
            <Save className="size-4" aria-hidden /> Girdilerimi kaydet
          </SubmitButton>
        )}
      </div>

      <aside className="lg:sticky lg:top-24 lg:self-start">
        <div className="hud-frame">
          <div className="hud space-y-4 p-5">
            <XpBar value={filled} max={fields.length} label="Tamamlanan girdi" />
            <div>
              <p className="pixel-label text-accent">İlham kartın</p>
              <div className="mt-3 overflow-hidden rounded-xl border border-line">
                <div className={cn("grid h-24 place-items-center", !gradient && "bg-surface-2")} style={gradient ? { background: gradient } : undefined} aria-hidden>
                  {!gradient && <Sparkles className="size-6 text-muted" />}
                </div>
                <div className="space-y-3 p-4">
                  <div className="flex min-h-7 flex-wrap gap-2">
                    {concepts.length ? (
                      concepts.map((c, i) => (
                        <span key={i} className="rounded-md bg-primary/12 px-2.5 py-1 font-display text-sm text-primary">
                          {c}
                        </span>
                      ))
                    ) : (
                      <span className="text-sm text-muted">Kavramların burada görünecek.</span>
                    )}
                  </div>
                  {sentences.map((s, i) => (
                    <p key={i} className="border-l-2 border-accent pl-3 text-sm italic text-muted">
                      “{s}”
                    </p>
                  ))}
                </div>
              </div>
            </div>
            <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden /> Girdilerin takımlar oluşturulana kadar kimseye gösterilmez; sonrasında yalnızca kendi takımın görür.
            </p>
          </div>
        </div>
      </aside>
    </form>
  );
}
