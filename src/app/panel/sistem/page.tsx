import Link from "next/link";
import { notFound } from "next/navigation";
import { Building2, DatabaseZap, ScrollText, Search, Trash2 } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { RETENTION_KEYS, RETENTION_META } from "@/lib/account-rules";
import { fmtDate } from "@/lib/event-phase";
import {
  addDepartmentAction, addFacultyAction, deleteDepartmentAction, deleteFacultyAction, runRetentionAction, saveRetentionAction,
  updateDepartmentAction, updateFacultyAction,
} from "@/server/actions/account";
import { getRetention, lastRetentionRun, listAudit, listFacultiesAdmin } from "@/server/services/system";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, buttonClass, cn } from "@/components/ui/primitives";

export const metadata = { title: "Sistem ayarları" };
export const dynamic = "force-dynamic";

type SP = { sekme?: string; q?: string; grup?: string; sayfa?: string };

export default async function SystemPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireActiveUser("/panel/sistem");
  const organized = organizedEventIds(user);
  if (organized !== "ALL" && organized.length === 0) notFound();
  const sp = await searchParams;
  const tabs = [
    { key: "listeler", label: "Fakülte & bölümler", icon: Building2 },
    ...(user.isSystemAdmin ? [{ key: "saklama", label: "Veri saklama", icon: DatabaseZap }, { key: "denetim", label: "Denetim kaydı", icon: ScrollText }] : []),
  ];
  const tab = tabs.find((t) => t.key === sp.sekme)?.key ?? "listeler";

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">System config</p>
        <h1 className="mt-2 font-display text-3xl">Sistem ayarları</h1>
        <p className="mt-1 text-muted">Tüm etkinliklerde ortak kullanılan listeler{user.isSystemAdmin ? ", veri saklama süreleri ve kritik işlem kayıtları" : ""}.</p>
      </div>
      <nav aria-label="Sekmeler" className="flex flex-wrap gap-2 border-b border-line pb-3">
        {tabs.map((t) => (
          <Link key={t.key} href={`/panel/sistem?sekme=${t.key}`} aria-current={t.key === tab ? "page" : undefined}
            className={cn("inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium", t.key === tab ? "bg-primary/12 text-primary" : "text-muted hover:bg-surface-2 hover:text-fg")}>
            <t.icon className="size-4" aria-hidden /> {t.label}
          </Link>
        ))}
      </nav>
      {tab === "listeler" && <Lists isAdmin={user.isSystemAdmin} user={user} />}
      {tab === "saklama" && <Retention />}
      {tab === "denetim" && <Audit user={user} sp={sp} />}
    </div>
  );
}

