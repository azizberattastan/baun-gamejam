import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ArrowLeft, Eye, Trash2 } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { hasEventRole, ROLE_LABELS } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { toLocalInput } from "@/server/services/event-admin";
import {
  activateThemeAction, addMemberAction, deleteFaqAction, deleteSponsorAction, removeMemberAction, saveCriteriaAction, saveFaqAction, saveFieldsAction,
  saveSponsorAction, saveThemeAction, updateGeneralAction, updateScheduleAction,
} from "@/server/actions/event-admin";
import { LAYOUT_SECTIONS, SPONSOR_TIERS, fmtMoney, readLayout } from "@/lib/event-layout";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, buttonClass } from "@/components/ui/primitives";
import { EventScope } from "@/components/events/event-ui";

export const metadata = { title: "Etkinlik ayarları" };
export const dynamic = "force-dynamic";

const SECTIONS = [
  ["genel", "Genel"], ["takvim", "Takvim & kontenjan"], ["tema", "Görsel tema"],
  ["sponsorlar", "Sponsorlar"], ["sss", "SSS"], ["form", "Başvuru formu"], ["kriterler", "Kriterler"], ["ekip", "Ekip"],
] as const;

export default async function EventSettings({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/etkinlikler/${id}`);
  const e = await db.event.findUnique({
    where: { id },
    include: {
      themes: { orderBy: { version: "desc" } },
      applicationFields: { orderBy: { sortOrder: "asc" } },
      criteria: { orderBy: { sortOrder: "asc" }, include: { _count: { select: { scores: true } } } },
      sponsors: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
      faqs: { orderBy: [{ sortOrder: "asc" }, { question: "asc" }] },
      members: { where: { role: { not: "PARTICIPANT" } }, include: { user: { select: { firstName: true, lastName: true, email: true } } }, orderBy: { createdAt: "asc" } },
    },
  });
  // Yetkisiz etkinliğe erişim: kaydın varlığı da gizlenir.
  if (!e || !hasEventRole(user, e.id, ["ORGANIZER"])) notFound();
  const theme = e.themes.find((t) => t.id === e.activeThemeId) ?? e.themes[0];
  const weightSum = e.criteria.reduce((s, c) => s + Number(c.weight), 0);
  const layout = readLayout(theme?.layout);
  const fileClass = "block w-full text-sm text-muted file:mr-3 file:rounded-md file:border-0 file:bg-surface-2 file:px-3 file:py-2 file:text-sm file:font-medium file:text-fg hover:file:bg-primary/15";

  return (
    <div className="space-y-6">
      <Link href="/panel/etkinlikler" className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> Etkinlik yönetimi
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p lang="en" className="pixel-label text-accent">Level editor</p>
          <h1 className="mt-2 font-display text-3xl">{e.name}</h1>
        </div>
        <Link href={`/etkinlikler/${e.slug}`} target="_blank" className={buttonClass("secondary", "sm")}>
          <Eye className="size-4" aria-hidden /> {e.status === "DRAFT" ? "Ön izle" : "Sayfayı gör"}
        </Link>
      </div>
      {e.status === "DRAFT" && <Alert kind="warning" title="Bu etkinlik taslak">Ziyaretçiler göremez. Hazır olunca &quot;Genel&quot; bölümünden durumu &quot;Yayında&quot; yap.</Alert>}

      <nav aria-label="Ayar bölümleri" className="sticky top-16 z-10 -mx-1 flex gap-1 overflow-x-auto border-b border-line bg-bg/90 px-1 py-2 backdrop-blur">
        {SECTIONS.map(([k, label]) => (
          <a key={k} href={`#${k}`} className="shrink-0 rounded-md px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-fg">{label}</a>
        ))}
      </nav>

      <Card id="genel" title="Genel bilgiler">
        <ActionForm action={updateGeneralAction.bind(null, e.id)} submitLabel="Kaydet" pendingText="Kaydediliyor…">
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
            <L label="Etkinlik adı"><input name="name" defaultValue={e.name} required maxLength={100} className={inputClass} /></L>
            <L label="Yıl"><input name="year" type="number" defaultValue={e.year} required className={inputClass} /></L>
            <L label="Durum">
              <select name="status" defaultValue={e.status} className={inputClass}>
                <option value="DRAFT" disabled={e.status === "ARCHIVED"}>Taslak</option>
                <option value="PUBLISHED" disabled={e.status === "ARCHIVED"}>Yayında</option>
                <option value="ARCHIVED">Arşiv</option>
              </select>
            </L>
          </div>
          <L label="Slogan"><input name="tagline" defaultValue={e.tagline ?? ""} maxLength={140} className={inputClass} /></L>
          <L label="Açıklama"><textarea name="description" defaultValue={e.description} rows={4} required className={inputClass} /></L>
          <div className="grid gap-4 sm:grid-cols-3">
            <L label="Konum"><input name="location" defaultValue={e.location} required className={inputClass} /></L>
            <L label="İletişim e-postası"><input name="contactEmail" type="email" defaultValue={e.contactEmail} required className={inputClass} /></L>
            <L label="İletişim telefonu"><input name="contactPhone" defaultValue={e.contactPhone ?? ""} className={inputClass} /></L>
          </div>
          <L label="Yarışma kuralları" hint="Her satır bir kural olarak gösterilir."><textarea name="rules" defaultValue={e.rules ?? ""} rows={5} className={inputClass} /></L>
        </ActionForm>
      </Card>

      <Card id="takvim" title="Takvim, kontenjan ve öncelik">
        <ActionForm action={updateScheduleAction.bind(null, e.id)} submitLabel="Kaydet" pendingText="Kaydediliyor…">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {([
              ["applicationStart", "Başvuru başlangıcı", e.applicationStart], ["applicationEnd", "Başvuru bitişi", e.applicationEnd],
              ["trainingStart", "Eğitim başlangıcı", e.trainingStart], ["trainingEnd", "Eğitim bitişi", e.trainingEnd],
              ["jamStart", "Game Jam başlangıcı", e.jamStart], ["jamEnd", "Game Jam bitişi (teslim)", e.jamEnd],
              ["resultsAt", "Sonuç açıklama", e.resultsAt], ["themeRevealAt", "Tema açıklama anı", e.themeRevealAt],
            ] as const).map(([name, label, value]) => (
              <L key={name} label={label}><input type="datetime-local" name={name} defaultValue={toLocalInput(value)} className={inputClass} /></L>
            ))}
          </div>
          <L label="Yarışma teması (gizli)" hint="Tema açıklama anına kadar hiçbir ziyaretçi ya da katılımcı göremez.">
            <input name="jamTheme" defaultValue={e.jamTheme ?? ""} maxLength={120} autoComplete="off" className={inputClass} />
          </L>
          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
            <L label="Programcı kontenjanı"><input type="number" name="quotaProgrammer" min={0} defaultValue={e.quotaProgrammer} className={inputClass} /></L>
            <L label="Tasarımcı kontenjanı"><input type="number" name="quotaDesigner" min={0} defaultValue={e.quotaDesigner} className={inputClass} /></L>
            <L label="Katılım onay süresi (gün)"><input type="number" name="confirmDays" min={1} defaultValue={e.confirmDays} className={inputClass} /></L>
            <L label="Sınıf önceliği puanı"><input type="number" step="0.5" name="priorityClassBonus" min={0} defaultValue={Number(e.priorityClassBonus)} className={inputClass} /></L>
            <L label="Önceki ret önceliği puanı"><input type="number" step="0.5" name="priorityRejectedBonus" min={0} defaultValue={Number(e.priorityRejectedBonus)} className={inputClass} /></L>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <L label="Devam eşiği (%)" hint="Katılım belgesi için gereken en düşük devam oranı."><input type="number" name="attendanceThreshold" min={0} max={100} defaultValue={e.attendanceThreshold} className={inputClass} /></L>
            <L label="Geç sayılma süresi (dk)" hint="Başlangıçtan bu kadar sonra gelen geç sayılır."><input type="number" name="lateAfterMinutes" min={0} max={240} defaultValue={e.lateAfterMinutes} className={inputClass} /></L>
            <label className="flex items-center gap-2 self-center text-sm font-medium">
              <input type="checkbox" name="lateCountsAsPresent" defaultChecked={e.lateCountsAsPresent} className="size-4 accent-[var(--primary)]" /> Geç katılım devam sayılsın
            </label>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Öncelikli sınıflar</legend>
            <div className="mt-2 flex flex-wrap gap-3">
              {[1, 2, 3, 4, 5, 6].map((y) => (
                <label key={y} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                  <input type="checkbox" name="priorityClassYears" value={y} defaultChecked={e.priorityClassYears.includes(y)} className="size-4 accent-[var(--primary)]" /> {y}. sınıf
                </label>
              ))}
            </div>
          </fieldset>
        </ActionForm>
      </Card>

      <Card id="tema" title="Görsel tema" desc="Her kayıt yeni bir tema sürümü oluşturur; eski sürümler korunur ve tek tıkla geri alınabilir.">
        <div className="grid gap-6 lg:grid-cols-2">
          <ActionForm action={saveThemeAction.bind(null, e.id)} submitLabel="Yeni sürüm olarak kaydet" pendingText="Kaydediliyor…">
            <div className="grid grid-cols-2 gap-4">
              <L label="Ana renk"><input type="color" name="primaryColor" defaultValue={theme?.primaryColor ?? "#8b5cf6"} className="h-11 w-full cursor-pointer rounded-lg border border-line-strong bg-bg-elev p-1" /></L>
              <L label="Vurgu rengi"><input type="color" name="accentColor" defaultValue={theme?.accentColor ?? "#22d3ee"} className="h-11 w-full cursor-pointer rounded-lg border border-line-strong bg-bg-elev p-1" /></L>
              <L label="Başlık yazı tipi">
                <select name="fontFamily" defaultValue={theme?.fontFamily ?? "chakra"} className={inputClass}>
                  <option value="chakra">Arcade (Russo One)</option>
                  <option value="grotesk">Sade (Rubik)</option>
                  <option value="pixel">Piksel (Jersey 15)</option>
                </select>
              </L>
              <L label="Arka plan">
                <select name="backgroundStyle" defaultValue={theme?.backgroundStyle ?? "grid"} className={inputClass}>
                  <option value="grid">Izgara</option>
                  <option value="stars">Yıldızlar</option>
                  <option value="plain">Düz</option>
                </select>
              </L>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <L label="Logo" hint="PNG, JPG ya da WebP · en fazla 5 MB. Kare görsel önerilir."><input type="file" name="logo" accept="image/png,image/jpeg,image/webp" className={fileClass} /></L>
                {theme?.logoFileId && (
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/brand/${theme.logoFileId}`} alt="Geçerli logo" className="size-14 rounded-lg border border-line bg-bg-elev object-contain p-1" />
                    <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="removeLogo" className="size-4 accent-[var(--danger)]" /> Logoyu kaldır</label>
                  </div>
                )}
              </div>
              <div className="space-y-2">
                <L label="Kapak görseli" hint="Etkinlik sayfasının üst bölümünde arka plan olur. Yatay görsel önerilir."><input type="file" name="cover" accept="image/png,image/jpeg,image/webp" className={fileClass} /></L>
                {theme?.coverFileId && (
                  <div className="flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/api/brand/${theme.coverFileId}`} alt="Geçerli kapak" className="h-14 w-24 rounded-lg border border-line object-cover" />
                    <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="removeCover" className="size-4 accent-[var(--danger)]" /> Kapağı kaldır</label>
                  </div>
                )}
              </div>
            </div>
            <fieldset className="rounded-xl border border-line p-4">
              <legend className="px-1 text-sm font-medium">Etkinlik sayfası düzeni</legend>
              <p className="mb-3 text-xs text-muted">Bölümlerin sırasını numarayla belirle, göstermek istemediklerinin işaretini kaldır. İçeriği olmayan bölüm zaten görünmez.</p>
              <input type="hidden" name="layoutForm" value="1" />
              <ul className="grid gap-2 sm:grid-cols-2">
                {layout.order.map((key, i) => {
                  const label = LAYOUT_SECTIONS.find((x) => x.key === key)!.label;
                  return (
                    <li key={key} className="flex items-center gap-3 rounded-lg bg-surface-2 px-3 py-2">
                      <input type="number" name={`pos_${key}`} defaultValue={i + 1} min={1} max={99} aria-label={`${label}: sıra`} className="h-8 w-14 rounded-md border border-line-strong bg-bg-elev px-2 text-center font-pixel text-base" />
                      <label className="flex flex-1 items-center justify-between gap-2 text-sm">
                        {label}
                        <input type="checkbox" name={`show_${key}`} defaultChecked={!layout.hidden.includes(key)} aria-label={`${label}: göster`} className="size-4 accent-[var(--primary)]" />
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          </ActionForm>
          <div>
            <p className="mb-3 text-sm font-medium">Tema geçmişi</p>
            <ul className="space-y-2">
              {e.themes.map((t) => (
                <li key={t.id}>
                  <EventScope theme={t} className="flex items-center gap-3 rounded-xl border border-line p-3">
                    <span className="flex gap-1" aria-hidden>
                      <span className="size-6 rounded bg-primary" />
                      <span className="size-6 rounded bg-accent" />
                    </span>
                    <span className="min-w-0 flex-1 text-sm">
                      <b className="font-pixel text-lg">v{t.version}</b> <span className="text-muted">· {fmtDate(t.createdAt)}</span>
                    </span>
                    {t.id === e.activeThemeId ? (
                      <Badge tone="success">Etkin</Badge>
                    ) : (
                      <ActionForm action={activateThemeAction.bind(null, e.id, t.id)} submitLabel="Etkinleştir" variant="secondary" size="sm" inline />
                    )}
                  </EventScope>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Card>

      <Card id="sponsorlar" title="Sponsorlar" desc="Ad, logo, bağlantı ve kategori etkinlik sayfasında görünür. Nakdi ve ayni destek tutarları yalnızca organizatörlere görünür ve bütçeye yansır.">
        <ul className="mb-5 space-y-3">
          {e.sponsors.map((sp) => (
            <li key={sp.id}>
              <details className="group rounded-xl border border-line open:border-primary/50">
                <summary className="flex cursor-pointer flex-wrap items-center gap-3 p-4">
                  {sp.logoFileId ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={`/api/brand/${sp.logoFileId}`} alt="" className="size-10 rounded-md border border-line bg-white object-contain p-1" />
                  ) : (
                    <span className="grid size-10 place-items-center rounded-md bg-surface-2 font-pixel text-lg text-primary" aria-hidden>{sp.name[0]}</span>
                  )}
                  <span className="min-w-0 flex-1 font-semibold">{sp.name}</span>
                  <Badge tone="accent">{sp.tier}</Badge>
                  {!sp.isPublic && <Badge>Sayfada gizli</Badge>}
                  <span className="text-xs text-muted">
                    {sp.cashAmount ? `Nakdi ${fmtMoney(sp.cashAmount)}` : ""}{sp.cashAmount && sp.inKindValue ? " · " : ""}{sp.inKindValue ? `Ayni ${fmtMoney(sp.inKindValue)}` : ""}
                  </span>
                </summary>
                <div className="border-t border-line p-4">
                  <SponsorFields eventId={e.id} sponsor={{ ...sp, cashAmount: sp.cashAmount ? Number(sp.cashAmount) : null, inKindValue: sp.inKindValue ? Number(sp.inKindValue) : null }} fileClass={fileClass} />
                  <div className="mt-3">
                    <ActionForm action={deleteSponsorAction.bind(null, e.id, sp.id)} submitLabel={<><Trash2 className="size-4" aria-hidden /> Sponsoru sil</>} variant="ghost" size="sm" inline confirm={`"${sp.name}" silinsin mi? Bu sponsora bağlı bütçe kayıtları sponsorsuz kalır.`} />
                  </div>
                </div>
              </details>
            </li>
          ))}
          {e.sponsors.length === 0 && <li className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-muted">Henüz sponsor eklenmedi.</li>}
        </ul>
        <h3 className="mb-3 text-sm font-semibold">Yeni sponsor</h3>
        <SponsorFields eventId={e.id} sponsor={null} fileClass={fileClass} />
      </Card>

      <Card id="sss" title="Sık sorulan sorular" desc="Etkinlik sayfasında ve (öne çıkan etkinlikse) ana sayfada görünür.">
        <ul className="mb-5 space-y-3">
          {e.faqs.map((q) => (
            <li key={q.id}>
              <details className="rounded-xl border border-line open:border-primary/50">
                <summary className="flex cursor-pointer items-center gap-3 p-4 font-medium">
                  <span className="font-pixel text-base text-muted">{String(q.sortOrder).padStart(2, "0")}</span> {q.question}
                </summary>
                <div className="border-t border-line p-4">
                  <FaqFields eventId={e.id} faq={q} />
                  <div className="mt-3">
                    <ActionForm action={deleteFaqAction.bind(null, e.id, q.id)} submitLabel={<><Trash2 className="size-4" aria-hidden /> Soruyu sil</>} variant="ghost" size="sm" inline confirm="Bu soru silinsin mi?" />
                  </div>
                </div>
              </details>
            </li>
          ))}
          {e.faqs.length === 0 && <li className="rounded-xl border border-dashed border-line p-5 text-center text-sm text-muted">Henüz soru eklenmedi.</li>}
        </ul>
        <h3 className="mb-3 text-sm font-semibold">Yeni soru</h3>
        <FaqFields eventId={e.id} faq={null} />
      </Card>

      <Card id="form" title="Başvuru formu alanları" desc="Zorunlu alanlar (ad, öğrenci no, transkript vb.) her zaman sorulur. İsteğe bağlı alanları buradan aç/kapat.">
        <ActionForm action={saveFieldsAction.bind(null, e.id)} submitLabel="Kaydet" pendingText="Kaydediliyor…">
          <table className="w-full text-sm">
            <thead className="text-left text-xs uppercase tracking-wider text-muted">
              <tr><th scope="col" className="pb-2">Alan</th><th scope="col" className="pb-2">Formda göster</th><th scope="col" className="pb-2">Zorunlu</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {e.applicationFields.map((f) => (
                <tr key={f.key}>
                  <td className="py-3 font-medium">{f.label}</td>
                  <td><input type="checkbox" name={`visible:${f.key}`} defaultChecked={f.visible} aria-label={`${f.label}: formda göster`} className="size-4 accent-[var(--primary)]" /></td>
                  <td><input type="checkbox" name={`required:${f.key}`} defaultChecked={f.required} aria-label={`${f.label}: zorunlu`} className="size-4 accent-[var(--primary)]" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </ActionForm>
      </Card>

      <Card id="kriterler" title="Değerlendirme kriterleri" desc={`Ağırlıkların toplamı 100 olmalı (şu an ${weightSum}). Puan verilmiş kriter silinemez.`}>
        <ActionForm action={saveCriteriaAction.bind(null, e.id)} submitLabel="Kriterleri kaydet" pendingText="Kaydediliyor…">
          <div className="space-y-2">
            <div className="grid grid-cols-[1fr_5rem_5rem_3rem] gap-3 text-xs uppercase tracking-wider text-muted">
              <span>Kriter</span><span>Ağırlık %</span><span>En yüksek</span><span>Sil</span>
            </div>
            {[...e.criteria, null].map((c, i) => (
              <div key={c?.id ?? "new"} className="grid grid-cols-[1fr_5rem_5rem_3rem] items-center gap-3">
                <input type="hidden" name="id" value={c?.id ?? ""} />
                <input name="name" defaultValue={c?.name ?? ""} maxLength={80} placeholder={c ? undefined : "Yeni kriter ekle…"} aria-label={`Kriter ${i + 1} adı`} className={inputClass} />
                <input name="weight" type="number" step="0.5" min={0} max={100} defaultValue={c ? Number(c.weight) : ""} aria-label={`Kriter ${i + 1} ağırlığı`} className={inputClass} />
                <input name="maxScore" type="number" min={1} max={100} defaultValue={c?.maxScore ?? 10} aria-label={`Kriter ${i + 1} en yüksek puanı`} className={inputClass} />
                {c ? (
                  <input type="checkbox" name="remove" value={c.id} disabled={c._count.scores > 0} title={c._count.scores > 0 ? "Puan verilmiş, silinemez" : "Sil"} aria-label={`${c.name} kriterini sil`} className="size-4 justify-self-center accent-[var(--danger)]" />
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>
        </ActionForm>
      </Card>

      <Card id="ekip" title="Ekip ve roller" desc="Aynı kişiye birden fazla rol verilebilir. Hesabı olmayan kişiye aktivasyon bağlantısı gönderilir.">
        <ul className="mb-6 divide-y divide-line">
          {e.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{m.user.firstName} {m.user.lastName} {m.title && <span className="font-normal text-muted">· {m.title}</span>}</p>
                <p className="truncate text-xs text-muted">{m.user.email}</p>
              </div>
              <Badge tone="primary">{ROLE_LABELS[m.role]}</Badge>
              <ActionForm
                action={removeMemberAction.bind(null, e.id, m.id)}
                submitLabel={<><Trash2 className="size-4" aria-hidden /><span className="sr-only">Çıkar</span></>}
                variant="ghost" size="sm" inline
                confirm={`${m.user.firstName} ${m.user.lastName} bu rolden çıkarılacak ve yetkileri hemen kaldırılacak. Emin misin?`}
              />
            </li>
          ))}
        </ul>
        <ActionForm action={addMemberAction.bind(null, e.id)} submitLabel="Ekibe ekle" pendingText="Ekleniyor…">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <L label="E-posta"><input name="email" type="email" required className={inputClass} /></L>
            <L label="Rol">
              <select name="role" className={inputClass} defaultValue="INSTRUCTOR">
                <option value="ORGANIZER">Organizatör</option>
                <option value="INSTRUCTOR">Eğitmen</option>
                <option value="ASSISTANT_INSTRUCTOR">Yardımcı eğitmen</option>
                <option value="JURY">Jüri</option>
              </select>
            </L>
            <L label="Unvan" hint="Etkinlik sayfasında görünür."><input name="title" maxLength={80} className={inputClass} /></L>
            <L label="Ad" hint="Yalnızca yeni hesap için."><input name="firstName" maxLength={60} className={inputClass} /></L>
            <L label="Soyad" hint="Yalnızca yeni hesap için."><input name="lastName" maxLength={60} className={inputClass} /></L>
          </div>
        </ActionForm>
      </Card>
    </div>
  );
}

type SponsorRow = { id: string; name: string; tier: string; url: string | null; sortOrder: number; isPublic: boolean; logoFileId: string | null; cashAmount: number | null; inKindNote: string | null; inKindValue: number | null };

function SponsorFields({ eventId, sponsor, fileClass }: { eventId: string; sponsor: SponsorRow | null; fileClass: string }) {
  return (
    <ActionForm action={saveSponsorAction.bind(null, eventId, sponsor?.id ?? null)} submitLabel={sponsor ? "Kaydet" : "Sponsor ekle"} pendingText="Kaydediliyor…" variant={sponsor ? "secondary" : "primary"} resetOnSuccess={!sponsor}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <L label="Sponsor adı"><input name="name" defaultValue={sponsor?.name ?? ""} required maxLength={100} className={inputClass} /></L>
        <L label="Kategori">
          <input name="tier" defaultValue={sponsor?.tier ?? "Destekçi"} list="sponsor-kategorileri" required maxLength={40} className={inputClass} />
          <datalist id="sponsor-kategorileri">{SPONSOR_TIERS.map((t) => <option key={t} value={t} />)}</datalist>
        </L>
        <L label="Bağlantı"><input name="url" type="url" defaultValue={sponsor?.url ?? ""} placeholder="https://" maxLength={190} className={inputClass} /></L>
        <L label="Sıra"><input name="sortOrder" type="number" min={0} max={999} defaultValue={sponsor?.sortOrder ?? 0} className={inputClass} /></L>
        <L label="Nakdi destek (TL)" hint="Bütçeye gelir olarak yansır."><input name="cashAmount" inputMode="decimal" defaultValue={sponsor?.cashAmount ?? ""} placeholder="0" className={inputClass} /></L>
        <L label="Ayni destek" hint="Ne verildi?"><input name="inKindNote" defaultValue={sponsor?.inKindNote ?? ""} maxLength={300} placeholder="Örn. 30 kişilik öğle yemeği" className={inputClass} /></L>
        <L label="Ayni desteğin değeri (TL)" hint="Tahmini parasal karşılığı."><input name="inKindValue" inputMode="decimal" defaultValue={sponsor?.inKindValue ?? ""} placeholder="0" className={inputClass} /></L>
        <L label="Logo" hint="PNG, JPG ya da WebP · en fazla 5 MB"><input type="file" name="logo" accept="image/png,image/jpeg,image/webp" className={fileClass} /></L>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <label className="inline-flex items-center gap-2"><input type="checkbox" name="isPublic" defaultChecked={sponsor?.isPublic ?? true} className="size-4 accent-[var(--primary)]" /> Etkinlik sayfasında göster</label>
        {sponsor?.logoFileId && <label className="inline-flex items-center gap-2"><input type="checkbox" name="removeLogo" className="size-4 accent-[var(--danger)]" /> Logoyu kaldır</label>}
      </div>
    </ActionForm>
  );
}

function FaqFields({ eventId, faq }: { eventId: string; faq: { id: string; question: string; answer: string; sortOrder: number } | null }) {
  return (
    <ActionForm action={saveFaqAction.bind(null, eventId, faq?.id ?? null)} submitLabel={faq ? "Kaydet" : "Soru ekle"} pendingText="Kaydediliyor…" variant={faq ? "secondary" : "primary"} resetOnSuccess={!faq}>
      <div className="grid gap-4 sm:grid-cols-[1fr_6rem]">
        <L label="Soru"><input name="question" defaultValue={faq?.question ?? ""} required minLength={5} maxLength={200} className={inputClass} /></L>
        <L label="Sıra"><input name="sortOrder" type="number" min={0} max={999} defaultValue={faq?.sortOrder ?? 0} className={inputClass} /></L>
      </div>
      <L label="Cevap"><textarea name="answer" defaultValue={faq?.answer ?? ""} required minLength={5} maxLength={1500} rows={3} className={inputClass} /></L>
    </ActionForm>
  );
}

function Card({ id, title, desc, children }: { id: string; title: string; desc?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-32 rounded-2xl border border-line bg-surface p-6">
      <h2 id={`${id}-h`} className="font-display text-xl">{title}</h2>
      {desc && <p className="mt-1 text-sm text-muted">{desc}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

function L({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium">
      {label}
      <span className="mt-1.5 block">{children}</span>
      {hint && <span className="mt-1 block text-xs font-normal text-muted">{hint}</span>}
    </label>
  );
}
