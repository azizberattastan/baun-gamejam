import Link from "next/link";
import { Award, BellRing, CheckCircle2, CircleDashed, Gavel, Lock, Medal, PencilLine, Scale, Settings2, ShieldAlert, Trophy, Vote } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { AWARD_KIND_LABELS, evaluationTotal, hasConflict, pairKey, placeLabel } from "@/lib/jury-rules";
import {
  finalizeResultsAction, remindJurorsAction, reopenSelectedEvaluationAction, saveAwardCategoriesAction, saveJuryCriteriaAction, saveVoteWindowAction,
  setSpecialAwardAction, unfinalizeResultsAction,
} from "@/server/actions/jury";
import { toLocalInput } from "@/server/services/event-admin";
import { getJuryBoard } from "@/server/services/jury";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, XpBar, cn } from "@/components/ui/primitives";

export const metadata = { title: "Jüri ve sonuçlar" };
export const dynamic = "force-dynamic";

const VOTE = { unscheduled: ["Oylama yok", "neutral"], before: ["Oylama başlamadı", "neutral"], open: ["Oylama açık", "success"], closed: ["Oylama kapandı", "accent"] } as const;

function Card({ id, icon, title, desc, children, open }: { id: string; icon: React.ReactNode; title: string; desc?: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details id={id} open={open} className="group scroll-mt-24 rounded-2xl border border-line bg-surface">
      <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-5">
        <span className="flex items-center gap-2 font-display text-lg">{icon} {title}</span>
        {desc && <span className="text-sm text-muted">{desc}</span>}
      </summary>
      <div className="space-y-4 border-t border-line p-5">{children}</div>
    </details>
  );
}

