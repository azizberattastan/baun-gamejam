import Link from "next/link";
import { Award, BadgeCheck, Ban, Download, ExternalLink, FileBadge, Settings2, UsersRound, Zap } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { CERTIFICATE_KINDS, CERTIFICATE_META, type CertificateKindKey } from "@/lib/certificate-rules";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { issueEligibleAction, issueOneAction, revokeCertificateAction } from "@/server/actions/certificates";
import { getCertificateBoard, listMyCertificates } from "@/server/services/certificates";
import { CertificateTemplateForm } from "@/components/certificates/template-form";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Belgeler" };
export const dynamic = "force-dynamic";

type Params = { sekme?: string; etkinlik?: string; tur?: string };
type User = Awaited<ReturnType<typeof requireActiveUser>>;
const tab = (active: boolean) => cn("rounded-lg border px-3 py-2 text-sm font-medium", active ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg");

export default async function CertificatesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await requireActiveUser("/panel/belgeler");
  const sp = await searchParams;
  const allowed = organizedEventIds(user);
  const events = allowed === "ALL" || allowed.length
    ? await db.event.findMany({ where: allowed === "ALL" ? {} : { id: { in: allowed } }, select: { id: true, name: true }, orderBy: { applicationStart: "desc" } })
    : [];
  const managing = sp.sekme === "yonetim" && events.length > 0;

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">Trophy case</p>
        <h1 className="mt-2 font-display text-3xl">Belgeler</h1>
        <p className="mt-1 text-muted">Katılım, teşekkür ve ödül belgelerin. Her belge, üzerindeki QR kodla ya da numarasıyla <Link href="/belge" className="font-semibold text-primary hover:underline">doğrulanabilir</Link>.</p>
      </div>
      {events.length > 0 && (
        <nav aria-label="Sekmeler" className="flex flex-wrap gap-2">
          <Link href="/panel/belgeler" className={tab(!managing)} aria-current={!managing ? "page" : undefined}>Belgelerim</Link>
          <Link href="/panel/belgeler?sekme=yonetim" className={tab(managing)} aria-current={managing ? "page" : undefined}>Belge yönetimi</Link>
        </nav>
      )}
      {managing ? <Manage user={user} events={events} sp={sp} /> : <Mine user={user} />}
    </div>
  );
}

