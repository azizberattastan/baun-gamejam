import Link from "next/link";
import { CheckCircle2, Inbox, Mail, RefreshCw, XCircle } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { retryOutboxAction } from "@/server/actions/notify";
import { GLOBAL_SCOPE, getOutbox, listTemplates } from "@/server/services/mailer";
import { TemplateEditor } from "@/components/notify/template-editor";
import { ActionForm } from "@/components/ui/action-form";
import { Alert, Badge, EmptyState, cn } from "@/components/ui/primitives";

export const metadata = { title: "E-posta şablonları" };
export const dynamic = "force-dynamic";

const SOURCE = { custom: ["Özelleştirildi", "primary"], global: ["Genel ayardan", "accent"], default: ["Varsayılan", "neutral"] } as const;
const STATUS = { SENT: ["Gönderildi", "success"], FAILED: ["Başarısız", "danger"], PENDING: ["Bekliyor", "warning"], SKIPPED: ["Gönderilmedi", "neutral"] } as const;

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ kapsam?: string }> }) {
  const user = await requireActiveUser("/panel/sablonlar");
  const allowed = organizedEventIds(user);
  const events = await db.event.findMany({ where: allowed === "ALL" ? {} : { id: { in: allowed } }, select: { id: true, name: true }, orderBy: { applicationStart: "desc" } });
  const scopes = [...(user.isSystemAdmin ? [{ id: GLOBAL_SCOPE, name: "Genel (tüm site)" }] : []), ...events];
  if (scopes.length === 0) {
    return <EmptyState icon={<Mail className="size-7" />} title="Bu sayfaya erişimin yok">E-posta şablonlarını organizatörler ve sistem yöneticisi yönetir.</EmptyState>;
  }
  const sp = await searchParams;
  const scope = scopes.find((s) => s.id === sp.kapsam)?.id ?? scopes[0].id;
  const [templates, outbox] = await Promise.all([listTemplates(user, scope), getOutbox(user, scope)]);
  const groups = [
    ...(scope === GLOBAL_SCOPE ? [["Hesap işlemleri", templates.filter((t) => t.scope === "system")] as const] : []),
    ["Başvuru ve ekip", templates.filter((t) => /^(application_|activation|member_added|team_assigned)/.test(t.key))] as const,
    ["Eğitim ve yarışma", templates.filter((t) => /^(training_changed|jam_extended|support_opened|jury_reopen|results_announced|certificate_issued)/.test(t.key))] as const,
    ["Duyuru ve hatırlatmalar", templates.filter((t) => /^(announcement|reminder_)/.test(t.key))] as const,
  ];

  return (
    <div className="space-y-8">
      <div>
        <p lang="en" className="pixel-label text-accent">Mail room</p>
        <h1 className="mt-2 font-display text-3xl">E-posta şablonları</h1>
        <p className="mt-1 text-muted">Sistemin gönderdiği e-postaların konu ve metinleri. Değişiklik, bundan sonra gönderilecek e-postalara uygulanır.</p>
      </div>

      <nav aria-label="Kapsam seçimi" className="flex flex-wrap gap-2">
        {scopes.map((s) => (
          <Link key={s.id} href={`/panel/sablonlar?kapsam=${s.id}`} aria-current={s.id === scope ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-2 text-sm font-medium", s.id === scope ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {s.name}
          </Link>
        ))}
      </nav>
      <Alert kind="info" title={scope === GLOBAL_SCOPE ? "Genel şablonlar tüm etkinlikler için geçerlidir." : "Buradaki değişiklik yalnızca bu etkinliğin e-postalarını etkiler."}>
        {scope === GLOBAL_SCOPE
          ? "Bir etkinlik kendi şablonunu özelleştirdiyse o etkinlikte onun metni kullanılır."
          : "Özelleştirmediğin şablonlarda genel ayar, o da yoksa varsayılan metin kullanılır. Hesap e-postaları (doğrulama, şifre sıfırlama) yalnızca sistem yöneticisince değiştirilebilir."}
      </Alert>

      {groups.map(([title, list]) => list.length > 0 && (
        <section key={title} aria-label={title} className="space-y-3">
          <h2 className="font-display text-xl">{title}</h2>
          {list.map((t) => (
            <details key={t.key} id={t.key} className="scroll-mt-24 rounded-2xl border border-line bg-surface">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 p-4">
                <span className="min-w-0">
                  <span className="block font-semibold">{t.label}</span>
                  <span className="block text-sm text-muted">{t.description}</span>
                </span>
                <Badge tone={SOURCE[t.source][1]}>{SOURCE[t.source][0]}</Badge>
              </summary>
              <div className="border-t border-line p-4">
                <TemplateEditor key={`${t.source}-${t.updatedAt?.getTime() ?? 0}`} scope={scope} template={{ key: t.key, subject: t.subject, body: t.body, variables: t.variables, required: t.required, sample: t.sample, source: t.source }} />
              </div>
            </details>
          ))}
        </section>
      ))}

      {/* ───────── Gönderim durumu ───────── */}
      <section aria-labelledby="kuyruk" className="space-y-4 border-t border-line pt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="kuyruk" className="flex items-center gap-2 font-display text-xl"><Inbox className="size-5 text-primary" aria-hidden /> Gönderim durumu</h2>
          {(outbox.failed > 0 || outbox.pending > 0) && (
            <ActionForm action={retryOutboxAction.bind(null, scope)} submitLabel={<><RefreshCw className="size-4" aria-hidden /> Başarısızları yeniden dene</>} size="sm" variant="secondary" inline />
          )}
        </div>
        <dl className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
          {[["Gönderildi", outbox.sent, "text-success"], ["Bekliyor", outbox.pending, "text-warning"], ["Başarısız", outbox.failed, "text-danger"], ["Demo: gönderilmedi", outbox.skipped, "text-muted"]].map(([k, v, c]) => (
            <div key={k as string} className="rounded-lg bg-surface-2 px-2 py-3">
              <dd className={cn("font-pixel text-2xl", c as string)}>{v}</dd>
              <dt className="mt-1 text-xs text-muted">{k}</dt>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted">Başarısız gönderimler arka planda kendiliğinden yeniden denenir (en fazla {outbox.maxAttempts} deneme). E-posta gönderilemese de ilgili işlem (kabul, duyuru vb.) kayıtlı kalır. Sentetik demo hesapların gerçek posta kutusu olmadığı için onlara e-posta gönderilmez. Gizlilik için e-posta metinleri burada gösterilmez.</p>
        {outbox.recent.length === 0 ? (
          <p className="text-sm text-muted">Bu kapsamda henüz e-posta gönderilmedi.</p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[640px] text-left text-sm">
              <caption className="sr-only">Son gönderilen e-postalar</caption>
              <thead className="bg-surface-2 text-xs text-muted">
                <tr><th scope="col" className="px-4 py-2 font-medium">Zaman</th><th scope="col" className="px-4 py-2 font-medium">Alıcı</th><th scope="col" className="px-4 py-2 font-medium">Konu</th><th scope="col" className="px-4 py-2 font-medium">Durum</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {outbox.recent.map((m) => (
                  <tr key={m.id}>
                    <td className="whitespace-nowrap px-4 py-2 text-muted">{fmtDate(m.createdAt, true)}</td>
                    <td className="px-4 py-2">{m.to}</td>
                    <td className="max-w-64 truncate px-4 py-2" title={m.subject}>{m.subject}</td>
                    <td className="px-4 py-2">
                      <Badge tone={STATUS[m.status][1]}>{m.status === "SENT" ? <CheckCircle2 className="size-3" aria-hidden /> : m.status === "FAILED" ? <XCircle className="size-3" aria-hidden /> : null}{STATUS[m.status][0]}</Badge>
                      {(m.status === "FAILED" || m.status === "PENDING") && <span className="ml-2 text-xs text-muted">{m.attempts} deneme</span>}
                      {m.lastError && <span className={cn("mt-1 block max-w-64 truncate text-xs", m.status === "SKIPPED" ? "text-muted" : "text-danger")} title={m.lastError}>{m.lastError}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
