import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Plus, Trash2 } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { taskProgress } from "@/lib/jam-rules";
import { assignTaskAction, createTaskAction, deleteTaskAction, moveTaskAction } from "@/server/actions/jam";
import { teamScope } from "@/server/services/jam";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { XpBar, cn } from "@/components/ui/primitives";

export const metadata = { title: "Takım görevleri" };
export const dynamic = "force-dynamic";

const COLUMNS = [
  { key: "TODO", label: "Yapılacak", tone: "border-line-strong" },
  { key: "DOING", label: "Yapılıyor", tone: "border-accent/60" },
  { key: "DONE", label: "Bitti", tone: "border-success/60" },
] as const;
const ORDER = ["TODO", "DOING", "DONE"] as const;

export default async function TasksPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/takimlar/${id}/gorevler`);
  const scope = await teamScope(user, id);
  if (!scope) notFound();
  const [tasks, members] = await Promise.all([
    db.teamTask.findMany({ where: { teamId: id }, orderBy: { createdAt: "asc" }, include: { assignee: { select: { id: true, firstName: true } } } }),
    db.teamMember.findMany({ where: { teamId: id }, select: { userId: true, user: { select: { firstName: true, lastName: true } } } }),
  ]);
  const counts = { todo: tasks.filter((t) => t.status === "TODO").length, doing: tasks.filter((t) => t.status === "DOING").length, done: tasks.filter((t) => t.status === "DONE").length };

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-line bg-surface p-5">
        <XpBar value={counts.done} max={tasks.length} label={`Tamamlanan görev · %${taskProgress(counts)}`} />
      </div>

      {scope.member ? (
        <details className="group rounded-2xl border border-line bg-surface" open={tasks.length === 0}>
          <summary className="flex cursor-pointer items-center gap-2 p-5 font-display text-lg">
            <Plus className="size-5 text-primary transition-transform group-open:rotate-45" aria-hidden /> Yeni görev
          </summary>
          <div className="border-t border-line p-5">
            <ActionForm action={createTaskAction.bind(null, id)} submitLabel="Görev ekle" size="sm" resetOnSuccess className="grid items-end gap-3 sm:grid-cols-[2fr_2fr_1fr_auto]">
              <label className="block text-sm font-medium">Başlık<input name="title" required maxLength={120} className={`${inputClass} mt-1.5`} placeholder="Karakter hareketi" /></label>
              <label className="block text-sm font-medium">Açıklama<input name="description" maxLength={1000} className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Sorumlu
                <select name="assigneeId" className={`${inputClass} mt-1.5`} defaultValue="">
                  <option value="">Atanmadı</option>
                  {members.map((m) => <option key={m.userId} value={m.userId}>{m.user.firstName}</option>)}
                </select>
              </label>
            </ActionForm>
          </div>
        </details>
      ) : (
        <p className="text-sm text-muted">Görev panosunu salt okunur görüntülüyorsun; görevleri yalnızca takım üyeleri değiştirebilir.</p>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {COLUMNS.map((col) => {
          const list = tasks.filter((t) => t.status === col.key);
          const idx = ORDER.indexOf(col.key);
          return (
            <section key={col.key} aria-labelledby={`col-${col.key}`} className={cn("rounded-2xl border-t-4 bg-surface p-4", col.tone)}>
              <h2 id={`col-${col.key}`} className="mb-3 flex items-center justify-between font-display">
                {col.label} <span className="font-pixel text-lg text-muted">{list.length}</span>
              </h2>
              <ul className="space-y-3">
                {list.map((t) => (
                  <li key={t.id} className="rounded-xl border border-line bg-bg-elev p-3">
                    <p className={cn("font-medium", t.status === "DONE" && "text-muted line-through")}>{t.title}</p>
                    {t.description && <p className="mt-1 text-sm text-muted">{t.description}</p>}
                    {scope.member ? (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <ActionForm action={assignTaskAction.bind(null, t.id)} submitLabel="Ata" variant="ghost" size="sm" inline className="gap-1">
                          <select name="assigneeId" defaultValue={t.assigneeId ?? ""} aria-label={`${t.title}: sorumlu`} className="rounded-md border border-line bg-surface px-2 py-1.5 text-xs">
                            <option value="">Atanmadı</option>
                            {members.map((m) => <option key={m.userId} value={m.userId}>{m.user.firstName}</option>)}
                          </select>
                        </ActionForm>
                        <span className="ml-auto flex items-center">
                          {idx > 0 && (
                            <ActionForm action={moveTaskAction.bind(null, t.id, ORDER[idx - 1])} submitLabel={<><ArrowLeft className="size-4" aria-hidden /><span className="sr-only">{COLUMNS[idx - 1].label} sütununa taşı</span></>} variant="ghost" size="sm" inline />
                          )}
                          {idx < 2 && (
                            <ActionForm action={moveTaskAction.bind(null, t.id, ORDER[idx + 1])} submitLabel={<><ArrowRight className="size-4" aria-hidden /><span className="sr-only">{COLUMNS[idx + 1].label} sütununa taşı</span></>} variant="ghost" size="sm" inline />
                          )}
                          <ActionForm action={deleteTaskAction.bind(null, t.id)} submitLabel={<><Trash2 className="size-4" aria-hidden /><span className="sr-only">Görevi sil</span></>} variant="ghost" size="sm" inline confirm="Görev silinecek. Emin misin?" />
                        </span>
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-muted">{t.assignee ? `Sorumlu: ${t.assignee.firstName}` : "Atanmadı"}</p>
                    )}
                  </li>
                ))}
                {list.length === 0 && <li className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-muted">Görev yok</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
