import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft, FileText, History, Link2, ShieldCheck, ShieldQuestion, Star, Users } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { hasEventRole } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { STATUS_META } from "@/lib/status";
import { fetchGithubSummary } from "@/server/services/github";
import { decideAction, saveScoresAction } from "@/server/actions/selection";
import { setStudentVerifiedAction } from "@/server/actions/event-admin";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, buttonClass } from "@/components/ui/primitives";

export const metadata = { title: "Başvuru değerlendirme" };
export const dynamic = "force-dynamic";

export default async function ApplicationDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/basvurular/${id}`);
  const app = await db.application.findUnique({
    where: { id },
    include: {
      faculty: true, department: true,
      event: { select: { id: true, name: true, priorityClassYears: true, criteria: { orderBy: { sortOrder: "asc" } } } },
      scores: { select: { criterionId: true, organizerId: true, score: true } },
      notes: { orderBy: { createdAt: "desc" }, include: { author: { select: { firstName: true, lastName: true } } } },
      decidedBy: { select: { firstName: true, lastName: true } },
    },
  });
  // Yetkisiz kullanıcıya kaydın varlığı bile söylenmez (IDOR): bulunamadı ile aynı cevap.
  if (!app || !hasEventRole(user, app.event.id, ["ORGANIZER"])) notFound();

  const previous = await db.application.findMany({
    where: { studentNo: app.studentNo, NOT: { eventId: app.event.id } },
    select: { status: true, event: { select: { name: true, year: true } } },
    orderBy: { createdAt: "desc" },
  });
  const mine = new Map(app.scores.filter((s) => s.organizerId === user.id).map((s) => [s.criterionId, s.score]));
  const reviewers = new Set(app.scores.map((s) => s.organizerId)).size;
  const meta = STATUS_META[app.status];
  const locked = ["ACCEPTED", "CONFIRMED"].includes(app.status);
  const info: [string, React.ReactNode][] = [
    ["Öğrenci no", <span key="n" className="font-mono">{app.studentNo}</span>],
    ["E-posta", app.email],
    ["Telefon", app.phone],
    ["Fakülte", app.faculty.name],
    ["Bölüm", app.department.name],
    ["Sınıf", `${app.classYear}. sınıf`],
    ["Not ortalaması", app.gpa.toFixed(2)],
    ["Kategori", app.category === "PROGRAMMER" ? "Programcı" : "Tasarımcı"],
  ];

  return (
    <div className="space-y-6">
      <Link href="/panel/basvurular" className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> Başvurular
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="pixel-label text-accent">{app.event.name}</p>
          <h1 className="mt-2 font-display text-3xl">{app.fullName}</h1>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone={meta.tone}>{meta.label}</Badge>
            {app.event.priorityClassYears.includes(app.classYear) && <Badge tone="accent">Öncelikli sınıf</Badge>}
            {previous.some((p) => p.status === "REJECTED") && <Badge tone="primary">Önceki yıl reddedildi · öncelikli</Badge>}
            {app.manualOverride && <Badge tone="warning">Gerekçeli manuel karar</Badge>}
          </div>
        </div>
        <div className="rounded-xl border border-line bg-surface px-5 py-3 text-center">
          <p className="font-pixel text-3xl text-primary">{app.totalScore?.toFixed(2) ?? "—"}</p>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted">
            <Users className="size-3" aria-hidden /> {reviewers} organizatör puanladı
          </p>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <section className="rounded-2xl border border-line bg-surface p-6">
            <h2 className="mb-4 font-display text-lg">Aday bilgileri</h2>
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {info.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-b border-line/60 pb-2 text-sm">
                  <dt className="text-muted">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 flex flex-wrap gap-3">
              <a href={`/api/files/${app.transcriptFileId}`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>
                <FileText className="size-4" aria-hidden /> Transkripti aç
              </a>
              {app.portfolio && (
                <a href={app.portfolio} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("ghost", "sm")}>
                  <Link2 className="size-4" aria-hidden /> Portfolyo
                </a>
              )}
            </div>
            {/* Öğrenci durumu: OBS bağlantısı yok; organizatör transkripti inceleyip kendisi işaretler. */}
            <div className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${app.studentVerified ? "border-success/40 bg-success/5" : "border-warning/40 bg-warning/5"}`}>
              <p className="flex items-center gap-2 text-sm font-medium">
                {app.studentVerified ? <ShieldCheck className="size-5 text-success" aria-hidden /> : <ShieldQuestion className="size-5 text-warning" aria-hidden />}
                {app.studentVerified ? "Öğrencilik durumu doğrulandı" : "Öğrencilik durumu henüz doğrulanmadı"}
                <span className="font-normal text-muted">· üniversite e-postası doğrulanmış</span>
              </p>
              <ActionForm
                action={setStudentVerifiedAction.bind(null, app.id, !app.studentVerified)} inline size="sm" variant={app.studentVerified ? "ghost" : "primary"}
                submitLabel={app.studentVerified ? "İşareti kaldır" : "Transkripti inceledim, doğrula"}
              />
            </div>
            {[["Bildiği teknolojiler", app.technologies], ["Deneyim", app.experience], ["Motivasyon", app.motivation]].map(
              ([k, v]) =>
                v && (
                  <div key={k} className="mt-5">
                    <p className="text-sm font-semibold">{k}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-muted">{v}</p>
                  </div>
                ),
            )}
          </section>

          {app.github && (
            <section className="rounded-2xl border border-line bg-surface p-6">
              <h2 className="mb-4 font-display text-lg">GitHub</h2>
              <Suspense fallback={<div className="skeleton h-24 rounded-xl" aria-busy="true" />}>
                <GithubCard url={app.github} />
              </Suspense>
            </section>
          )}

          {previous.length > 0 && (
            <section className="rounded-2xl border border-line bg-surface p-6">
              <h2 className="mb-4 flex items-center gap-2 font-display text-lg">
                <History className="size-5 text-accent" aria-hidden /> Önceki başvurular
              </h2>
              <ul className="space-y-2 text-sm">
                {previous.map((p, i) => (
                  <li key={i} className="flex items-center justify-between gap-3">
                    <span>{p.event.name}</span>
                    <Badge tone={STATUS_META[p.status].tone}>{STATUS_META[p.status].label}</Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="rounded-2xl border border-line bg-surface p-6">
            <h2 className="mb-1 font-display text-lg">Özel notlar</h2>
            <p className="mb-4 text-xs text-muted">Yalnızca bu etkinliğin organizatörleri görür; adaya gösterilmez.</p>
            {app.notes.length ? (
              <ul className="space-y-3">
                {app.notes.map((n) => (
                  <li key={n.id} className="rounded-lg bg-surface-2/60 p-3 text-sm">
                    <p className="whitespace-pre-wrap">{n.body}</p>
                    <p className="mt-1 text-xs text-muted">
                      {n.author.firstName} {n.author.lastName} · {fmtDate(n.createdAt, true)}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Henüz not yok. Puan formundan not ekleyebilirsin.</p>
            )}
          </section>
        </div>

        <aside className="space-y-6 xl:sticky xl:top-24 xl:self-start">
          <section className="hud-frame">
            <div className="hud p-6">
              <h2 className="mb-1 flex items-center gap-2 font-display text-lg">
                <Star className="size-5 text-warning" aria-hidden /> Senin puanların
              </h2>
              <p className="mb-5 text-xs text-muted">Puanın bağımsızdır; diğer organizatörlerin puanlarını değiştiremezsin.</p>
              <ActionForm action={saveScoresAction.bind(null, app.id)} submitLabel="Puanları kaydet" pendingText="Kaydediliyor…" buttonClassName="w-full">
                {app.event.criteria.map((c) => (
                  <label key={c.id} className="flex items-center justify-between gap-4 text-sm">
                    <span>
                      <span className="font-medium">{c.name}</span>
                      <span className="block text-xs text-muted">Ağırlık %{Number(c.weight)} · 0–{c.maxScore}</span>
                    </span>
                    <input
                      type="number"
                      name={`score:${c.id}`}
                      min={0}
                      max={c.maxScore}
                      step={1}
                      defaultValue={mine.get(c.id) ?? ""}
                      className={`${inputClass} w-20 text-center font-mono`}
                      aria-label={`${c.name} puanı`}
                    />
                  </label>
                ))}
                <label className="block text-sm">
                  <span className="font-medium">Özel not</span> <span className="text-xs text-muted">(isteğe bağlı)</span>
                  <textarea name="note" rows={3} maxLength={2000} className={`${inputClass} mt-1.5`} placeholder="Değerlendirme notun…" />
                </label>
              </ActionForm>
            </div>
          </section>

          <section className="rounded-2xl border border-line bg-surface p-6">
            <h2 className="mb-4 font-display text-lg">Karar</h2>
            {app.decidedAt && (
              <p className="mb-4 text-xs text-muted">
                Son karar: {app.decidedBy ? `${app.decidedBy.firstName} ${app.decidedBy.lastName}` : "—"} · {fmtDate(app.decidedAt, true)}
                {app.decisionReason && <span className="mt-1 block text-fg">Gerekçe: {app.decisionReason}</span>}
              </p>
            )}
            {locked ? (
              <Alert kind="info">Aday kabul edildi{app.status === "ACCEPTED" ? `; ${fmtDate(app.confirmDeadline, true)} tarihine kadar onayı bekleniyor.` : " ve katılımını onayladı."}</Alert>
            ) : (
              <ActionForm
                action={decideAction.bind(null, app.id)}
                submitLabel="Kararı uygula"
                variant="secondary"
                confirm="Karar uygulanacak ve adaya e-posta gönderilecek. Emin misin?"
                buttonClassName="w-full"
              >
                <label className="block text-sm font-medium">
                  Karar
                  <select name="decision" className={`${inputClass} mt-1.5`} defaultValue="ACCEPT">
                    <option value="ACCEPT">Kabul et (asil)</option>
                    <option value="WAITLIST">Yedek listeye al</option>
                    <option value="REJECT">Reddet</option>
                  </select>
                </label>
                <label className="block text-sm font-medium">
                  Gerekçe <span className="text-xs font-normal text-muted">(ret için zorunlu; sıralamadan farklı kararlarda yaz)</span>
                  <textarea name="reason" rows={2} maxLength={500} className={`${inputClass} mt-1.5`} />
                </label>
              </ActionForm>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}

async function GithubCard({ url }: { url: string }) {
  const gh = await fetchGithubSummary(url);
  if (!gh) {
    return (
      <Alert kind="warning" title="GitHub bilgisi şu an alınamıyor">
        Servis yanıt vermedi veya profil bulunamadı. Değerlendirmeye devam edebilirsin;{" "}
        <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-primary hover:underline">profili yeni sekmede aç</a>.
      </Alert>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a href={url} target="_blank" rel="noopener noreferrer nofollow" className="font-semibold text-primary hover:underline">
          @{gh.login} {gh.name && <span className="font-normal text-muted">· {gh.name}</span>}
        </a>
        <p className="text-xs text-muted">Üyelik: {new Date(gh.createdAt).getFullYear()}</p>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 text-center">
        <div className="rounded-lg bg-surface-2 py-3"><p className="font-pixel text-2xl text-primary">{gh.publicRepos}</p><p className="text-xs text-muted">Açık depo</p></div>
        <div className="rounded-lg bg-surface-2 py-3"><p className="font-pixel text-2xl text-primary">{gh.followers}</p><p className="text-xs text-muted">Takipçi</p></div>
      </div>
      {gh.topLanguages.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">{gh.topLanguages.map((l) => <Badge key={l} tone="accent">{l}</Badge>)}</div>
      )}
      {gh.recentRepos.length > 0 && (
        <ul className="mt-4 space-y-1 text-sm text-muted">
          {gh.recentRepos.map((r) => (
            <li key={r.name} className="flex justify-between gap-3"><span className="truncate font-mono text-fg">{r.name}</span><span>{r.language ?? "—"} · ★ {r.stars}</span></li>
          ))}
        </ul>
      )}
    </div>
  );
}