export default async function ResultsAdminPage({ searchParams }: { searchParams: Promise<{ etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/sonuclar");
  const allowed = organizedEventIds(user);
  const events = await db.event.findMany({ where: allowed === "ALL" ? {} : { id: { in: allowed } }, select: { id: true, name: true }, orderBy: { applicationStart: "desc" } });
  if (events.length === 0) {
    return <EmptyState icon={<Gavel className="size-7" />} title="Bu sayfaya erişimin yok">Jüri sürecini ve sonuçları yalnızca organizatörler yönetir.</EmptyState>;
  }
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const b = await getJuryBoard(user, eventId);
  const { event } = b;
  const finalized = !!event.resultsFinalizedAt;
  const jurorIds = b.jurors.map((j) => j.user.id);
  const expected = b.games.reduce((n, g) => n + jurorIds.filter((j) => !hasConflict(j, g.team.members.map((m) => m.userId))).length, 0);
  const done = expected - b.missing.length;
  const evalOf = new Map(b.evaluations.map((e) => [pairKey(e.gameId, e.jurorId), e]));
  const gameOf = new Map(b.games.map((g) => [g.id, g]));
  const totalVotes = [...b.voteCount.values()].reduce((a, n) => a + n, 0);
  const weightSum = b.rules.reduce((s, c) => s + c.weight, 0);
  const configLocked = finalized ? "Sonuçlar kesinleştirildi; ayarlar kilitli." : null;
  const criteriaLocked = configLocked ?? (b.lockedBySubmissions > 0 ? `Onaylanmış ${b.lockedBySubmissions} değerlendirme var; kriterler kilitli (onaylı değerlendirmeler korunur).` : null);
  const submittedEvals = b.evaluations.filter((e) => e.status === "SUBMITTED" && gameOf.has(e.gameId) && jurorIds.includes(e.jurorId));
  const stage = b.visible ? ["Sonuçlar açıklandı", "success"] as const
    : finalized ? ["Kesinleşti · açıklanmayı bekliyor", "accent"] as const
    : b.blocked ? ["Teslim süresi bekleniyor", "neutral"] as const
    : ["Değerlendirme sürüyor", "primary"] as const;
  // Kesinleşmişse kalıcı sonuç, değilse onaylı değerlendirmelerden anlık ön izleme
  const rows = finalized
    ? b.results.map((r) => ({ gameId: r.gameId, rank: r.rank, finalScore: Number(r.finalScore), jurorCount: r.jurorCount, votes: r.voteCount, tieBreak: r.tieBreak }))
    : b.ranking.map((r) => ({ gameId: r.gameId, rank: r.rank, finalScore: r.finalScore, jurorCount: r.jurorCount, votes: r.votes, tieBreak: r.tieBreak }));

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">Jury room</p>
        <h1 className="mt-2 font-display text-3xl">Jüri ve sonuçlar</h1>
        <p className="mt-1 text-muted">Kriterler, jüri ilerlemesi, halk oylaması, ödüller ve sonuçların kesinleştirilmesi.</p>
      </div>

      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => (
          <Link key={e.id} href={`/panel/sonuclar?etkinlik=${e.id}`} aria-current={e.id === eventId ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {e.name}
          </Link>
        ))}
      </nav>

      {/* ───────── Durum ───────── */}
      <section className="hud-frame" aria-label="Durum özeti">
        <div className="hud space-y-5 p-6">
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={stage[1]}>{stage[0]}</Badge>
            <Badge tone={VOTE[b.voteState][1]}>{VOTE[b.voteState][0]}</Badge>
            <span className="text-sm text-muted">
              Teslim bitişi {fmtDate(event.jamEnd, true)} · Sonuç açıklama {event.resultsAt ? fmtDate(event.resultsAt, true) : "belirlenmedi (kesinleşince hemen açıklanır)"}
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            {[["Jüri üyesi", b.jurors.length], ["Teslim edilen oyun", b.games.length], ["Onaylı değerlendirme", `${done}/${expected}`], ["Halk oyu", totalVotes]].map(([k, v]) => (
              <div key={k as string} className="rounded-lg bg-surface-2 px-2 py-3">
                <dd className="font-pixel text-2xl text-primary">{v}</dd>
                <dt className="mt-1 text-xs text-muted">{k}</dt>
              </div>
            ))}
          </dl>
          <XpBar value={done} max={expected} label="Jüri ilerlemesi" />
        </div>
      </section>

      {b.jurors.length === 0 && (
        <Alert kind="warning" title="Bu etkinliğe jüri üyesi atanmadı.">
          Jüri üyelerini <Link href={`/panel/etkinlikler/${eventId}#ekip`} className="font-semibold text-primary hover:underline">Etkinlik yönetimi → Ekip</Link> bölümünden ata.
        </Alert>
      )}
      {b.rules.length === 0 && <Alert kind="warning" title="Jüri kriterleri tanımlanmadı.">Aşağıdaki “Jüri kriterleri” bölümünden kriterleri, puan aralıklarını ve ağırlıkları belirle.</Alert>}

      {/* ───────── Jüri ilerlemesi ───────── */}
      <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="ilerleme">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="ilerleme" className="flex items-center gap-2 font-display text-xl"><Scale className="size-5 text-primary" aria-hidden /> Jüri ilerlemesi</h2>
          {b.missing.length > 0 && !b.blocked && (
            <ActionForm action={remindJurorsAction.bind(null, eventId)} inline size="sm" variant="secondary" submitLabel={<><BellRing className="size-4" aria-hidden /> Eksiklere hatırlatma gönder</>} />
          )}
        </div>
        {b.games.length === 0 || b.jurors.length === 0 ? (
          <p className="mt-4 text-sm text-muted">Teslim edilmiş oyun ve atanmış jüri üyesi olduğunda ilerleme tablosu burada görünür.</p>
        ) : (
          <>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm">
                <caption className="sr-only">Her jüri üyesinin her oyun için değerlendirme durumu ve verdiği toplam puan</caption>
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th scope="col" className="border-b border-line py-2 pr-3 font-medium">Oyun</th>
                    {b.jurors.map((j) => (
                      <th key={j.user.id} scope="col" className="border-b border-line px-2 py-2 text-center font-medium">
                        {j.user.firstName} {j.user.lastName.slice(0, 1)}.
                        {j.title && <span className="block font-normal">{j.title}</span>}
                      </th>
                    ))}
                    <th scope="col" className="border-b border-line py-2 pl-3 text-right font-medium">Ortalama</th>
                  </tr>
                </thead>
                <tbody>
                  {b.games.map((g) => {
                    const agg = b.aggregates.find((a) => a.gameId === g.id);
                    return (
                      <tr key={g.id}>
                        <th scope="row" className="border-b border-line py-3 pr-3 text-left font-normal">
                          <span className="font-semibold">{g.title}</span>
                          <span className="block text-xs text-muted">{g.team.name} · v{g.finalSubmission?.version}{g.status !== "PUBLISHED" && " · yayınlanmadı"}</span>
                        </th>
                        {b.jurors.map((j) => {
                          const ev = evalOf.get(pairKey(g.id, j.user.id));
                          const conflict = hasConflict(j.user.id, g.team.members.map((m) => m.userId));
                          return (
                            <td key={j.user.id} className="border-b border-line px-2 py-3 text-center">
                              {conflict ? (
                                <span className="inline-flex items-center gap-1 text-xs text-muted" title="Çıkar çatışması: kendi takımı"><ShieldAlert className="size-3.5" aria-hidden /> muaf</span>
                              ) : ev?.status === "SUBMITTED" ? (
                                <span className="inline-flex items-center gap-1 font-pixel text-xl text-success" title={`Onaylandı: ${fmtDate(ev.submittedAt, true)}`}>
                                  <CheckCircle2 className="size-4" aria-hidden /> {evaluationTotal(b.rules, Object.fromEntries(ev.scores.map((s) => [s.criterionId, s.score])))}
                                </span>
                              ) : ev ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent"><PencilLine className="size-3.5" aria-hidden /> taslak</span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-warning"><CircleDashed className="size-3.5" aria-hidden /> bekliyor</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="border-b border-line py-3 pl-3 text-right font-pixel text-xl text-primary">{agg ? agg.finalScore : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted">Puanları yalnızca jüri üyesinin kendisi girer; organizatör puan değiştiremez, yalnızca onaylı değerlendirmeyi gerekçeyle yeniden açabilir.</p>

            {submittedEvals.length > 0 && !finalized && (
              <details className="mt-4 rounded-xl border border-line bg-surface-2/50">
                <summary className="cursor-pointer p-4 text-sm font-medium">Onaylı bir değerlendirmeyi yeniden aç</summary>
                <ActionForm action={reopenSelectedEvaluationAction} submitLabel="Yeniden aç" size="sm" variant="secondary" resetOnSuccess className="grid items-end gap-3 border-t border-line p-4 sm:grid-cols-[1fr_1.5fr_auto]"
                  confirm="Değerlendirme taslağa döner; jüri üyesi düzenleyip yeniden onaylamalıdır. Emin misin?">
                  <label className="block text-sm font-medium">Değerlendirme
                    <select name="evaluationId" required defaultValue="" className={`${inputClass} mt-1.5`}>
                      <option value="" disabled>Seç…</option>
                      {submittedEvals.map((e) => {
                        const j = b.jurors.find((x) => x.user.id === e.jurorId)!;
                        return <option key={e.id} value={e.id}>{gameOf.get(e.gameId)!.title} — {j.user.firstName} {j.user.lastName}</option>;
                      })}
                    </select>
                  </label>
                  <label className="block text-sm font-medium">Gerekçe<input name="reason" required maxLength={300} placeholder="ör. Jüri üyesi yanlış oyunu puanladığını bildirdi" className={`${inputClass} mt-1.5`} /></label>
                </ActionForm>
              </details>
            )}
          </>
        )}
      </section>

      {/* ───────── Sıralama ───────── */}
      <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="siralama">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="siralama" className="flex items-center gap-2 font-display text-xl"><Trophy className="size-5 text-warning" aria-hidden /> {finalized ? "Kesinleşen sıralama" : "Sıralama ön izlemesi"}</h2>
          {b.visible && <Link href={`/etkinlikler/${event.slug}/sonuclar`} className="text-sm font-semibold text-primary hover:underline">Herkese açık sonuç sayfası</Link>}
        </div>
        {!finalized && <p className="mt-1 text-sm text-muted">Yalnızca onaylanmış değerlendirmelerden hesaplanır; kesinleştirene kadar değişebilir ve yalnızca organizatörler görür.</p>}
        {rows.length === 0 ? (
          <p className="mt-4 text-sm text-muted">Henüz onaylanmış değerlendirme yok.</p>
        ) : (
          <ol className="mt-4 space-y-2">
            {rows.map((r) => {
              const g = gameOf.get(r.gameId);
              return (
                <li key={r.gameId} className={cn("grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 rounded-xl border p-3", r.rank === 1 ? "border-warning/50 bg-warning/5" : "border-line")}>
                  <span className={cn("grid size-11 place-items-center rounded-lg font-pixel text-2xl", r.rank <= 3 ? "bg-primary text-primary-ink" : "bg-surface-2 text-muted")}>{r.rank}</span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{g?.title ?? "Silinmiş oyun"} <span className="font-normal text-muted">· {g?.team.name}</span></p>
                    <div className="mt-1.5 h-2 overflow-hidden rounded-sm bg-surface-2"><div className="xp-fill h-full" style={{ width: `${r.finalScore}%` }} /></div>
                    <p className="mt-1 text-xs text-muted">
                      {r.jurorCount} jüri · {r.votes} halk oyu
                      {r.tieBreak && <> · <span className="text-warning">eşitlik: {r.tieBreak}</span></>}
                    </p>
                  </div>
                  <span className="font-pixel text-3xl text-primary">{r.finalScore}</span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* ───────── Kesinleştirme ───────── */}
      <section className="hud-frame" aria-labelledby="kesinlestir">
        <div className="hud space-y-4 p-6">
          <h2 id="kesinlestir" className="flex items-center gap-2 font-display text-xl"><Lock className="size-5 text-primary" aria-hidden /> Sonuçları kesinleştir</h2>
          {b.visible ? (
            <Alert kind="success" title="Sonuçlar açıklandı.">Açıklanmış sonuçlar değiştirilemez. Kesinleştirme: {fmtDate(event.resultsFinalizedAt, true)}.</Alert>
          ) : finalized ? (
            <>
              <Alert kind="info" title={`Sonuçlar kesinleşti; ${event.resultsAt ? `${fmtDate(event.resultsAt, true)} tarihinde` : "hemen"} herkese açılacak.`}>
                O zamana kadar sonuçlar hiçbir genel sayfada ya da sorguda görünmez. Açıklanmadan önce gerekçeyle geri alabilirsin.
              </Alert>
              <ActionForm action={unfinalizeResultsAction.bind(null, eventId)} submitLabel="Kesinleştirmeyi geri al" variant="danger" size="sm" className="grid items-end gap-3 sm:grid-cols-[1fr_auto]"
                confirm="Kesinleşen sıralama ve hesaplanan ödüller silinecek; değerlendirmeler yeniden düzenlenebilir olacak. Emin misin?">
                <label className="block text-sm font-medium">Gerekçe<input name="reason" required maxLength={300} className={`${inputClass} mt-1.5`} /></label>
              </ActionForm>
            </>
          ) : (
            <>
              <ul className="grid gap-2 text-sm sm:grid-cols-2">
                {[
                  [!b.blocked, b.blocked ? "Teslim süresi henüz dolmadı" : "Teslim süresi doldu"],
                  [b.rules.length > 0 && weightSum === 100, b.rules.length ? `Kriter ağırlıkları toplamı ${weightSum}` : "Kriter tanımlanmadı"],
                  [b.missing.length === 0 && expected > 0, b.missing.length ? `${b.missing.length} değerlendirme eksik` : "Tüm değerlendirmeler onaylandı"],
                  [b.voteState === "closed" || b.voteState === "unscheduled" || !b.categories.some((c) => c.kind === "PUBLIC_VOTE"), b.voteState === "open" || b.voteState === "before" ? "Halk oylaması henüz bitmedi" : "Halk oylaması engel değil"],
                ].map(([ok, label]) => (
                  <li key={label as string} className="flex items-center gap-2">
                    {ok ? <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden /> : <CircleDashed className="size-4 shrink-0 text-warning" aria-hidden />}
                    <span className={ok ? "" : "text-muted"}>{label}</span>
                  </li>
                ))}
              </ul>
              <ActionForm action={finalizeResultsAction.bind(null, eventId)} submitLabel="Sonuçları kesinleştir" pendingText="Hesaplanıyor…"
                confirm="Nihai puanlar, sıralama ve ödüller şu anki onaylı değerlendirmelerden hesaplanıp kaydedilecek; değerlendirme ve oylama kapanacak. Emin misin?">
                {b.missing.length > 0 && (
                  <div className="space-y-3 rounded-xl border border-warning/40 bg-warning/5 p-4">
                    <label className="flex items-start gap-3 text-sm">
                      <input type="checkbox" name="allowIncomplete" className="mt-0.5 size-4 accent-[var(--warning)]" />
                      <span>Eksik değerlendirmelerle kesinleştir <span className="text-muted">(yalnızca onaylı olanlar hesaba katılır; her oyunun en az bir onaylı değerlendirmesi olmalı)</span></span>
                    </label>
                    <label className="block text-sm font-medium">Gerekçe<input name="note" maxLength={300} placeholder="ör. Bir jüri üyesi sağlık nedeniyle katılamadı" className={`${inputClass} mt-1.5`} /></label>
                  </div>
                )}
              </ActionForm>
            </>
          )}
        </div>
      </section>

      {/* ───────── Ödüller ───────── */}
      <section className="rounded-2xl border border-line bg-surface p-5" aria-labelledby="oduller">
        <h2 id="oduller" className="flex items-center gap-2 font-display text-xl"><Medal className="size-5 text-warning" aria-hidden /> Ödüller</h2>
        {b.categories.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Ödül kategorisi tanımlanmadı. Aşağıdaki “Ödül kategorileri” bölümünden ekle.</p>
        ) : (
          <ul className="mt-4 grid gap-3 lg:grid-cols-2">
            {b.categories.map((c) => (
              <li key={c.id} className="rounded-xl border border-line p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-display text-lg">{c.name}</p>
                  <Badge tone={c.kind === "SPECIAL" ? "accent" : c.kind === "PUBLIC_VOTE" ? "success" : "primary"}>{AWARD_KIND_LABELS[c.kind]}{c.kind === "RANKING" && ` · ilk ${c.places}`}</Badge>
                </div>
                {c.description && <p className="mt-1 text-sm text-muted">{c.description}</p>}
                {c.awards.length > 0 ? (
                  <ul className="mt-3 space-y-1 text-sm">
                    {c.awards.map((a) => (
                      <li key={a.id} className="flex items-center gap-2">
                        <Award className="size-4 shrink-0 text-warning" aria-hidden />
                        <span>{c.kind === "RANKING" && <b>{placeLabel(a.place)}: </b>}{a.game.title}{a.value !== null && <span className="text-muted"> · {Number(a.value)}{c.kind === "PUBLIC_VOTE" ? " oy" : " puan"}</span>}</span>
                      </li>
                    ))}
                    {c.kind === "SPECIAL" && c.awards[0]?.note && <li className="text-xs text-muted">Gerekçe: {c.awards[0].note}</li>}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-muted">{c.kind === "SPECIAL" ? "Henüz verilmedi." : "Kazanan, sonuçlar kesinleşince hesaplanır."}</p>
                )}
                {c.kind === "SPECIAL" && !b.visible && b.games.length > 0 && (
                  <ActionForm action={setSpecialAwardAction.bind(null, c.id)} submitLabel="Özel ödülü kaydet" size="sm" variant="secondary" className="mt-3 grid gap-2">
                    <label className="block text-xs font-medium">Oyun
                      <select name="gameId" defaultValue={c.awards[0]?.gameId ?? ""} className={`${inputClass} mt-1`}>
                        <option value="">— Verilmedi —</option>
                        {b.games.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
                      </select>
                    </label>
                    <label className="block text-xs font-medium">Gerekçe<input name="note" maxLength={300} defaultValue={c.awards[0]?.note ?? ""} className={`${inputClass} mt-1`} /></label>
                  </ActionForm>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ───────── Ayarlar ───────── */}
      <Card id="kriterler" icon={<Settings2 className="size-5 text-primary" aria-hidden />} title="Jüri kriterleri" desc={b.rules.length ? `${b.rules.length} kriter · ağırlık toplamı ${weightSum}` : "tanımlanmadı"} open={b.rules.length === 0}>
        <p className="text-sm text-muted">Her kriterin puan aralığı ve ağırlığı vardır; ağırlıkların toplamı 100 olmalı. Puan, aralığın alt sınırı 0 ve üst sınırı tam puan sayılarak ağırlıkla çarpılır.</p>
        {criteriaLocked && <Alert kind="info" title={criteriaLocked} />}
        {criteriaLocked ? (
          <ul className="divide-y divide-line rounded-xl border border-line text-sm">
            {b.criteria.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                <span><b>{c.name}</b>{c.description && <span className="text-muted"> — {c.description}</span>}</span>
                <span className="text-muted">ağırlık %{Number(c.weight)} · aralık {c.minScore}–{c.maxScore}</span>
              </li>
            ))}
          </ul>
        ) : (
        <ActionForm action={saveJuryCriteriaAction.bind(null, eventId)} submitLabel="Kriterleri kaydet" pendingText="Kaydediliyor…">
          <fieldset className="space-y-2">
            <div className="hidden gap-2 text-xs font-medium text-muted md:grid md:grid-cols-[1.2fr_1.6fr_90px_80px_80px_40px]">
              <span>Kriter</span><span>Açıklama (jüriye gösterilir)</span><span>Ağırlık %</span><span>En düşük</span><span>En yüksek</span><span>Sil</span>
            </div>
            {[...b.criteria, null].map((c, i) => (
              <div key={c?.id ?? "new"} className="grid gap-2 rounded-lg border border-line p-2 md:grid-cols-[1.2fr_1.6fr_90px_80px_80px_40px] md:items-center md:border-0 md:p-0">
                <input type="hidden" name="id" value={c?.id ?? ""} />
                <input name="name" defaultValue={c?.name ?? ""} maxLength={80} placeholder={c ? undefined : "Yeni kriter ekle…"} aria-label={`Kriter ${i + 1} adı`} className={inputClass} />
                <input name="description" defaultValue={c?.description ?? ""} maxLength={200} aria-label={`Kriter ${i + 1} açıklaması`} className={inputClass} />
                <input name="weight" type="number" step="0.5" min={0} max={100} defaultValue={c ? Number(c.weight) : ""} aria-label={`Kriter ${i + 1} ağırlığı`} className={inputClass} />
                <input name="minScore" type="number" min={0} max={99} defaultValue={c?.minScore ?? 0} aria-label={`Kriter ${i + 1} en düşük puanı`} className={inputClass} />
                <input name="maxScore" type="number" min={1} max={100} defaultValue={c?.maxScore ?? 10} aria-label={`Kriter ${i + 1} en yüksek puanı`} className={inputClass} />
                {c ? <input type="checkbox" name="remove" value={c.id} aria-label={`${c.name} kriterini sil`} className="size-4 justify-self-center accent-[var(--danger)]" /> : <span />}
              </div>
            ))}
          </fieldset>
        </ActionForm>
        )}
      </Card>

      <Card id="kategoriler" icon={<Medal className="size-5 text-primary" aria-hidden />} title="Ödül kategorileri" desc={b.categories.length ? `${b.categories.length} kategori` : "tanımlanmadı"}>
        <p className="text-sm text-muted">Genel sıralama (ilk N derece), bir kriterin birincisi, halkın favorisi ya da elle verilen özel ödül. “Kriter” yalnızca kriter birinciliğinde, “Derece sayısı” yalnızca genel sıralamada kullanılır.</p>
        {configLocked ? (
          <Alert kind="info" title={configLocked}>Kategoriler ve kazananlar yukarıdaki “Ödüller” bölümünde listelenir.</Alert>
        ) : (
        <ActionForm action={saveAwardCategoriesAction.bind(null, eventId)} submitLabel="Kategorileri kaydet" pendingText="Kaydediliyor…">
          <fieldset className="space-y-2">
            <div className="hidden gap-2 text-xs font-medium text-muted md:grid md:grid-cols-[1.3fr_1.2fr_1.1fr_90px_40px]">
              <span>Ödül adı</span><span>Tür</span><span>Kriter</span><span>Derece sayısı</span><span>Sil</span>
            </div>
            {[...b.categories, null].map((c, i) => (
              <div key={c?.id ?? "new"} className="grid gap-2 rounded-lg border border-line p-2 md:grid-cols-[1.3fr_1.2fr_1.1fr_90px_40px] md:items-center md:border-0 md:p-0">
                <input type="hidden" name="id" value={c?.id ?? ""} />
                <input type="hidden" name="description" value={c?.description ?? ""} />
                <input name="name" defaultValue={c?.name ?? ""} maxLength={80} placeholder={c ? undefined : "Yeni ödül ekle…"} aria-label={`Ödül ${i + 1} adı`} className={inputClass} />
                <select name="kind" defaultValue={c?.kind ?? "SPECIAL"} aria-label={`Ödül ${i + 1} türü`} className={inputClass}>
                  {(Object.keys(AWARD_KIND_LABELS) as (keyof typeof AWARD_KIND_LABELS)[]).map((k) => <option key={k} value={k}>{AWARD_KIND_LABELS[k]}</option>)}
                </select>
                <select name="criterionId" defaultValue={c?.criterionId ?? ""} aria-label={`Ödül ${i + 1} kriteri`} className={inputClass}>
                  <option value="">—</option>
                  {b.criteria.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
                </select>
                <input name="places" type="number" min={1} max={10} defaultValue={c?.places ?? 1} aria-label={`Ödül ${i + 1} derece sayısı`} className={inputClass} />
                {c ? <input type="checkbox" name="remove" value={c.id} aria-label={`${c.name} kategorisini sil`} className="size-4 justify-self-center accent-[var(--danger)]" /> : <span />}
              </div>
            ))}
          </fieldset>
        </ActionForm>
        )}
      </Card>

      <Card id="oylama" icon={<Vote className="size-5 text-primary" aria-hidden />} title="Halkın favorisi oylaması" desc={`${VOTE[b.voteState][0]} · ${totalVotes} oy`}>
        <p className="text-sm text-muted">
          Doğrulanmış her hesap bir etkinlikte tek oy kullanır (oylama bitene kadar değiştirebilir); kimse kendi takımının oyununa oy veremez. Yalnızca yayınlanmış oyunlara oy verilir. Oy sayıları sonuçlar açıklanana kadar yalnızca burada görünür.
        </p>
        {configLocked ? (
          <Alert kind="info" title={configLocked}>{event.voteStartsAt ? `Oylama ${fmtDate(event.voteStartsAt, true)} – ${fmtDate(event.voteEndsAt, true)} arasında yapıldı.` : "Bu etkinlikte halk oylaması yapılmadı."}</Alert>
        ) : (
          <>
            <ActionForm action={saveVoteWindowAction.bind(null, eventId)} submitLabel="Oylama tarihlerini kaydet" size="sm" variant="secondary" className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <label className="block text-sm font-medium">Başlangıç<input type="datetime-local" name="voteStartsAt" defaultValue={toLocalInput(event.voteStartsAt)} className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Bitiş<input type="datetime-local" name="voteEndsAt" defaultValue={toLocalInput(event.voteEndsAt)} className={`${inputClass} mt-1.5`} /></label>
            </ActionForm>
            <p className="text-xs text-muted">İki alanı da boş bırakırsan oylama kapatılır.</p>
          </>
        )}
        {totalVotes > 0 && (
          <ul className="space-y-2">
            {b.games.filter((g) => b.voteCount.has(g.id)).sort((x, y) => (b.voteCount.get(y.id) ?? 0) - (b.voteCount.get(x.id) ?? 0)).map((g) => {
              const n = b.voteCount.get(g.id) ?? 0;
              return (
                <li key={g.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
                  <div>
                    <p className="truncate font-medium">{g.title}</p>
                    <div className="mt-1 h-2 overflow-hidden rounded-sm bg-surface-2"><div className="h-full bg-success" style={{ width: `${(n / totalVotes) * 100}%` }} /></div>
                  </div>
                  <span className="font-pixel text-xl text-success">{n}</span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