async function Lists({ user, isAdmin }: { user: Parameters<typeof listFacultiesAdmin>[0]; isAdmin: boolean }) {
  const faculties = await listFacultiesAdmin(user);
  return (
    <div className="space-y-5">
      <Alert kind="info" title="Bu listeler başvuru formunda kullanılır">
        {isAdmin
          ? "Başvurusu olan fakülte ya da bölüm silinemez; pasifleştirirsen yeni başvuruda listelenmez, geçmiş başvurular aynen kalır."
          : "Eksik bir fakülte ya da bölüm ekleyebilirsin. Yeniden adlandırma ve pasifleştirme sistem yöneticisine aittir."}
      </Alert>
      <section className="rounded-2xl border border-line bg-surface p-5">
        <h2 className="mb-3 font-display text-base font-semibold">Yeni fakülte / yüksekokul</h2>
        <ActionForm action={addFacultyAction} submitLabel="Ekle" className="flex flex-wrap items-center gap-3" resetOnSuccess>
          <label className="sr-only" htmlFor="yeni-fakulte">Fakülte adı</label>
          <input id="yeni-fakulte" name="name" required minLength={3} maxLength={120} placeholder="Örn. Mimarlık Fakültesi" className={cn(inputClass, "min-w-56 flex-1")} />
        </ActionForm>
      </section>
      {faculties.map((f) => (
        <section key={f.id} aria-label={f.name} className={cn("rounded-2xl border bg-surface p-5", f.isActive ? "border-line" : "border-warning/40")}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex flex-wrap items-center gap-2 font-display text-lg font-semibold">
              {f.name} {!f.isActive && <Badge tone="warning">Pasif</Badge>}
            </h2>
            <span className="text-xs text-muted">{f.departments.length} bölüm · {f._count.applications} başvuru</span>
          </div>
          {isAdmin && (
            <div className="mt-3 flex flex-wrap items-start gap-3">
              <ActionForm action={updateFacultyAction.bind(null, f.id)} submitLabel="Kaydet" variant="secondary" size="sm" className="flex flex-1 flex-wrap items-center gap-3">
                <label className="sr-only" htmlFor={`f-${f.id}`}>Fakülte adı</label>
                <input id={`f-${f.id}`} name="name" defaultValue={f.name} required maxLength={120} className={cn(inputClass, "h-9 min-w-48 flex-1 py-1 text-sm")} />
                <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={f.isActive} className="size-4 accent-[var(--primary)]" /> Listede göster</label>
              </ActionForm>
              {f._count.applications === 0 && f.departments.length === 0 && (
                <ActionForm action={deleteFacultyAction.bind(null, f.id)} submitLabel={<><Trash2 className="size-4" aria-hidden /> Sil</>} variant="ghost" size="sm" inline confirm={`"${f.name}" silinsin mi?`} />
              )}
            </div>
          )}
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {f.departments.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 py-2.5">
                {isAdmin ? (
                  <>
                    <ActionForm action={updateDepartmentAction.bind(null, d.id)} submitLabel="Kaydet" variant="ghost" size="sm" className="flex flex-1 flex-wrap items-center gap-3">
                      <label className="sr-only" htmlFor={`d-${d.id}`}>Bölüm adı</label>
                      <input id={`d-${d.id}`} name="name" defaultValue={d.name} required maxLength={120} className={cn(inputClass, "h-9 min-w-48 flex-1 py-1 text-sm")} />
                      <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="isActive" defaultChecked={d.isActive} className="size-4 accent-[var(--primary)]" /> Göster</label>
                    </ActionForm>
                    <span className="w-20 text-right text-xs text-muted">{d._count.applications} başvuru</span>
                    {d._count.applications === 0 && (
                      <ActionForm action={deleteDepartmentAction.bind(null, d.id)} submitLabel={<Trash2 className="size-4" aria-label="Sil" />} variant="ghost" size="sm" inline confirm={`"${d.name}" silinsin mi?`} />
                    )}
                  </>
                ) : (
                  <>
                    <span className="flex-1 text-sm">{d.name} {!d.isActive && <Badge tone="warning">Pasif</Badge>}</span>
                    <span className="text-xs text-muted">{d._count.applications} başvuru</span>
                  </>
                )}
              </li>
            ))}
          </ul>
          <ActionForm action={addDepartmentAction.bind(null, f.id)} submitLabel="Bölüm ekle" variant="secondary" size="sm" className="mt-3 flex flex-wrap items-center gap-3" resetOnSuccess>
            <label className="sr-only" htmlFor={`nd-${f.id}`}>Yeni bölüm adı</label>
            <input id={`nd-${f.id}`} name="name" required minLength={3} maxLength={120} placeholder="Yeni bölüm adı" className={cn(inputClass, "h-9 min-w-48 flex-1 py-1 text-sm")} />
          </ActionForm>
        </section>
      ))}
    </div>
  );
}

async function Retention() {
  const [policy, last] = await Promise.all([getRetention(), lastRetentionRun()]);
  return (
    <div className="space-y-5">
      <Alert kind="info" title="Kişisel veri, işi bittikten sonra tutulmaz">
        Aşağıdaki süreler dolunca veri otomatik silinir (günde bir kez). Transkriptlerde süre, etkinlik arşivlendiği andan başlar;
        dosya içeriği silinir, yalnızca &quot;silindi&quot; kaydı kalır.
      </Alert>
      <section className="rounded-2xl border border-line bg-surface p-6">
        <ActionForm action={saveRetentionAction} submitLabel="Süreleri kaydet" pendingText="Kaydediliyor…">
          <div className="grid gap-5 sm:grid-cols-2">
            {RETENTION_KEYS.map((k) => {
              const m = RETENTION_META[k];
              return (
                <label key={k} className="block space-y-1.5">
                  <span className="text-sm font-medium">{m.label}</span>
                  <span className="flex items-center gap-2">
                    <input type="number" name={k} defaultValue={policy[k]} min={m.min} max={m.max} required className={cn(inputClass, "w-32")} />
                    <span className="text-sm text-muted">gün</span>
                  </span>
                  <span className="block text-xs text-muted">{m.hint} ({m.min}–{m.max}).</span>
                </label>
              );
            })}
          </div>
        </ActionForm>
      </section>
      <section className="rounded-2xl border border-line bg-surface p-6">
        <h2 className="font-display text-base font-semibold">Temizlik işi</h2>
        <p className="mt-1 text-sm text-muted">
          {last
            ? `Son çalışma: ${fmtDate(last.at, true)} — ${Number(last.counts.transcripts) || 0} transkript, ${Number(last.counts.emails) || 0} e-posta, ${Number(last.counts.loginAttempts) || 0} giriş denemesi, ${Number(last.counts.sessions) || 0} oturum, ${Number(last.counts.auditLogs) || 0} denetim kaydı silindi.`
            : "Henüz çalışmadı."}
        </p>
        <div className="mt-4">
          <ActionForm action={runRetentionAction} submitLabel="Şimdi çalıştır" variant="secondary" pendingText="Çalışıyor…" confirm="Saklama süresi dolmuş veriler kalıcı olarak silinecek. Devam edilsin mi?" />
        </div>
      </section>
    </div>
  );
}

