import { notFound } from "next/navigation";
import { ExternalLink, GitBranch, NotebookPen } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import { addDevlogAction, setRepoAction } from "@/server/actions/jam";
import { teamScope } from "@/server/services/jam";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { EmptyState } from "@/components/ui/primitives";

export const metadata = { title: "Devlog" };
export const dynamic = "force-dynamic";

export default async function DevlogPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/takimlar/${id}/devlog`);
  const scope = await teamScope(user, id);
  if (!scope) notFound();
  const logs = await db.devlog.findMany({ where: { teamId: id }, orderBy: { createdAt: "desc" }, include: { author: { select: { firstName: true, lastName: true } } } });

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="repo">
        <h2 id="repo" className="flex items-center gap-2 font-display text-xl"><GitBranch className="size-5 text-primary" aria-hidden /> Kaynak kodu deposu</h2>
        {scope.team.repoUrl && (
          <a href={scope.team.repoUrl} target="_blank" rel="noopener noreferrer nofollow" className="mt-2 inline-flex items-center gap-1.5 font-mono text-sm text-primary hover:underline">
            {scope.team.repoUrl.replace("https://", "")} <ExternalLink className="size-3.5" aria-hidden />
          </a>
        )}
        {scope.member ? (
          <ActionForm action={setRepoAction.bind(null, id)} submitLabel="Kaydet" size="sm" variant="secondary" className="mt-4 flex flex-wrap items-end gap-3">
            <label className="block min-w-64 flex-1 text-sm font-medium">
              GitHub depo adresi
              <input name="repoUrl" type="url" defaultValue={scope.team.repoUrl ?? ""} placeholder="https://github.com/kullanici/depo" className={`${inputClass} mt-1.5`} />
            </label>
          </ActionForm>
        ) : (
          !scope.team.repoUrl && <p className="mt-2 text-sm text-muted">Takım henüz depo bağlantısı eklemedi.</p>
        )}
      </section>

      {scope.member && (
        <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="yeni">
          <h2 id="yeni" className="flex items-center gap-2 font-display text-xl"><NotebookPen className="size-5 text-accent" aria-hidden /> Yeni devlog</h2>
          <p className="mt-1 text-sm text-muted">Bugün ne yaptınız, neyle karşılaştınız? Devlog&apos;u takımın, organizatörler ve eğitmenler okur.</p>
          <ActionForm action={addDevlogAction.bind(null, id)} submitLabel="Yayınla" size="sm" className="mt-4" resetOnSuccess>
            <input name="title" required maxLength={120} placeholder="Başlık (ör. 1. gün: prototip hazır)" aria-label="Başlık" className={inputClass} />
            <textarea name="body" rows={4} required maxLength={5000} placeholder="Neler yaptınız?" aria-label="Devlog metni" className={inputClass} />
          </ActionForm>
        </section>
      )}

      {logs.length ? (
        <ol className="relative space-y-4 border-l-2 border-line pl-6">
          {logs.map((l) => (
            <li key={l.id} className="relative rounded-2xl border border-line bg-surface p-5">
              <span className="absolute -left-[1.95rem] top-6 size-3 rounded-full border-2 border-primary bg-bg" aria-hidden />
              <h3 className="font-display text-lg">{l.title}</h3>
              <p className="mt-1 text-xs text-muted">{l.author.firstName} {l.author.lastName} · {fmtDate(l.createdAt, true)}</p>
              <p className="mt-3 whitespace-pre-wrap break-words leading-relaxed">{l.body}</p>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState icon={<NotebookPen className="size-7" />} title="Henüz devlog yok">Geliştirme sürecini kısa notlarla kaydetmek, hem takıma hem jüriye yol gösterir.</EmptyState>
      )}
    </div>
  );
}
