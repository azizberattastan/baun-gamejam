import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Code2, Download, ExternalLink, Gamepad2, PlayCircle, Sparkles } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { fmtDate } from "@/lib/event-phase";
import { isSafeUrl } from "@/lib/jam-rules";
import { getEvaluationForm } from "@/server/services/jury";
import { GamePlayer } from "@/components/jam/game-player";
import { EvaluationForm } from "@/components/jury/evaluation-form";
import { TeamBadge } from "@/components/teams/team-badge";
import { Alert, Badge } from "@/components/ui/primitives";

export const metadata = { title: "Oyunu değerlendir" };
export const dynamic = "force-dynamic";

export default async function EvaluatePage({ params }: { params: Promise<{ gameId: string }> }) {
  const { gameId } = await params;
  const user = await requireActiveUser(`/panel/juri/${gameId}`);
  // Jüri üyesi olmayan kişi için oyun "yok"tur (varlığı da sızdırılmaz).
  const data = await getEvaluationForm(user, gameId).catch((e) => {
    if (e instanceof AppError) return null;
    throw e;
  });
  if (!data) notFound();
  const { game, criteria, evaluation, theme } = data;
  const link = (u: string | null | undefined) => (u && isSafeUrl(u) ? u : null);
  const download = link(game.finalSubmission?.downloadUrl), source = link(game.sourceUrl), trailer = link(game.trailerUrl);
  const shots = game.images.filter((i) => i.kind === "SCREENSHOT");
  const submitted = evaluation?.status === "SUBMITTED";
  const lockReason = submitted
    ? `Değerlendirmeni ${fmtDate(evaluation.submittedAt, true)} tarihinde onayladın; kilitli.`
    : data.conflict ? "Kendi takımının oyununu değerlendiremezsin." : data.blocked ?? undefined;

  return (
    <div className="space-y-6">
      <Link href="/panel/juri" className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> Tüm oyunlar
      </Link>

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)]">
        {/* ───────── Oyun ───────── */}
        <div className="min-w-0 space-y-6">
          <header>
            <p className="pixel-label text-accent">{game.event.name}</p>
            <h1 className="mt-2 font-display text-3xl leading-tight sm:text-4xl">{game.title}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <TeamBadge name={game.team.name} logoUrl={game.team.logoUrl} small />
              <span className="font-display">{game.team.name}</span>
              {game.genre && <Badge tone="primary">{game.genre}</Badge>}
              {game.engine && <Badge tone="accent">{game.engine}</Badge>}
              <Badge>v{game.finalSubmission!.version} · {fmtDate(game.finalSubmission!.createdAt, true)}</Badge>
            </div>
            {theme && <p className="mt-3 inline-flex items-center gap-2 text-sm text-muted"><Sparkles className="size-4 text-warning" aria-hidden /> Yarışma teması: <b className="text-fg">{theme}</b></p>}
          </header>

          {game.finalSubmission?.playToken ? (
            <GamePlayer token={game.finalSubmission.playToken} title={game.title} />
          ) : (
            <Alert kind="info" title="Bu oyun tarayıcıda oynanmıyor.">İndirme bağlantısından edinip kendi bilgisayarında değerlendir.</Alert>
          )}

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-medium">
            {download && <a href={download} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1.5 text-primary hover:underline"><Download className="size-4" aria-hidden /> Oyunu indir</a>}
            {trailer && <a href={trailer} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1.5 text-primary hover:underline"><PlayCircle className="size-4" aria-hidden /> Tanıtım videosu</a>}
            {source && <a href={source} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1.5 text-primary hover:underline"><Code2 className="size-4" aria-hidden /> Kaynak kodu <ExternalLink className="size-3" aria-hidden /></a>}
            {game.status === "PUBLISHED" && <Link href={`/oyunlar/${game.slug}`} className="inline-flex items-center gap-1.5 text-primary hover:underline">Herkese açık oyun sayfası</Link>}
          </div>

          <section aria-labelledby="hakkinda">
            <h2 id="hakkinda" className="font-display text-xl">Oyun hakkında</h2>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed text-muted">{game.description}</p>
            {game.technologies && <div className="mt-3 flex flex-wrap gap-2">{game.technologies.split(",").map((t) => t.trim()).filter(Boolean).map((t) => <Badge key={t}>{t}</Badge>)}</div>}
          </section>

          {game.instructions && (
            <section aria-labelledby="nasil" className="rounded-2xl border border-line bg-surface p-5">
              <h2 id="nasil" className="flex items-center gap-2 font-display text-lg"><Gamepad2 className="size-5 text-primary" aria-hidden /> Nasıl oynanır?</h2>
              <p className="mt-2 whitespace-pre-wrap leading-relaxed">{game.instructions}</p>
            </section>
          )}

          {shots.length > 0 && (
            <section aria-labelledby="goruntuler">
              <h2 id="goruntuler" className="font-display text-xl">Ekran görüntüleri</h2>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2">
                {shots.map((sh, i) => (
                  <li key={sh.id} className="relative aspect-video overflow-hidden rounded-xl border border-line">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/media/${sh.fileId}`} alt={`${game.title} ekran görüntüsü ${i + 1}`} loading="lazy" className="absolute inset-0 size-full object-cover" />
                  </li>
                ))}
              </ul>
            </section>
          )}

          {game.credits.length > 0 && (
            <section aria-labelledby="ekip">
              <h2 id="ekip" className="font-display text-xl">Geliştiriciler</h2>
              <ul className="mt-2 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                {game.credits.map((c, i) => <li key={i}><b>{c.user.firstName} {c.user.lastName}</b> <span className="text-muted">· {c.role}</span></li>)}
              </ul>
            </section>
          )}
        </div>

        {/* ───────── Değerlendirme ───────── */}
        <aside className="min-w-0 xl:sticky xl:top-24 xl:self-start" aria-labelledby="form-baslik">
          <div className="rounded-2xl border border-line bg-surface p-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h2 id="form-baslik" className="font-display text-xl">Değerlendirmen</h2>
              {submitted ? <Badge tone="success">Onaylandı</Badge> : evaluation ? <Badge tone="accent">Taslak</Badge> : <Badge tone="warning">Bekliyor</Badge>}
            </div>
            {criteria.length === 0 ? (
              <Alert kind="warning" title="Jüri kriterleri henüz tanımlanmadı.">Organizatör kriterleri belirleyince puanlayabilirsin.</Alert>
            ) : (
              <EvaluationForm
                key={`${evaluation?.status ?? "none"}-${evaluation?.submittedAt?.getTime() ?? 0}`}
                gameId={game.id}
                criteria={criteria}
                initial={{ scores: evaluation?.scores ?? {}, feedback: evaluation?.feedback ?? "", privateNote: evaluation?.privateNote ?? "" }}
                locked={submitted || data.conflict || !!data.blocked}
                lockReason={lockReason}
              />
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
