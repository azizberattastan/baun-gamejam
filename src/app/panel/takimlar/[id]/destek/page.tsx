import { notFound } from "next/navigation";
import { LifeBuoy } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { openSupportAction } from "@/server/actions/jam";
import { teamScope } from "@/server/services/jam";
import { SupportThread } from "@/components/jam/support-thread";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { EmptyState } from "@/components/ui/primitives";

export const metadata = { title: "Destek talepleri" };
export const dynamic = "force-dynamic";

export default async function TeamSupportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/takimlar/${id}/destek`);
  const scope = await teamScope(user, id);
  if (!scope) notFound();
  const [requests, members] = await Promise.all([
    db.supportRequest.findMany({
      where: { teamId: id },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      include: {
        author: { select: { firstName: true, lastName: true } },
        replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { firstName: true, lastName: true } } } },
      },
    }),
    db.teamMember.findMany({ where: { teamId: id }, select: { userId: true } }),
  ]);
  const memberIds = new Set(members.map((m) => m.userId));
  const staff = scope.organizer || scope.mentor;

  return (
    <div className="space-y-6">
      {scope.member && (
        <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="yeni-talep">
          <h2 id="yeni-talep" className="flex items-center gap-2 font-display text-xl"><LifeBuoy className="size-5 text-primary" aria-hidden /> Eğitmenlerden destek iste</h2>
          <p className="mt-1 text-sm text-muted">Takıldığın yeri anlat; etkinliğin eğitmenleri ve yardımcı eğitmenleri e-postayla haberdar edilir.</p>
          <ActionForm action={openSupportAction.bind(null, id)} submitLabel="Talebi gönder" size="sm" className="mt-4" resetOnSuccess>
            <input name="subject" required maxLength={120} placeholder="Konu (ör. Çarpışma algılanmıyor)" aria-label="Konu" className={inputClass} />
            <textarea name="body" rows={3} required maxLength={3000} placeholder="Ne denedin, ne oldu? Hata mesajı varsa ekle." aria-label="Açıklama" className={inputClass} />
          </ActionForm>
        </section>
      )}

      {requests.length ? (
        <div className="space-y-4">
          {requests.map((r) => (
            <SupportThread key={r.id} item={r} staff={staff} canReply={scope.member || staff} authorIds={memberIds} />
          ))}
        </div>
      ) : (
        <EmptyState icon={<LifeBuoy className="size-7" />} title="Destek talebi yok">{scope.member ? "Bir sorunla karşılaşırsan yukarıdan talep açabilirsin." : "Bu takım henüz destek istemedi."}</EmptyState>
      )}
    </div>
  );
}
