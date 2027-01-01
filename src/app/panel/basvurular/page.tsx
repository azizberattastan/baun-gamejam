import Link from "next/link";
import { ClipboardList, FileText, Link2, Search, ShieldCheck } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { STATUS_META } from "@/lib/status";
import { Badge, EmptyState, buttonClass, cn } from "@/components/ui/primitives";
import { inputClass } from "@/components/ui/styles";

export const metadata = { title: "Başvurular" };
export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;
const SORTS = {
  yeni: { createdAt: "desc" },
  eski: { createdAt: "asc" },
  gpa: { gpa: "desc" },
  sinif: { classYear: "asc" },
} satisfies Record<string, Prisma.ApplicationOrderByWithRelationInput>;

/**
 * Organizatör başvuru listesi. Filtre, sıralama ve sayfalama sunucu tarafında yapılır.
 * Yetki: yalnızca organizatörü olunan etkinliklerin başvuruları sorgulanır (IDOR engeli).
 */
export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ etkinlik?: string; kategori?: string; durum?: string; sinif?: string; q?: string; sirala?: string; sayfa?: string }>;
}) {
  const user = await requireActiveUser("/panel/basvurular");
  const sp = await searchParams;
  const allowed = organizedEventIds(user);
  if (allowed !== "ALL" && allowed.length === 0) {
    return <EmptyState icon={<ClipboardList className="size-7" />} title="Bu sayfaya erişimin yok">Başvuruları yalnızca etkinlik organizatörleri görebilir.</EmptyState>;
  }

  const events = await db.event.findMany({
    where: allowed === "ALL" ? {} : { id: { in: allowed } },
    select: { id: true, name: true },
    orderBy: { applicationStart: "desc" },
  });
  const eventId = events.some((e) => e.id === sp.etkinlik) ? sp.etkinlik! : undefined;
  const page = Math.max(1, Number(sp.sayfa) || 1);
  const sortKey = (sp.sirala && sp.sirala in SORTS ? sp.sirala : "yeni") as keyof typeof SORTS;
  const q = sp.q?.trim().slice(0, 60);

  const where: Prisma.ApplicationWhereInput = {
    eventId: eventId ?? { in: events.map((e) => e.id) },
    ...(sp.kategori === "PROGRAMMER" || sp.kategori === "DESIGNER" ? { category: sp.kategori } : {}),
    ...(sp.durum && sp.durum in STATUS_META ? { status: sp.durum as keyof typeof STATUS_META } : {}),
    ...(Number(sp.sinif) >= 1 && Number(sp.sinif) <= 6 ? { classYear: Number(sp.sinif) } : {}),
    ...(q ? { OR: [{ fullName: { contains: q, mode: "insensitive" } }, { studentNo: { contains: q } }] } : {}),
  };

  const [total, rows] = await Promise.all([
    db.application.count({ where }),
    db.application.findMany({
      where,
      orderBy: SORTS[sortKey],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, fullName: true, studentNo: true, classYear: true, gpa: true, category: true, status: true, createdAt: true,
        github: true, transcriptFileId: true, studentVerified: true,
        faculty: { select: { name: true } }, department: { select: { name: true } }, event: { select: { name: true } },
      },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams(Object.entries({ ...sp, ...p }).filter(([, v]) => v) as [string, string][]);
    return `/panel/basvurular?${u}`;
  };

  return (
    <div className="space-y-6">
      <div>
        <p lang="en" className="pixel-label text-accent">Recruitment</p>
        <h1 className="mt-2 font-display text-3xl font-bold">Başvurular</h1>
        <p className="mt-1 text-muted">{total} başvuru bulundu.</p>
      </div>

      <form className="grid gap-3 rounded-2xl border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-6" role="search">
        <label className="relative lg:col-span-2">
          <span className="sr-only">Ad veya öğrenci no ara</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input name="q" defaultValue={q} placeholder="Ad veya öğrenci no…" className={cn(inputClass, "pl-9")} />
        </label>
        <Select name="etkinlik" label="Etkinlik" value={eventId} options={events.map((e) => [e.id, e.name])} />
        <Select name="kategori" label="Kategori" value={sp.kategori} options={[["PROGRAMMER", "Programcı"], ["DESIGNER", "Tasarımcı"]]} />
        <Select name="durum" label="Durum" value={sp.durum} options={Object.entries(STATUS_META).map(([k, v]) => [k, v.label])} />
        <Select
          name="sirala"
          label="Sırala"
          value={sortKey}
          noEmpty
          options={[["yeni", "En yeni"], ["eski", "En eski"], ["gpa", "Not ortalaması"], ["sinif", "Sınıf"]]}
        />
        <div className="flex gap-2 sm:col-span-2 lg:col-span-6">
          <button className={buttonClass("primary", "sm")}>Filtrele</button>
          <Link href="/panel/basvurular" className={buttonClass("ghost", "sm")}>Temizle</Link>
        </div>
      </form>

      {rows.length ? (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full min-w-[820px] text-left text-sm">
            <caption className="sr-only">Başvuru listesi</caption>
            <thead className="border-b border-line bg-surface-2/60 text-xs uppercase tracking-wider text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Aday</th>
                <th scope="col" className="px-4 py-3 font-semibold">Bölüm / sınıf</th>
                <th scope="col" className="px-4 py-3 font-semibold">GNO</th>
                <th scope="col" className="px-4 py-3 font-semibold">Kategori</th>
                <th scope="col" className="px-4 py-3 font-semibold">Durum</th>
                <th scope="col" className="px-4 py-3 font-semibold">Belgeler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-surface-2/40">
                  <td className="px-4 py-3">
                    <Link href={`/panel/basvurular/${r.id}`} className="font-semibold hover:text-primary hover:underline">{r.fullName}</Link>
                    {r.studentVerified && <ShieldCheck className="ml-1.5 inline size-4 text-success" aria-label="Öğrencilik doğrulandı" />}
                    <p className="font-mono text-xs text-muted">{r.studentNo} · {fmtDate(r.createdAt)}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p>{r.department.name}</p>
                    <p className="text-xs text-muted">{r.classYear}. sınıf {[2, 3].includes(r.classYear) && <Badge tone="accent" className="ml-1">Öncelikli</Badge>}</p>
                  </td>
                  <td className="px-4 py-3 font-mono">{r.gpa.toFixed(2)}</td>
                  <td className="px-4 py-3">{r.category === "PROGRAMMER" ? "Programcı" : "Tasarımcı"}</td>
                  <td className="px-4 py-3"><Badge tone={STATUS_META[r.status].tone}>{STATUS_META[r.status].label}</Badge></td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <a href={`/api/files/${r.transcriptFileId}`} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")} title="Transkripti aç">
                        <FileText className="size-4" aria-hidden /> <span className="sr-only">Transkript</span>
                      </a>
                      {r.github && (
                        <a href={r.github} target="_blank" rel="noopener noreferrer nofollow" className={buttonClass("ghost", "sm")} title="GitHub profili">
                          <Link2 className="size-4" aria-hidden /> <span className="sr-only">GitHub</span>
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon={<ClipboardList className="size-7" />} title="Başvuru bulunamadı">Filtreleri değiştirmeyi dene.</EmptyState>
      )}

      {pages > 1 && (
        <nav aria-label="Sayfalama" className="flex items-center justify-between">
          <Link aria-disabled={page <= 1} className={buttonClass("secondary", "sm", page <= 1 ? "pointer-events-none opacity-50" : undefined)} href={link({ sayfa: String(page - 1) })}>Önceki</Link>
          <span className="text-sm text-muted">Sayfa {page} / {pages}</span>
          <Link aria-disabled={page >= pages} className={buttonClass("secondary", "sm", page >= pages ? "pointer-events-none opacity-50" : undefined)} href={link({ sayfa: String(page + 1) })}>Sonraki</Link>
        </nav>
      )}
    </div>
  );
}

function Select({ name, label, value, options, noEmpty }: { name: string; label: string; value?: string; options: string[][]; noEmpty?: boolean }) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select name={name} defaultValue={value ?? ""} className={inputClass} aria-label={label}>
        {!noEmpty && <option value="">{label}: tümü</option>}
        {options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
    </label>
  );
}
