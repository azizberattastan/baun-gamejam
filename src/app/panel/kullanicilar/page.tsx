import Link from "next/link";
import { notFound } from "next/navigation";
import { Search, ShieldAlert, UserCog, UserX } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/authz";
import { fmtDate } from "@/lib/event-phase";
import { adminAnonymizeAction, adminRevokeSessionsAction, adminVerifyEmailAction, setSystemAdminAction, setUserActiveAction } from "@/server/actions/account";
import { listUsers, type UserFilter } from "@/server/services/account";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Badge, EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Kullanıcılar" };
export const dynamic = "force-dynamic";

const FILTERS = [["", "Tümü"], ["active", "Etkin"], ["passive", "Pasif"], ["admin", "Yöneticiler"], ["unverified", "Doğrulanmamış"], ["deleted", "Verisi silinen"]] as const;

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; durum?: string; sayfa?: string }> }) {
  const user = await requireActiveUser("/panel/kullanicilar");
  // Sayfanın varlığı da yönetici olmayanlardan gizlenir.
  if (!user.isSystemAdmin) notFound();
  const sp = await searchParams;
  const status = FILTERS.some(([k]) => k === sp.durum) && sp.durum ? (sp.durum as UserFilter["status"]) : undefined;
  const data = await listUsers(user, { q: sp.q, status, page: Number(sp.sayfa) || 1 });
  const link = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const all = { q: sp.q, durum: sp.durum, ...over };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    const s = p.toString();
    return `/panel/kullanicilar${s ? `?${s}` : ""}`;
  };

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">Player roster</p>
        <h1 className="mt-2 font-display text-3xl">Kullanıcılar</h1>
        <p className="mt-1 text-muted">
          {data.summary.active} etkin, {data.summary.passive} pasif hesap. Pasifleştirilen hesabın açık oturumları anında kapanır.
        </p>
      </div>

      <form method="get" role="search" className="flex flex-wrap gap-3">
        {sp.durum && <input type="hidden" name="durum" value={sp.durum} />}
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">Ad, e-posta ya da öğrenci numarası ara</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Ad, e-posta ya da öğrenci no" maxLength={80} className={cn(inputClass, "pl-9")} />
        </label>
        <button className={buttonClass("secondary")}>Ara</button>
      </form>
      <nav aria-label="Durum süzgeci" className="flex flex-wrap gap-2">
        {FILTERS.map(([k, label]) => (
          <Link key={k} href={link({ durum: k || undefined, sayfa: undefined })} aria-current={(sp.durum ?? "") === k ? "page" : undefined}
            className={cn("rounded-lg border px-3 py-1.5 text-sm font-medium", (sp.durum ?? "") === k ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {label}
          </Link>
        ))}
      </nav>

      {data.rows.length === 0 ? (
        <EmptyState icon={<UserCog className="size-7" />} title="Eşleşen kullanıcı yok">Arama metnini ya da süzgeci değiştir.</EmptyState>
      ) : (
        <ul className="space-y-3">
          {data.rows.map((u) => {
            const self = u.id === user.id;
            const roles = [...new Set(u.memberships.map((m) => m.role))];
            return (
              <li key={u.id} className={cn("rounded-2xl border bg-surface p-5", u.isActive ? "border-line" : "border-warning/40")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {u.firstName} {u.lastName}
                      {self && <Badge tone="accent">Sen</Badge>}
                      {u.isSystemAdmin && <Badge tone="danger">{ROLE_LABELS.ADMIN}</Badge>}
                      {u.anonymizedAt ? <Badge>Verisi silindi</Badge> : !u.isActive && <Badge tone="warning">Pasif</Badge>}
                      {!u.emailVerifiedAt && !u.anonymizedAt && <Badge>Doğrulanmamış</Badge>}
                      {u.mustChangePassword && <Badge>Geçici şifre</Badge>}
                      {u.isDemo && <span title="Sentetik örnek hesap: gerçek e-posta gönderilmez"><Badge>Demo</Badge></span>}
                    </p>
                    <p className="mt-1 break-all text-sm text-muted">
                      {u.email}{u.studentNo ? ` · ${u.studentNo}` : ""} · Kayıt {fmtDate(u.createdAt)}
                    </p>
                    <p className="mt-2 flex flex-wrap gap-1.5">
                      {roles.map((r) => <Badge key={r} tone="primary">{ROLE_LABELS[r]}</Badge>)}
                      <span className="text-xs text-muted">{u.memberships.length ? `${new Set(u.memberships.map((m) => m.event.name)).size} etkinlik` : "Etkinlik rolü yok"} · {u._count.applications} başvuru · {u._count.sessions} açık oturum</span>
                    </p>
                    {!u.isActive && u.deactivationReason && (
                      <p className="mt-2 text-sm text-warning">Gerekçe: {u.deactivationReason}{u.deactivatedAt ? ` (${fmtDate(u.deactivatedAt)})` : ""}</p>
                    )}
                  </div>
                </div>

                {!u.anonymizedAt && (
                  <div className="mt-4 flex flex-wrap items-start gap-x-6 gap-y-3 border-t border-line pt-4">
                    {u.isActive ? (
                      !self && (
                        <ActionForm action={setUserActiveAction.bind(null, u.id, false)} submitLabel="Pasifleştir" variant="secondary" size="sm" className="flex flex-wrap items-center gap-2"
                          confirm={`${u.firstName} ${u.lastName} hesabı pasifleştirilsin mi? Açık oturumları kapanır.`}>
                          <label className="sr-only" htmlFor={`r-${u.id}`}>Pasifleştirme gerekçesi</label>
                          <input id={`r-${u.id}`} name="reason" placeholder="Gerekçe" required minLength={5} maxLength={300} className={cn(inputClass, "h-9 w-56 py-1 text-sm")} />
                        </ActionForm>
                      )
                    ) : (
                      <ActionForm action={setUserActiveAction.bind(null, u.id, true)} submitLabel="Etkinleştir" size="sm" inline />
                    )}
                    {!u.emailVerifiedAt && (
                      <ActionForm action={adminVerifyEmailAction.bind(null, u.id)} submitLabel="E-postayı doğrulanmış say" variant="ghost" size="sm" inline
                        confirm={`${u.email} adresi doğrulanmış sayılsın mı? Doğrulama e-postası kişiye ulaşmadığında kullanılır.`} />
                    )}
                    {u._count.sessions > 0 && !self && (
                      <ActionForm action={adminRevokeSessionsAction.bind(null, u.id)} submitLabel="Oturumlarını kapat" variant="ghost" size="sm" inline />
                    )}
                    {!self && u.isActive && (
                      <ActionForm action={setSystemAdminAction.bind(null, u.id, !u.isSystemAdmin)} variant="ghost" size="sm" inline
                        submitLabel={<><ShieldAlert className="size-4" aria-hidden /> {u.isSystemAdmin ? "Yöneticiliği kaldır" : "Yönetici yap"}</>}
                        confirm={u.isSystemAdmin ? "Bu hesabın yöneticilik yetkisi kaldırılsın mı?" : "Bu hesap sistemin tamamını yönetebilecek. Emin misin?"} />
                    )}
                    {!self && !u.isSystemAdmin && (
                      <ActionForm action={adminAnonymizeAction.bind(null, u.id)} variant="ghost" size="sm" inline buttonClassName="text-danger"
                        submitLabel={<><UserX className="size-4" aria-hidden /> Verilerini sil</>}
                        confirm={`${u.firstName} ${u.lastName} kişisinin kişisel verileri KALICI olarak silinecek (ad, e-posta, transkript, paylaşımlar). Bu işlem geri alınamaz. Devam edilsin mi?`} />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {data.pages > 1 && (
        <nav aria-label="Sayfalar" className="flex items-center justify-between gap-4 text-sm">
          <span className="text-muted">Toplam {data.total} kullanıcı · Sayfa {data.page}/{data.pages}</span>
          <span className="flex gap-2">
            {data.page > 1 && <Link href={link({ sayfa: String(data.page - 1) })} className={buttonClass("secondary", "sm")}>Önceki</Link>}
            {data.page < data.pages && <Link href={link({ sayfa: String(data.page + 1) })} className={buttonClass("secondary", "sm")}>Sonraki</Link>}
          </span>
        </nav>
      )}
    </div>
  );
}