async function Audit({ user, sp }: { user: Parameters<typeof listAudit>[0]; sp: SP }) {
  const data = await listAudit(user, { q: sp.q, group: sp.grup, page: Number(sp.sayfa) || 1 });
  const link = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ sekme: "denetim" });
    for (const [k, v] of Object.entries({ q: sp.q, grup: sp.grup, ...over })) if (v) p.set(k, v);
    return `/panel/sistem?${p}`;
  };
  return (
    <div className="space-y-5">
      <form method="get" role="search" className="flex flex-wrap gap-3">
        <input type="hidden" name="sekme" value="denetim" />
        {sp.grup && <input type="hidden" name="grup" value={sp.grup} />}
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">İşlem adı ya da kullanıcı e-postası ara</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input name="q" defaultValue={sp.q ?? ""} placeholder="İşlem adı, e-posta ya da kayıt kimliği" maxLength={80} className={cn(inputClass, "pl-9")} />
        </label>
        <button className={buttonClass("secondary")}>Ara</button>
      </form>
      <nav aria-label="İşlem grubu" className="flex flex-wrap gap-1.5">
        <Link href={link({ grup: undefined, sayfa: undefined })} className={cn("rounded-md border px-2.5 py-1 text-xs font-medium", !sp.grup ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>tümü</Link>
        {data.groups.map((g) => (
          <Link key={g.group} href={link({ grup: g.group, sayfa: undefined })} className={cn("rounded-md border px-2.5 py-1 font-mono text-xs", sp.grup === g.group ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
            {g.group} <span className="opacity-60">{g.count}</span>
          </Link>
        ))}
      </nav>
      {data.rows.length === 0 ? (
        <EmptyState icon={<ScrollText className="size-7" />} title="Kayıt yok">Bu süzgeçle eşleşen işlem bulunamadı.</EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
              <tr><th scope="col" className="px-4 py-3">Zaman</th><th scope="col" className="px-4 py-3">İşlem</th><th scope="col" className="px-4 py-3">Yapan</th><th scope="col" className="px-4 py-3">Kayıt</th><th scope="col" className="px-4 py-3">IP</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data.rows.map((r) => (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap px-4 py-2.5 text-muted">{fmtDate(r.createdAt, true)}</td>
                  <td className="px-4 py-2.5">
                    <span className="font-mono text-xs font-semibold text-primary">{r.action}</span>
                    {r.meta != null && <span className="mt-0.5 block max-w-xs truncate font-mono text-[11px] text-muted" title={JSON.stringify(r.meta)}>{JSON.stringify(r.meta)}</span>}
                  </td>
                  <td className="px-4 py-2.5">{r.actor ? <><span className="block">{r.actor.firstName} {r.actor.lastName}</span><span className="block text-xs text-muted">{r.actor.email}</span></> : <span className="text-muted">sistem</span>}</td>
                  <td className="px-4 py-2.5 text-xs text-muted">{r.entity}{r.entityId ? <span className="block max-w-32 truncate font-mono">{r.entityId}</span> : null}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs text-muted">{r.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav aria-label="Sayfalar" className="flex items-center justify-between gap-4 text-sm">
        <span className="text-muted">Toplam {data.total} kayıt · Sayfa {data.page}/{data.pages}</span>
        <span className="flex gap-2">
          {data.page > 1 && <Link href={link({ sayfa: String(data.page - 1) })} className={buttonClass("secondary", "sm")}>Önceki</Link>}
          {data.page < data.pages && <Link href={link({ sayfa: String(data.page + 1) })} className={buttonClass("secondary", "sm")}>Sonraki</Link>}
        </span>
      </nav>
    </div>
  );
}
