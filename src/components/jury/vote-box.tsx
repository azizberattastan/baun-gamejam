import { CheckCircle2, Heart } from "lucide-react";
import { fmtDate } from "@/lib/event-phase";
import { castVoteAction, retractVoteAction } from "@/server/actions/jury";
import type { getVoteBox } from "@/server/services/jury";
import { ActionForm } from "@/components/ui/action-form";
import { ButtonLink } from "@/components/ui/primitives";

type Box = NonNullable<Awaited<ReturnType<typeof getVoteBox>>>;

/** Oyun sayfasındaki "Halkın favorisi" kutusu. Oy sayıları sonuçlar açıklanana kadar gösterilmez. */
export function VoteBox({ box, gameId, eventId, slug }: { box: Box; gameId: string; eventId: string; slug: string }) {
  return (
    <section className="hud-frame" aria-labelledby="oy-baslik">
      <div className="hud space-y-3 p-5">
        <h2 id="oy-baslik" className="flex items-center gap-2 font-display text-lg"><Heart className="size-5 text-danger" aria-hidden /> Halkın favorisi</h2>

        {box.state === "before" && <p className="text-sm text-muted">Oylama <b className="text-fg">{fmtDate(box.startsAt, true)}</b> tarihinde başlıyor.</p>}

        {box.state === "closed" && (
          <p className="text-sm text-muted">
            Oylama sona erdi.{box.votedThis && <> <span className="font-medium text-success">Bu oyuna oy vermiştin.</span></>} Kazanan, sonuçlarla birlikte açıklanır.
          </p>
        )}

        {box.state === "open" && (
          <>
            {!box.signedIn ? (
              <>
                <p className="text-sm text-muted">Beğendiysen oy ver. Oy kullanmak için giriş yapmalısın.</p>
                <ButtonLink href={`/giris?next=/oyunlar/${slug}`} size="sm" className="w-full">Giriş yap ve oy ver</ButtonLink>
              </>
            ) : !box.verified ? (
              <p className="text-sm text-muted">Oy kullanmak için önce e-posta adresini doğrulamalısın.</p>
            ) : box.ownGame ? (
              <p className="text-sm text-muted">Bu senin takımının oyunu; kendi oyununa oy veremezsin.</p>
            ) : box.votedThis ? (
              <>
                <p className="flex items-center gap-2 text-sm font-semibold text-success"><CheckCircle2 className="size-4" aria-hidden /> Bu oyuna oy verdin.</p>
                <ActionForm key="retract" action={retractVoteAction.bind(null, eventId)} submitLabel="Oyumu geri al" variant="ghost" size="sm" inline />
              </>
            ) : (
              <>
                {box.votedOther && <p className="text-sm text-muted">Daha önce <b className="text-fg">{box.votedOther}</b> için oy kullandın. Tek oy hakkın var; istersen bu oyuna taşıyabilirsin.</p>}
                <ActionForm key="cast" action={castVoteAction.bind(null, gameId)} submitLabel={<><Heart className="size-4" aria-hidden /> {box.votedOther ? "Oyumu bu oyuna taşı" : "Bu oyuna oy ver"}</>} size="sm" buttonClassName="w-full" />
              </>
            )}
            <p className="text-xs text-muted">Kişi başı tek oy · {fmtDate(box.endsAt, true)} tarihine kadar değiştirebilirsin.</p>
          </>
        )}
      </div>
    </section>
  );
}
