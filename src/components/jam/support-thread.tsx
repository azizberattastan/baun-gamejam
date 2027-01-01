import Link from "next/link";
import { fmtDate } from "@/lib/event-phase";
import { replySupportAction, setSupportStatusAction } from "@/server/actions/jam";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Badge } from "@/components/ui/primitives";

const STATUS = { OPEN: ["Açık", "danger"], IN_PROGRESS: ["İlgileniliyor", "warning"], RESOLVED: ["Çözüldü", "success"] } as const;

type Person = { firstName: string; lastName: string };
export type SupportItem = {
  id: string; subject: string; body: string; status: keyof typeof STATUS; createdAt: Date;
  author: Person; team?: { id: string; name: string };
  replies: { id: string; body: string; createdAt: Date; author: Person; authorId: string }[];
};

/**
 * Tek bir destek talebi ve yanıtları. Hem takım sayfasında hem eğitmen ekranında kullanılır.
 * `staff`: görüntüleyen kişi eğitmen/organizatör mü (durum değiştirme yetkisi).
 */
export function SupportThread({ item, staff, canReply, authorIds }: { item: SupportItem; staff: boolean; canReply: boolean; authorIds?: Set<string> }) {
  const [label, tone] = STATUS[item.status];
  return (
    <article className="rounded-2xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg">{item.subject}</h3>
          <p className="mt-1 text-xs text-muted">
            {item.team && (
              <>
                <Link href={`/panel/takimlar/${item.team.id}/destek`} className="font-semibold text-primary hover:underline">{item.team.name}</Link> ·{" "}
              </>
            )}
            {item.author.firstName} {item.author.lastName} · {fmtDate(item.createdAt, true)}
          </p>
        </div>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words">{item.body}</p>

      {item.replies.length > 0 && (
        <ul className="mt-4 space-y-2 border-l-2 border-line pl-4">
          {item.replies.map((r) => {
            const fromTeam = authorIds?.has(r.authorId);
            return (
              <li key={r.id} className={fromTeam ? "rounded-lg bg-surface-2/60 p-3" : "rounded-lg border-l-4 border-primary bg-primary/6 p-3"}>
                <p className="whitespace-pre-wrap break-words text-sm">{r.body}</p>
                <p className="mt-1 text-xs text-muted">
                  {r.author.firstName} {r.author.lastName}
                  {authorIds && !fromTeam && " · eğitmen"} · {fmtDate(r.createdAt, true)}
                </p>
              </li>
            );
          })}
        </ul>
      )}

      {canReply && (
        <div className="mt-4 space-y-3 border-t border-line pt-4">
          <ActionForm action={replySupportAction.bind(null, item.id)} submitLabel="Yanıtla" size="sm" variant="secondary" resetOnSuccess>
            <textarea name="body" rows={2} required maxLength={3000} placeholder="Yanıtın…" aria-label={`${item.subject}: yanıt`} className={inputClass} />
          </ActionForm>
          <div className="flex flex-wrap gap-2">
            {item.status !== "RESOLVED" && <ActionForm action={setSupportStatusAction.bind(null, item.id, "RESOLVED")} submitLabel="Çözüldü olarak işaretle" size="sm" variant="ghost" inline />}
            {staff && item.status === "OPEN" && <ActionForm action={setSupportStatusAction.bind(null, item.id, "IN_PROGRESS")} submitLabel="Üstlen" size="sm" variant="ghost" inline />}
            {staff && item.status === "RESOLVED" && <ActionForm action={setSupportStatusAction.bind(null, item.id, "OPEN")} submitLabel="Yeniden aç" size="sm" variant="ghost" inline />}
          </div>
        </div>
      )}
    </article>
  );
}
