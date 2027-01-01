import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, Clock, ExternalLink, MapPin, QrCode, Star, Trash2 } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { toLocalInput } from "@/server/services/event-admin";
import { participantsOf, trainingAccess } from "@/server/services/training";
import {
  addMaterialAction, answerQuestionAction, approveDurationAction, askQuestionAction, assignInstructorAction, deleteTrainingAction,
  markAttendanceAction, openQrAction, rateTrainingAction, removeMaterialAction, reportDurationAction, unassignInstructorAction, updateTrainingAction,
} from "@/server/actions/training";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, buttonClass } from "@/components/ui/primitives";

export const metadata = { title: "Eğitim" };
export const dynamic = "force-dynamic";

const KIND = { NOTE: "Not", SLIDES: "Sunum", PDF: "PDF", CODE: "Kaynak kodu", VIDEO: "Video", LINK: "Bağlantı" } as const;
const ATT = { PRESENT: ["Katıldı", "success"], LATE: ["Geç katıldı", "warning"], EXCUSED: ["Mazeretli", "accent"], ABSENT: ["Mazeretsiz yok", "danger"] } as const;

export default async function TrainingDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/egitimler/${id}`);
  const t = await db.training.findUnique({
    where: { id },
    include: {
      event: { select: { name: true, lateAfterMinutes: true } },
      instructors: { include: { user: { select: { firstName: true, lastName: true } } } },
      materials: { orderBy: { createdAt: "asc" } },
      questions: { orderBy: { createdAt: "desc" }, include: { author: { select: { firstName: true, lastName: true } } } },
      ratings: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!t) notFound();
  const access = await trainingAccess(user, t);
  // Etkinlikte herhangi bir rolü olmayan kullanıcıya eğitimin varlığı da gösterilmez.
  const isStaff = user.isSystemAdmin || user.memberships.some((m) => m.eventId === t.eventId);
  if (!access.organizer && !access.trainer && !access.participant && !isStaff) notFound();

  const manage = access.organizer || access.trainer;
  const started = t.startsAt <= new Date();
  const qrOpen = !!t.qrOpenUntil && t.qrOpenUntil > new Date();
  const [staff, participants, records] = await Promise.all([
    access.organizer
      ? db.eventMember.findMany({
          where: { eventId: t.eventId, role: { in: ["INSTRUCTOR", "ASSISTANT_INSTRUCTOR"] } },
          select: { userId: true, role: true, user: { select: { firstName: true, lastName: true } } },
        })
      : [],
    manage ? participantsOf(t.eventId) : [],
    db.attendanceRecord.findMany({ where: { trainingId: id, ...(manage ? {} : { userId: user.id }) }, include: { changes: { orderBy: { createdAt: "desc" }, take: 3 } } }),
  ]);
  const recordOf = new Map(records.map((r) => [r.userId, r]));
  const myRating = t.ratings.find((r) => r.userId === user.id);
  const avg = t.ratings.length ? t.ratings.reduce((s, r) => s + r.rating, 0) / t.ratings.length : null;

  return (
    <div className="space-y-6">
      <Link href="/panel/egitimler" className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> Eğitim takvimi
      </Link>
      <div>
        <p className="pixel-label text-accent">{t.event.name}</p>
        <h1 className="mt-2 font-display text-3xl">{t.title}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-muted">
          <span className="flex items-center gap-1.5"><Clock className="size-4 text-accent" aria-hidden /> {fmtDate(t.startsAt, true)} · {t.plannedMinutes} dk</span>
          <span className="flex items-center gap-1.5"><MapPin className="size-4 text-accent" aria-hidden /> {t.location}</span>
        </p>
        {t.description && <p className="mt-3 max-w-3xl leading-relaxed text-muted">{t.description}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {t.instructors.map((i) => (
            <Badge key={i.id} tone="primary">{i.user.firstName} {i.user.lastName} · {ROLE_LABELS[i.role]}</Badge>
          ))}
          {t.instructors.length === 0 && <Badge>Eğitmen atanmadı</Badge>}
        </div>
      </div>

      {/* ───────── Katılımcı: kendi yoklaması ───────── */}
      {access.participant && !manage && (
        <Card title="Yoklama durumun">
          {recordOf.get(user.id) ? (
            <Badge tone={ATT[recordOf.get(user.id)!.status][1]}>{ATT[recordOf.get(user.id)!.status][0]}</Badge>
          ) : (
            <p className="text-sm text-muted">{started ? "Bu eğitim için henüz yoklama kaydın yok." : "Eğitim başladığında ekrandaki QR kodu okutarak yoklamaya katılabilirsin."}</p>
          )}
        </Card>
      )}

      {/* ───────── Materyaller ───────── */}
      <Card title="Materyaller" desc="Notlar, sunumlar, kaynak kodu ve videolar.">
        {t.materials.length ? (
          <ul className="divide-y divide-line">
            {t.materials.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start gap-3 py-3">
                <Badge tone="accent">{KIND[m.kind]}</Badge>
                <div className="min-w-0 flex-1">
                  {m.url ? (
                    <a href={m.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline">
                      {m.title} <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                  ) : (
                    <p className="font-medium">{m.title}</p>
                  )}
                  {m.body && <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{m.body}</p>}
                </div>
                {manage && (access.organizer || m.authorId === user.id) && (
                  <ActionForm action={removeMaterialAction.bind(null, id, m.id)} submitLabel={<><Trash2 className="size-4" aria-hidden /><span className="sr-only">Sil</span></>} variant="ghost" size="sm" inline confirm="Materyal silinecek. Emin misin?" />
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Henüz materyal paylaşılmadı.</p>
        )}
        {manage && (
          <details className="mt-4 rounded-xl border border-line">
            <summary className="cursor-pointer p-3 text-sm font-semibold text-primary">+ Materyal ekle</summary>
            <div className="border-t border-line p-4">
              <ActionForm action={addMaterialAction.bind(null, id)} submitLabel="Ekle" size="sm">
                <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                  <select name="kind" className={inputClass} aria-label="Tür" defaultValue="SLIDES">
                    {Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <input name="title" required maxLength={120} placeholder="Başlık" aria-label="Başlık" className={inputClass} />
                </div>
                <input name="url" type="url" placeholder="https://… (sunum, depo, video bağlantısı)" aria-label="Bağlantı" className={inputClass} />
                <textarea name="body" rows={3} maxLength={4000} placeholder="Not metni (isteğe bağlı)" aria-label="Not" className={inputClass} />
              </ActionForm>
            </div>
          </details>
        )}
      </Card>

      {/* ───────── Soru-cevap ───────── */}
      <Card title="Sorular" desc="Katılımcılar soru sorar, eğitmenler cevaplar.">
        {access.participant && (
          <ActionForm action={askQuestionAction.bind(null, id)} submitLabel="Soruyu gönder" size="sm" className="mb-5" resetOnSuccess>
            <textarea name="body" rows={2} maxLength={1000} required placeholder="Eğitimle ilgili sorun…" aria-label="Sorun" className={inputClass} />
          </ActionForm>
        )}
        {t.questions.length ? (
          <ul className="space-y-4">
            {t.questions.map((q) => (
              <li key={q.id} className="rounded-xl border border-line p-4">
                <p className="whitespace-pre-wrap">{q.body}</p>
                <p className="mt-1 text-xs text-muted">{q.author.firstName} {q.author.lastName} · {fmtDate(q.createdAt, true)}</p>
                {q.answer ? (
                  <div className="mt-3 rounded-lg border-l-4 border-primary bg-primary/6 p-3 text-sm">
                    <p className="pixel-label text-primary">Eğitmen cevabı</p>
                    <p className="mt-1 whitespace-pre-wrap">{q.answer}</p>
                  </div>
                ) : manage ? (
                  <ActionForm action={answerQuestionAction.bind(null, id, q.id)} submitLabel="Cevapla" size="sm" variant="secondary" className="mt-3">
                    <textarea name="answer" rows={2} maxLength={2000} required placeholder="Cevabın…" aria-label="Cevap" className={inputClass} />
                  </ActionForm>
                ) : (
                  <p className="mt-2 text-xs text-muted">Cevap bekleniyor.</p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">Henüz soru sorulmadı.</p>
        )}
      </Card>

      {/* ───────── Değerlendirme ───────── */}
      <Card title="Eğitim değerlendirmesi">
        {avg !== null && (
          <p className="mb-4 flex items-center gap-2">
            <Star className="size-5 fill-warning text-warning" aria-hidden />
            <span className="font-pixel text-2xl">{avg.toFixed(1)}</span>
            <span className="text-sm text-muted">/ 5 · {t.ratings.length} değerlendirme</span>
          </p>
        )}
        {access.participant &&
          (started ? (
            <ActionForm action={rateTrainingAction.bind(null, id)} submitLabel={myRating ? "Değerlendirmeyi güncelle" : "Değerlendir"} size="sm">
              <fieldset>
                <legend className="text-sm font-medium">Puanın</legend>
                <div className="mt-2 flex gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n} className="press grid size-11 cursor-pointer place-items-center rounded-lg border border-line font-pixel text-xl has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                      <input type="radio" name="rating" value={n} defaultChecked={myRating?.rating === n} className="sr-only" aria-label={`${n} puan`} /> {n}
                    </label>
                  ))}
                </div>
              </fieldset>
              <textarea name="comment" rows={2} maxLength={1000} defaultValue={myRating?.comment ?? ""} placeholder="Yorumun (isteğe bağlı)" aria-label="Yorum" className={inputClass} />
            </ActionForm>
          ) : (
            <p className="text-sm text-muted">Eğitim başladıktan sonra değerlendirebilirsin.</p>
          ))}
        {manage && t.ratings.some((r) => r.comment) && (
          <ul className="mt-4 space-y-2 text-sm">
            {t.ratings.filter((r) => r.comment).map((r) => (
              <li key={r.id} className="rounded-lg bg-surface-2/60 p-3"><b className="font-pixel text-lg">{r.rating}/5</b> — {r.comment}</li>
            ))}
          </ul>
        )}
        {avg === null && !access.participant && <p className="text-sm text-muted">Henüz değerlendirme yok.</p>}
      </Card>

      {/* ───────── Yönetim: yoklama ───────── */}
      {manage && (
        <Card title="Yoklama" desc={`Başlangıçtan ${t.event.lateAfterMinutes} dakika sonra QR okutan "geç" sayılır. Her katılımcı için tek kayıt tutulur.`}>
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface-2/50 p-4">
            <QrCode className="size-6 text-primary" aria-hidden />
            <p className="min-w-40 flex-1 text-sm">
              <b>QR yoklama {qrOpen ? "açık" : "kapalı"}</b>
              {qrOpen && <span className="block text-xs text-muted">{fmtDate(t.qrOpenUntil, true)} saatine kadar</span>}
            </p>
            {qrOpen ? (
              <>
                <Link href={`/panel/egitimler/${id}/qr`} className={buttonClass("primary", "sm")}>QR ekranını aç</Link>
                <ActionForm action={openQrAction.bind(null, id, 0)} submitLabel="Kapat" variant="secondary" size="sm" inline />
              </>
            ) : (
              <>
                <ActionForm action={openQrAction.bind(null, id, 10)} submitLabel="10 dk aç" size="sm" inline />
                <ActionForm action={openQrAction.bind(null, id, 30)} submitLabel="30 dk aç" variant="secondary" size="sm" inline />
              </>
            )}
          </div>
          {participants.length ? (
            <ActionForm action={markAttendanceAction.bind(null, id)} submitLabel="Yoklamayı kaydet" pendingText="Kaydediliyor…">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-left text-sm">
                  <caption className="sr-only">Manuel yoklama</caption>
                  <thead className="text-xs uppercase tracking-wider text-muted">
                    <tr><th scope="col" className="pb-2">Katılımcı</th><th scope="col" className="pb-2">Durum</th><th scope="col" className="pb-2">Kayıt</th></tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {participants.map((p) => {
                      const r = recordOf.get(p.id);
                      return (
                        <tr key={p.id}>
                          <td className="py-2.5">
                            <p className="font-medium">{p.firstName} {p.lastName}</p>
                            <p className="font-mono text-xs text-muted">{p.studentNo ?? "—"}</p>
                          </td>
                          <td className="py-2.5">
                            <select name={`att:${p.id}`} defaultValue={r?.status ?? ""} aria-label={`${p.firstName} ${p.lastName} yoklama durumu`} className={`${inputClass} w-44`}>
                              <option value="">— kayıt yok —</option>
                              {Object.entries(ATT).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}
                            </select>
                          </td>
                          <td className="py-2.5 text-xs text-muted">
                            {r ? `${r.method === "qr" ? "QR" : "Manuel"} · ${fmtDate(r.updatedAt, true)}` : "—"}
                            {r && r.changes.length > 1 && <span className="block">{r.changes.length} değişiklik{r.changes[0].reason ? ` · son gerekçe: ${r.changes[0].reason}` : ""}</span>}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <label className="block text-sm font-medium">
                Değişiklik gerekçesi <span className="text-xs font-normal text-muted">(mevcut bir kaydı değiştiriyorsan zorunlu)</span>
                <input name="reason" maxLength={300} className={`${inputClass} mt-1.5`} />
              </label>
            </ActionForm>
          ) : (
            <p className="text-sm text-muted">Bu etkinlikte henüz katılımını onaylamış katılımcı yok.</p>
          )}
        </Card>
      )}

      {/* ───────── Yönetim: süre ve hakediş ───────── */}
      {manage && (
        <Card title="Gerçekleşen süre" desc="Eğitmen gerçekleşen süreyi girer, organizatör onaylar. Ücret onaylanan süre üzerinden otomatik hesaplanır.">
          {t.durationApprovedAt ? (
            <Alert kind="success" title={`Onaylanan süre: ${t.actualMinutes} dakika`}>
              {fmtDate(t.durationApprovedAt, true)} tarihinde onaylandı ve hakedişler oluşturuldu.{" "}
              <Link href="/panel/hakedis" className="font-medium text-primary hover:underline">Hakedişleri gör</Link>
            </Alert>
          ) : (
            <div className="flex flex-wrap items-end gap-6">
              <ActionForm action={reportDurationAction.bind(null, id)} submitLabel="Süreyi kaydet" variant="secondary" size="sm" className="flex flex-wrap items-end gap-3">
                <label className="block text-sm font-medium">
                  Gerçekleşen süre (dk) <span className="text-xs font-normal text-muted">· planlanan {t.plannedMinutes}</span>
                  <input type="number" name="minutes" min={0} max={600} defaultValue={t.actualMinutes ?? t.plannedMinutes} className={`${inputClass} mt-1.5 w-36`} />
                </label>
              </ActionForm>
              {access.organizer && t.actualMinutes !== null && (
                <ActionForm action={approveDurationAction.bind(null, id)} submitLabel={`${t.actualMinutes} dakikayı onayla`} size="sm" inline confirm="Süre onaylanınca hakedişler oluşur ve süre buradan değiştirilemez. Emin misin?" />
              )}
            </div>
          )}
        </Card>
      )}

      {/* ───────── Organizatör: planlama ───────── */}
      {access.organizer && (
        <Card title="Planlama ve eğitmenler">
          <ActionForm action={updateTrainingAction.bind(null, id)} submitLabel="Eğitimi güncelle" pendingText="Kaydediliyor…">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="block text-sm font-medium lg:col-span-2">Başlık<input name="title" defaultValue={t.title} required className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Başlangıç<input type="datetime-local" name="startsAt" defaultValue={toLocalInput(t.startsAt)} required className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Planlanan süre (dk)<input type="number" name="plannedMinutes" defaultValue={t.plannedMinutes} min={15} max={600} required className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium lg:col-span-2">Konum<input name="location" defaultValue={t.location} required className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium lg:col-span-2">Açıklama<input name="description" defaultValue={t.description ?? ""} className={`${inputClass} mt-1.5`} /></label>
            </div>
          </ActionForm>

          <h3 className="mb-2 mt-8 font-display">Atanan eğitmenler</h3>
          <ul className="divide-y divide-line">
            {t.instructors.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <span className="flex-1 font-medium">{i.user.firstName} {i.user.lastName}</span>
                <Badge tone="primary">{ROLE_LABELS[i.role]}</Badge>
                <span className="text-xs text-muted">{i.hourlyRate !== null ? `Özel ücret: ${Number(i.hourlyRate)} ₺/saat` : "Tarifeden"}</span>
                <ActionForm action={unassignInstructorAction.bind(null, id, i.id)} submitLabel={<><Trash2 className="size-4" aria-hidden /><span className="sr-only">Kaldır</span></>} variant="ghost" size="sm" inline confirm="Atama kaldırılacak. Emin misin?" />
              </li>
            ))}
          </ul>
          {staff.length ? (
            <ActionForm action={assignInstructorAction.bind(null, id)} submitLabel="Ata" size="sm" variant="secondary" className="mt-3 grid items-end gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
              <label className="block text-sm font-medium">Kişi
                <select name="userId" className={`${inputClass} mt-1.5`}>
                  {[...new Map(staff.map((s) => [s.userId, s])).values()].map((s) => <option key={s.userId} value={s.userId}>{s.user.firstName} {s.user.lastName}</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium">Görev
                <select name="role" className={`${inputClass} mt-1.5`}>
                  <option value="INSTRUCTOR">Eğitmen</option>
                  <option value="ASSISTANT_INSTRUCTOR">Yardımcı eğitmen</option>
                </select>
              </label>
              <label className="block text-sm font-medium">Özel ücret (₺/saat)<input name="hourlyRate" type="number" min={0} step="0.01" placeholder="tarifeden" className={`${inputClass} mt-1.5`} /></label>
            </ActionForm>
          ) : (
            <p className="mt-3 text-sm text-muted">Önce etkinlik ekibine eğitmen ya da yardımcı eğitmen ekle.</p>
          )}

          <div className="mt-8 border-t border-line pt-5">
            <ActionForm action={deleteTrainingAction.bind(null, id)} submitLabel={<><Trash2 className="size-4" aria-hidden /> Eğitimi sil</>} variant="danger" size="sm" inline confirm="Eğitim, materyalleri ve yoklama kayıtlarıyla birlikte silinecek. Bu işlem geri alınamaz. Emin misin?" />
          </div>
        </Card>
      )}
    </div>
  );
}

function Card({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-surface p-6">
      <h2 className="font-display text-xl">{title}</h2>
      {desc && <p className="mt-1 text-sm text-muted">{desc}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}
