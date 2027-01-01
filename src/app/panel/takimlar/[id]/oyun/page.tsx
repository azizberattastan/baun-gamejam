import Link from "next/link";
import { notFound } from "next/navigation";
import { CheckCircle2, Download, ExternalLink, Gamepad2, ImagePlus, MessageSquareQuote, MonitorPlay, Trash2, Trophy, Upload } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { submissionBlockReason } from "@/lib/jam-rules";
import { addGameImageAction, pinFinalAction, removeGameImageAction, saveGameAction } from "@/server/actions/jam";
import { teamScope } from "@/server/services/jam";
import { getTeamResult } from "@/server/services/jury";
import { BuildUploader } from "@/components/jam/build-uploader";
import { GamePlayer } from "@/components/jam/game-player";
import { AwardChips } from "@/components/jury/award-chips";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState } from "@/components/ui/primitives";

export const metadata = { title: "Oyun ve teslim" };
export const dynamic = "force-dynamic";

const STATUS = { DRAFT: ["Taslak", "neutral"], SUBMITTED: ["Teslim edildi", "accent"], PUBLISHED: ["Yayında", "success"] } as const;

export default async function GamePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/takimlar/${id}/oyun`);
  const scope = await teamScope(user, id);
  if (!scope) notFound();
  const [game, members] = await Promise.all([
    db.game.findUnique({
      where: { teamId: id },
      include: { credits: true, submissions: { orderBy: { version: "desc" } }, images: { orderBy: { sortOrder: "asc" } } },
    }),
    db.teamMember.findMany({ where: { teamId: id }, select: { userId: true, category: true, user: { select: { firstName: true, lastName: true } } } }),
  ]);
  const blocked = submissionBlockReason(scope.team.event);
  const outcome = await getTeamResult(user, id);
  const canEdit = scope.member && !blocked;
  const roleOf = new Map(game?.credits.map((c) => [c.userId, c.role]));
  const submitterIds = [...new Set(game?.submissions.map((s) => s.submittedById) ?? [])];
  const submitters = new Map((await db.user.findMany({ where: { id: { in: submitterIds } }, select: { id: true, firstName: true } })).map((u) => [u.id, u.firstName]));

  return (
    <div className="space-y-6">
      {blocked && scope.member && <Alert kind={blocked.includes("doldu") ? "warning" : "info"} title={blocked} />}
      {game?.status === "PUBLISHED" && (
        <Alert kind="success" title="Oyununuz yayında!">
          Kalıcı oyun sayfası:{" "}
          <Link href={`/oyunlar/${game.slug}`} className="font-semibold text-primary hover:underline">/oyunlar/{game.slug}</Link>
        </Alert>
      )}

      {/* ───────── Sonuç ve jüri geri bildirimi ───────── */}
      {outcome && !outcome.visible && outcome.finalized && (
        <Alert kind="info" title="Jüri değerlendirmesi tamamlandı.">Sonuçlar {outcome.resultsAt ? `${fmtDate(outcome.resultsAt, true)} tarihinde` : "yakında"} açıklanacak.</Alert>
      )}
      {outcome?.visible && outcome.result && (
        <section className="hud-frame" aria-labelledby="sonuc">
          <div className="hud space-y-5 p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 id="sonuc" className="flex items-center gap-2 font-display text-xl"><Trophy className="size-5 text-warning" aria-hidden /> Sonucunuz</h2>
                <p className="mt-1 text-sm text-muted">{outcome.totalGames} oyun arasında · {outcome.result.jurorCount} jüri üyesi değerlendirdi</p>
              </div>
              <div className="flex items-end gap-6">
                <p className="text-center"><span className="block font-pixel text-5xl leading-none text-primary">{outcome.result.rank}.</span><span className="text-xs text-muted">sıra</span></p>
                <p className="text-center"><span className="block font-pixel text-5xl leading-none text-primary">{Number(outcome.result.finalScore)}</span><span className="text-xs text-muted">/ 100 puan</span></p>
              </div>
            </div>
            <AwardChips awards={outcome.awards.map((a) => ({ category: a.category.name, kind: a.category.kind, place: a.place }))} />
            {outcome.feedback.length > 0 && (
              <div>
                <h3 className="flex items-center gap-2 text-sm font-semibold"><MessageSquareQuote className="size-4 text-accent" aria-hidden /> Jüri geri bildirimleri</h3>
                <ul className="mt-3 space-y-3">
                  {outcome.feedback.map((f, i) => (
                    <li key={i} className="rounded-xl border border-line bg-surface p-4">
                      <p className="pixel-label text-muted">Jüri üyesi {i + 1}</p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{f}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Link href={`/etkinlikler/${outcome.eventSlug}/sonuclar`} className="inline-block text-sm font-semibold text-primary hover:underline">Tüm sonuçları gör</Link>
          </div>
        </section>
      )}

      {/* ───────── Oyun bilgileri ───────── */}
      <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="oyun">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="oyun" className="flex items-center gap-2 font-display text-xl"><Gamepad2 className="size-5 text-primary" aria-hidden /> Oyun bilgileri</h2>
          {game && <Badge tone={STATUS[game.status][1]}>{STATUS[game.status][0]}</Badge>}
        </div>

        {canEdit ? (
          <ActionForm action={saveGameAction.bind(null, id)} submitLabel="Oyun bilgilerini kaydet" pendingText="Kaydediliyor…" className="mt-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium sm:col-span-2">Oyun adı<input name="title" defaultValue={game?.title ?? ""} required maxLength={80} className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium sm:col-span-2">Açıklama<textarea name="description" defaultValue={game?.description ?? ""} rows={4} required maxLength={3000} className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Tür<input name="genre" defaultValue={game?.genre ?? ""} maxLength={40} placeholder="Platform, bulmaca…" className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Oyun motoru<input name="engine" defaultValue={game?.engine ?? ""} maxLength={40} placeholder="Unity, Godot…" className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium sm:col-span-2">Teknolojiler<input name="technologies" defaultValue={game?.technologies ?? ""} maxLength={200} placeholder="C#, Aseprite, FMOD…" className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Tanıtım videosu<input name="trailerUrl" type="url" defaultValue={game?.trailerUrl ?? ""} placeholder="https://…" className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Kaynak kodu<input name="sourceUrl" type="url" defaultValue={game?.sourceUrl ?? scope.team.repoUrl ?? ""} placeholder="https://github.com/…" className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium sm:col-span-2">Oynanış talimatları<textarea name="instructions" defaultValue={game?.instructions ?? ""} rows={3} maxLength={2000} placeholder="Tuşlar, amaç, ipuçları…" className={`${inputClass} mt-1.5`} /></label>
            </div>
            <fieldset>
              <legend className="text-sm font-medium">Üyeler ve görevleri</legend>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {members.map((m) => (
                  <label key={m.userId} className="block text-sm">
                    <span className="text-muted">{m.user.firstName} {m.user.lastName}</span>
                    <input name={`credit:${m.userId}`} defaultValue={roleOf.get(m.userId) ?? (m.category === "DESIGNER" ? "Görsel tasarım" : "Programlama")} maxLength={60} className={`${inputClass} mt-1`} />
                  </label>
                ))}
              </div>
            </fieldset>
          </ActionForm>
        ) : game ? (
          <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {([["Oyun adı", game.title], ["Tür", game.genre], ["Motor", game.engine], ["Teknolojiler", game.technologies]] as const).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 border-b border-line/60 pb-2">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right font-medium">{v || "—"}</dd>
              </div>
            ))}
            <div className="sm:col-span-2">
              <dt className="text-muted">Açıklama</dt>
              <dd className="mt-1 whitespace-pre-wrap">{game.description}</dd>
            </div>
          </dl>
        ) : (
          <p className="mt-4 text-sm text-muted">{scope.member ? "Oyun kaydı yarışma başladığında oluşturulabilir." : "Takım henüz oyun kaydı oluşturmadı."}</p>
        )}
      </section>

      {/* ───────── Görseller ───────── */}
      {game && (
        <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="gorseller">
          <h2 id="gorseller" className="flex items-center gap-2 font-display text-xl"><ImagePlus className="size-5 text-accent" aria-hidden /> Kapak ve ekran görüntüleri</h2>
          <p className="mt-1 text-sm text-muted">PNG, JPEG, GIF veya WebP · en fazla 5 MB · bir kapak ve en fazla 6 ekran görüntüsü.</p>
          {game.images.length > 0 && (
            <ul className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {game.images.map((img) => (
                <li key={img.id} className="relative overflow-hidden rounded-xl border border-line">
                  {/* eslint-disable-next-line @next/next/no-img-element -- yayınlanmamış oyunun görseli oturumla sunulur; görsel iyileştirici oturum taşımaz */}
                  <img src={`/api/media/${img.fileId}`} alt={img.kind === "COVER" ? "Kapak görseli" : "Ekran görüntüsü"} className="aspect-video w-full object-cover" loading="lazy" />
                  <div className="flex items-center justify-between gap-2 p-2">
                    <Badge tone={img.kind === "COVER" ? "primary" : "neutral"}>{img.kind === "COVER" ? "Kapak" : "Ekran görüntüsü"}</Badge>
                    {canEdit && (
                      <ActionForm action={removeGameImageAction.bind(null, img.id)} submitLabel={<><Trash2 className="size-4" aria-hidden /><span className="sr-only">Görseli sil</span></>} variant="ghost" size="sm" inline confirm="Görsel silinecek. Emin misin?" />
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {([["COVER", "Kapak görseli yükle"], ["SCREENSHOT", "Ekran görüntüsü ekle"]] as const).map(([kind, label]) => (
                <ActionForm key={kind} action={addGameImageAction.bind(null, id, kind)} submitLabel={label} size="sm" variant="secondary" resetOnSuccess>
                  <input type="file" name="image" accept="image/png,image/jpeg,image/gif,image/webp" required aria-label={label}
                    className="block w-full text-sm text-muted file:mr-3 file:cursor-pointer file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-fg" />
                </ActionForm>
              ))}
            </div>
          )}
          {!canEdit && game.images.length === 0 && <p className="mt-3 text-sm text-muted">Henüz görsel eklenmedi.</p>}
        </section>
      )}

      {/* ───────── Oynanabilir ön izleme ───────── */}
      {game?.submissions.find((x) => x.id === game.finalSubmissionId)?.playToken && (
        <section aria-labelledby="onizleme" className="space-y-3">
          <h2 id="onizleme" className="flex items-center gap-2 font-display text-xl"><MonitorPlay className="size-5 text-primary" aria-hidden /> Jüriye sunulacak sürümü dene</h2>
          <GamePlayer token={game.submissions.find((x) => x.id === game.finalSubmissionId)!.playToken!} title={game.title} />
        </section>
      )}

      {/* ───────── Teslim ───────── */}
      <section className="hud-frame" aria-labelledby="teslim">
        <div className="hud p-6">
          <h2 id="teslim" className="flex items-center gap-2 font-display text-xl"><Upload className="size-5 text-accent" aria-hidden /> Teslimler</h2>
          <p className="mt-1 text-sm text-muted">Tarayıcıda oynanabilen HTML5 derlemesini zip olarak yükle ya da indirme bağlantısı ver. Her teslim yeni bir sürümdür; eski sürümler saklanır. İşaretli sürüm jüriye sunulur. Son tarihten sonra değişiklik yapılamaz.</p>

          {canEdit && game && <BuildUploader teamId={id} />}
          {canEdit && !game && <Alert kind="info" className="mt-4">Teslim edebilmek için önce oyun bilgilerini kaydet.</Alert>}

          {game?.submissions.length ? (
            <ol className="mt-6 space-y-3">
              {game.submissions.map((s) => {
                const final = s.id === game.finalSubmissionId;
                return (
                  <li key={s.id} className={final ? "rounded-xl border-2 border-success/60 bg-success/6 p-4" : "rounded-xl border border-line p-4"}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="font-pixel text-2xl text-primary">v{s.version}</span>
                        <div>
                          <p className="text-sm font-medium">{fmtDate(s.createdAt, true)} <span className="font-normal text-muted">· {submitters.get(s.submittedById) ?? "—"}</span></p>
                          {s.notes && <p className="text-sm text-muted">{s.notes}</p>}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {s.playToken && <Badge tone="accent"><MonitorPlay className="size-3.5" aria-hidden /> Tarayıcıda oynanır</Badge>}
                        {s.downloadUrl && (
                          <a href={s.downloadUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                            <Download className="size-4" aria-hidden /> İndir <ExternalLink className="size-3" aria-hidden />
                          </a>
                        )}
                        {final ? (
                          <Badge tone="success"><CheckCircle2 className="size-3.5" aria-hidden /> Jüriye sunulacak</Badge>
                        ) : (
                          canEdit && <ActionForm action={pinFinalAction.bind(null, id, s.id)} submitLabel="Bu sürümü jüriye sun" size="sm" variant="secondary" inline />
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <div className="mt-5">
              <EmptyState icon={<Upload className="size-7" />} title="Henüz teslim yok">{scope.member ? "İlk sürümü erken teslim et; süre bitene kadar yenisini gönderebilirsin." : "Bu takım henüz teslim yapmadı."}</EmptyState>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
