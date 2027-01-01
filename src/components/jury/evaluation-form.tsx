"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Lock, Save, ShieldCheck } from "lucide-react";
import { initialActionState } from "@/lib/errors";
import { criterionPercent, evaluationTotal } from "@/lib/jury-rules";
import { saveEvaluationAction } from "@/server/actions/jury";
import { SubmitButton } from "@/components/ui/form";
import { inputClass } from "@/components/ui/styles";
import { Alert, cn } from "@/components/ui/primitives";

export type FormCriterion = { id: string; name: string; description: string | null; weight: number; minScore: number; maxScore: number };

const range = (min: number, max: number) => Array.from({ length: max - min + 1 }, (_, i) => min + i);

/** Puan göstergesi: 0-100 arası toplam, dolan çubukla. */
function TotalGauge({ total, scored, count }: { total: number; scored: number; count: number }) {
  return (
    <div className="rounded-xl border border-line-strong bg-surface-2 p-4" aria-live="polite">
      <div className="flex items-end justify-between gap-3">
        <div>
          <p lang="en" className="pixel-label text-muted">Score</p>
          <p className="font-pixel text-5xl leading-none text-primary">{total.toFixed(total % 1 ? 1 : 0)}<span className="text-2xl text-muted"> / 100</span></p>
        </div>
        <p className="text-right text-xs text-muted">{scored} / {count} kriter<br />puanlandı</p>
      </div>
      <div className="mt-3 h-3 overflow-hidden rounded-sm border border-line-strong bg-surface p-[2px]">
        <div className="xp-fill h-full rounded-[1px] transition-[width] duration-300" style={{ width: `${Math.min(100, total)}%` }} />
      </div>
    </div>
  );
}

/**
 * Jüri değerlendirme formu. Puanlar değiştikçe ağırlıklı toplam anında güncellenir (aynı kural
 * sunucuda yeniden hesaplanır). "Taslağı kaydet" eksik kriterle de çalışır; "Onayla" tüm kriterleri
 * ve yazılı geri bildirimi ister ve değerlendirmeyi kilitler.
 */