async function Mine({ user }: { user: User }) {
  const list = await listMyCertificates(user);
  if (list.length === 0) return <EmptyState icon={<FileBadge className="size-7" />} title="Henüz belgen yok">Bir etkinliği tamamlayıp koşulları sağladığında belgen burada görünür ve sana bildirim gelir.</EmptyState>;
  return (
    <ul className="grid gap-4 md:grid-cols-2">
      {list.map((c) => (
        <li key={c.id} className={cn("flex flex-col rounded-2xl border bg-surface p-5", c.revokedAt ? "border-danger/40" : "border-line")}>
          <div className="flex items-start justify-between gap-3">
            <span className={cn("grid size-11 shrink-0 place-items-center rounded-lg", c.revokedAt ? "bg-danger/12 text-danger" : c.kind === "AWARD" ? "bg-warning/15 text-warning" : "bg-primary/12 text-primary")}>
              {c.kind === "AWARD" ? <Award className="size-5" aria-hidden /> : <FileBadge className="size-5" aria-hidden />}
            </span>
            {c.revokedAt ? <Badge tone="danger">İptal edildi</Badge> : <Badge tone="success">Geçerli</Badge>}
          </div>
          <h2 className="mt-3 font-display text-lg">{c.title}</h2>
          <p className="text-sm text-muted">{c.event.name} · {fmtDate(c.issuedAt)}</p>
          <p className="mt-2 text-sm leading-relaxed text-muted">{c.body}</p>
          <p className="mt-3 font-mono text-xs">{c.number}</p>
          {c.revokedAt ? (
            <p className="mt-3 text-sm text-danger">{fmtDate(c.revokedAt)} tarihinde iptal edildi: {c.revokeReason}</p>
          ) : (
            <div className="mt-auto flex flex-wrap gap-2 pt-4">
              <a href={`/api/certificates/${c.id}?indir=1`} className={buttonClass("primary", "sm")}><Download className="size-4" aria-hidden /> PDF indir</a>
              <a href={`/api/certificates/${c.id}`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>Görüntüle</a>
              <Link href={`/belge/${c.number}`} className={buttonClass("ghost", "sm")}>Doğrulama sayfası</Link>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

async function Manage({ user, events, sp }: { user: User; events: { id: string; name: string }[]; sp: Params }) {
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0].id;
  const kind: CertificateKindKey = CERTIFICATE_KINDS.find((k) => k === sp.tur) ?? "PARTICIPANT";
  const b = await getCertificateBoard(user, eventId, kind);
  const meta = CERTIFICATE_META[kind];
  const link = (e: string, k: CertificateKindKey) => `/panel/belgeler?sekme=yonetim&etkinlik=${e}&tur=${k}`;
  const issued = b.issued.filter((c) => !c.revokedAt), revoked = b.issued.filter((c) => c.revokedAt);

  return (
    <>
      <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
        {events.map((e) => <Link key={e.id} href={link(e.id, kind)} className={tab(e.id === eventId)} aria-current={e.id === eventId ? "page" : undefined}>{e.name}</Link>)}
      </nav>
      <nav aria-label="Belge türü" className="grid gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {b.kinds.map((k) => (
          <Link key={k.kind} href={link(eventId, k.kind)} aria-current={k.kind === kind ? "page" : undefined} className={cn("rounded-xl border p-3", k.kind === kind ? "border-primary bg-primary/10" : "border-line hover:border-line-strong")}>
            <span className="font-pixel text-2xl text-primary">{k.issued}</span>
            <span className="block text-sm font-semibold">{CERTIFICATE_META[k.kind].label}</span>
            <span className="mt-1 flex items-center gap-1 text-xs text-muted">{!k.enabled ? "kapalı" : k.auto ? <><Zap className="size-3 text-warning" aria-hidden /> otomatik</> : "elle"}</span>
          </Link>
        ))}
      </nav>

      {/* ───────── Verilebilecekler ───────── */}
      <section className="hud-frame" aria-labelledby="uygun">
        <div className="hud space-y-4 p-6">
          <div>
            <h2 id="uygun" className="flex items-center gap-2 font-display text-xl"><UsersRound className="size-5 text-primary" aria-hidden /> Belge bekleyenler <span className="font-pixel text-muted">{b.eligible.length}</span></h2>
            <p className="mt-1 text-sm text-muted">{meta.condition}</p>
          </div>
          {b.eligible.length > 0 ? (
            <>
              <ul className="grid gap-2 sm:grid-cols-2">
                {b.eligible.map((c) => <li key={`${c.userId}${c.refKey}`} className="rounded-lg bg-surface-2 px-3 py-2 text-sm"><b>{c.name}</b><span className="block text-xs text-muted">{c.detail}</span></li>)}
              </ul>
              <ActionForm action={issueEligibleAction.bind(null, eventId, kind)} submitLabel={<><BadgeCheck className="size-4" aria-hidden /> Uygun {b.eligible.length} kişiye belge ver</>} pendingText="Hazırlanıyor…" confirm={`${b.eligible.length} kişiye “${b.template.title}” verilecek ve e-postayla bildirilecek. Emin misin?`} />
            </>
          ) : (
            <Alert kind="info" title={kind === "AWARD" && b.others.length === 0 && issued.length === 0 ? "Sonuçlar açıklanınca ödül kazananlar burada listelenir." : "Koşulu sağlayıp belge bekleyen kimse yok."} />
          )}
          {b.others.length > 0 && (
            <details className="rounded-xl border border-line">
              <summary className="cursor-pointer p-4 text-sm font-medium">Koşulu sağlamayan ya da belgesi iptal edilen {b.others.length} kişi</summary>
              <ul className="divide-y divide-line border-t border-line">
                {b.others.map((c) => (
                  <li key={`${c.userId}${c.refKey}`} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
                    <div className="text-sm"><b>{c.name}</b> <span className="text-xs text-muted">· {c.detail}</span><span className="block text-xs text-warning">{c.reason ?? "Önceki belgesi iptal edildi; yeni numarayla yeniden verilebilir."}</span></div>
                    <ActionForm action={issueOneAction.bind(null, eventId, kind, c.userId, c.refKey)} submitLabel={c.reason ? "İstisna ile ver" : "Yeniden ver"} size="sm" variant="secondary" className="flex flex-wrap items-end gap-2" confirm={`${c.name} için belge verilecek. Emin misin?`}>
                      <label className="block min-w-40 flex-1 text-xs font-medium">Gerekçe {!c.reason && <span className="font-normal text-muted">(isteğe bağlı)</span>}<input name="note" maxLength={300} className={`${inputClass} mt-1`} /></label>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </section>

      {/* ───────── Verilmiş belgeler ───────── */}
      <section aria-labelledby="verilen" className="space-y-3">
        <h2 id="verilen" className="flex items-center gap-2 font-display text-xl"><FileBadge className="size-5 text-primary" aria-hidden /> Verilmiş belgeler <span className="font-pixel text-muted">{issued.length}</span></h2>
        {b.issued.length === 0 ? <p className="text-sm text-muted">Bu türden henüz belge verilmedi.</p> : (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {[...issued, ...revoked].map((c) => (
              <li key={c.id} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 text-sm">
                    <p className="flex flex-wrap items-center gap-2"><b className={c.revokedAt ? "text-muted line-through" : undefined}>{c.recipientName}</b>{c.revokedAt && <Badge tone="danger"><Ban className="size-3" aria-hidden /> İptal</Badge>}{c.overrideNote && <Badge tone="warning">istisna</Badge>}</p>
                    <p className="mt-0.5 text-xs text-muted"><span className="font-mono">{c.number}</span> · {fmtDate(c.issuedAt, true)} · {c.issuedById ? "elle" : "otomatik"}</p>
                    {c.overrideNote && <p className="text-xs text-muted">Gerekçe: {c.overrideNote}</p>}
                    {c.revokedAt && <p className="text-xs text-danger">{fmtDate(c.revokedAt, true)}: {c.revokeReason}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={`/api/certificates/${c.id}`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>PDF</a>
                    <Link href={`/belge/${c.number}`} className={buttonClass("ghost", "sm")}>Doğrula <ExternalLink className="size-3.5" aria-hidden /></Link>
                  </div>
                </div>
                {!c.revokedAt && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium text-muted hover:text-danger">Belgeyi iptal et</summary>
                    <ActionForm action={revokeCertificateAction.bind(null, c.id)} submitLabel="İptal et" size="sm" variant="danger" className="mt-2 flex flex-wrap items-end gap-2" confirm={`${c.recipientName} adına verilen belge kalıcı olarak geçersiz olacak ve sahibine gerekçesiyle bildirilecek. Emin misin?`}>
                      <label className="block min-w-48 flex-1 text-xs font-medium">İptal gerekçesi<input name="reason" required maxLength={300} className={`${inputClass} mt-1`} /></label>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ───────── Şablon ───────── */}
      <section aria-labelledby="sablon" className="rounded-2xl border border-line bg-surface p-5">
        <h2 id="sablon" className="flex items-center gap-2 font-display text-xl"><Settings2 className="size-5 text-primary" aria-hidden /> Şablon ve koşullar: {meta.label}</h2>
        <p className="mb-5 mt-1 text-sm text-muted">Değişiklik yalnızca bundan sonra verilecek belgeleri etkiler; verilmiş belgeler verildikleri andaki metin ve tasarımla saklanır.</p>
        <CertificateTemplateForm key={`${eventId}-${kind}`} eventId={eventId} eventName={b.event.name} kind={kind} template={b.template} eventThreshold={b.event.attendanceThreshold} />
      </section>
    </>
  );
}