export function EvaluationForm({
  gameId, criteria, initial, locked, lockReason,
}: {
  gameId: string;
  criteria: FormCriterion[];
  initial: { scores: Record<string, number>; feedback: string; privateNote: string };
  locked: boolean;
  lockReason?: string;
}) {
  const [state, dispatch, pending] = useActionState(saveEvaluationAction.bind(null, gameId), initialActionState);
  const [scores, setScores] = useState<Record<string, number>>(initial.scores);
  const [intent, setIntent] = useState<"draft" | "submit">("draft");
  const total = evaluationTotal(criteria, scores);
  const scored = criteria.filter((c) => c.id in scores).length;

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const wants = submitter?.value === "submit" ? "submit" : "draft";
    if (wants === "submit" && !window.confirm("Değerlendirme onaylanınca kilitlenir ve puanları değiştiremezsin. Onaylıyor musun?")) return;
    setIntent(wants);
    const fd = new FormData(e.currentTarget);
    fd.set("intent", wants);
    startTransition(() => dispatch(fd));
  };
  const set = (id: string, raw: string) =>
    setScores((prev) => {
      const next = { ...prev };
      if (raw === "" || !/^\d+$/.test(raw)) delete next[id];
      else next[id] = Number(raw);
      return next;
    });

  return (
    <form onSubmit={onSubmit} action={dispatch} noValidate className="space-y-5">
      <TotalGauge total={total} scored={scored} count={criteria.length} />
      {locked && (
        <Alert kind="info" title={lockReason ?? "Bu değerlendirme kilitli."}>
          <span className="inline-flex items-center gap-1"><Lock className="size-3.5" aria-hidden /> Puanlar salt okunur gösteriliyor.</span>
        </Alert>
      )}

      <ol className="space-y-4">
        {criteria.map((c, i) => {
          const values = range(c.minScore, c.maxScore);
          const value = scores[c.id];
          const compact = values.length <= 11;
          return (
            <li key={c.id}>
              <fieldset disabled={locked} className="rounded-xl border border-line bg-surface p-4 disabled:opacity-90">
                <legend className="sr-only">{c.name}</legend>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-display text-lg"><span className="mr-2 font-pixel text-muted">{String(i + 1).padStart(2, "0")}</span>{c.name}</p>
                  <p className="text-xs text-muted">
                    ağırlık <b className="text-fg">%{c.weight}</b> · aralık {c.minScore}–{c.maxScore}
                    {value !== undefined && <> · katkı <b className="text-primary">{((criterionPercent(c, value) * c.weight) / 100).toFixed(1)}</b></>}
                  </p>
                </div>
                {c.description && <p className="mt-1 text-sm text-muted">{c.description}</p>}
                {compact ? (
                  <div role="radiogroup" aria-label={`${c.name} puanı`} className="mt-3 flex flex-wrap gap-1.5">
                    {values.map((n) => (
                      <label key={n} className="relative">
                        <input type="radio" name={`score_${c.id}`} value={n} checked={value === n} onChange={() => set(c.id, String(n))} className="peer sr-only" />
                        <span className={cn(
                          "grid h-10 min-w-10 cursor-pointer place-items-center rounded-md border px-2 font-pixel text-xl transition-colors",
                          "border-line-strong bg-surface-2 text-muted hover:border-primary hover:text-fg",
                          "peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-ink peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-surface",
                          "peer-disabled:cursor-default peer-disabled:hover:border-line-strong",
                        )}>{n}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 flex items-center gap-3">
                    <input type="range" min={c.minScore} max={c.maxScore} step={1} value={value ?? c.minScore} onChange={(e) => set(c.id, e.target.value)} aria-label={`${c.name} puanı (kaydırıcı)`} className="h-2 flex-1 accent-[var(--primary)]" />
                    <input type="number" name={`score_${c.id}`} min={c.minScore} max={c.maxScore} step={1} value={value ?? ""} onChange={(e) => set(c.id, e.target.value)} placeholder="—" aria-label={`${c.name} puanı`} className={`${inputClass} w-24 text-center font-pixel text-xl`} />
                  </div>
                )}
                {value === undefined && !locked && <p className="mt-2 text-xs text-warning">Henüz puanlanmadı</p>}
              </fieldset>
            </li>
          );
        })}
      </ol>

      <label className="block text-sm font-medium">
        Takıma geri bildirim <span className="text-danger" aria-hidden>*</span>
        <span className="ml-1 text-xs font-normal text-muted">(sonuçlar açıklanınca takıma, adın olmadan gösterilir; onay için en az 20 karakter)</span>
        <textarea name="feedback" defaultValue={initial.feedback} rows={5} maxLength={3000} disabled={locked} placeholder="Güçlü yönler, geliştirilebilecek noktalar, öneriler…" className={`${inputClass} mt-1.5`} />
      </label>
      <label className="block text-sm font-medium">
        Özel not <span className="text-xs font-normal text-muted">(isteğe bağlı; yalnızca sen ve organizatörler görür)</span>
        <textarea name="privateNote" defaultValue={initial.privateNote} rows={2} maxLength={2000} disabled={locked} className={`${inputClass} mt-1.5`} />
      </label>

      {state.message && <Alert kind={state.ok ? "success" : "error"}>{state.message}</Alert>}

      {!locked && (
        <div className="flex flex-wrap gap-3">
          <SubmitButton name="intent" value="draft" variant="secondary" pending={pending && intent === "draft"} disabled={pending} pendingText="Kaydediliyor…">
            <Save className="size-4" aria-hidden /> Taslağı kaydet
          </SubmitButton>
          <SubmitButton name="intent" value="submit" pending={pending && intent === "submit"} disabled={pending} pendingText="Onaylanıyor…">
            <ShieldCheck className="size-4" aria-hidden /> Onayla ve kilitle
          </SubmitButton>
        </div>
      )}
    </form>
  );
}
