import Link from "next/link";
import { Code2, Dices, History, Palette, Shuffle, UserMinus, Users, UsersRound } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { organizedEventIds } from "@/lib/auth/authz";
import { db } from "@/lib/db";
import { fmtDate } from "@/lib/event-phase";
import {
  applyGenerationAction, moveMemberAction, previewTeamsAction, removeParticipantAction, saveTeamConfigAction,
} from "@/server/actions/teams";
import { getTeamBoard, myTeams } from "@/server/services/teams";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge, EmptyState, cn } from "@/components/ui/primitives";
import { TeamBadge } from "@/components/teams/team-badge";

export const metadata = { title: "Takımlar" };
export const dynamic = "force-dynamic";

export default async function TeamsPage({ searchParams }: { searchParams: Promise<{ etkinlik?: string }> }) {
  const user = await requireActiveUser("/panel/takimlar");
  const allowed = organizedEventIds(user);
  const [mine, events] = await Promise.all([
    myTeams(user.id),
    allowed === "ALL" || allowed.length
      ? db.event.findMany({ where: allowed === "ALL" ? {} : { id: { in: allowed } }, select: { id: true, name: true }, orderBy: { applicationStart: "desc" } })
      : [],
  ]);
  const sp = await searchParams;
  const eventId = events.find((e) => e.id === sp.etkinlik)?.id ?? events[0]?.id;
  const board = eventId ? await getTeamBoard(user, eventId) : null;

  return (
    <div className="space-y-8">
      <div>
        <p lang="en" className="pixel-label text-accent">Party finder</p>
        <h1 className="mt-2 font-display text-3xl">Takımlar</h1>
        <p className="mt-1 text-muted">{board ? "Kurallara uygun, dengeli ve rastgele takım oluşturma." : "Takımın, takım arkadaşların ve çalışma alanınız."}</p>
      </div>

      {/* ───────── Katılımcı: kendi takım(lar)ı ───────── */}
      {mine.length > 0 && (
        <section aria-labelledby="benim">
          <h2 id="benim" className="mb-3 font-display text-xl">Takımım</h2>
          <ul className="grid gap-4 sm:grid-cols-2">
            {mine.map(({ team }) => (
              <li key={team.id}>
                <Link href={`/panel/takimlar/${team.id}`} className="hud-frame block transition-transform hover:-translate-y-0.5">
                  <div className="hud flex items-center gap-4 p-5">
                    <TeamBadge name={team.name} logoUrl={team.logoUrl} />
                    <div>
                      <p className="font-display text-lg">{team.name}</p>
                      <p className="text-sm text-muted">{team.event.name} · {team._count.members} üye</p>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mine.length === 0 && !board && (
        <EmptyState icon={<UsersRound className="size-7" />} title="Henüz bir takımın yok">
          Takımlar, eğitim kampının sonunda organizatörler tarafından oluşturulur. Oluşturulduğunda e-postayla haber vereceğiz.
        </EmptyState>
      )}

      {/* ───────── Organizatör panosu ───────── */}
      {board && eventId && (
        <>
          <nav aria-label="Etkinlik seçimi" className="flex flex-wrap gap-2">
            {events.map((e) => (
              <Link key={e.id} href={`/panel/takimlar?etkinlik=${e.id}`} aria-current={e.id === eventId ? "page" : undefined}
                className={cn("rounded-lg border px-3 py-2 text-sm font-medium", e.id === eventId ? "border-primary bg-primary/10 text-primary" : "border-line text-muted hover:text-fg")}>
                {e.name}
              </Link>
            ))}
          </nav>

          <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="kurallar">
            <h2 id="kurallar" className="font-display text-xl">Takım kuralları</h2>
            <p className="mt-1 text-sm text-muted">
              Onaylı katılımcı: <b className="text-fg">{board.counts.programmers} programcı</b>, <b className="text-fg">{board.counts.designers} tasarımcı</b>. Bu kurallarla gereken:{" "}
              <b className={cn(board.counts.programmers >= board.config.teamCount * board.config.programmers ? "text-success" : "text-danger")}>{board.config.teamCount * board.config.programmers} programcı</b>,{" "}
              <b className={cn(board.counts.designers >= board.config.teamCount * board.config.designers ? "text-success" : "text-danger")}>{board.config.teamCount * board.config.designers} tasarımcı</b>.
            </p>
            <ActionForm action={saveTeamConfigAction.bind(null, eventId)} submitLabel="Kuralları kaydet" size="sm" variant="secondary" className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <label className="block text-sm font-medium">Takım sayısı<input type="number" name="teamCount" min={1} max={100} defaultValue={board.config.teamCount} className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Takım başına programcı<input type="number" name="programmers" min={0} max={20} defaultValue={board.config.programmers} className={`${inputClass} mt-1.5`} /></label>
              <label className="block text-sm font-medium">Takım başına tasarımcı<input type="number" name="designers" min={0} max={20} defaultValue={board.config.designers} className={`${inputClass} mt-1.5`} /></label>
            </ActionForm>
          </section>

          <section className="hud-frame" aria-labelledby="olustur">
            <div className="hud p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 id="olustur" className="flex items-center gap-2 font-display text-xl"><Dices className="size-5 text-primary" aria-hidden /> Takım oluşturma</h2>
                  <p className="mt-1 max-w-xl text-sm text-muted">Önce ön izleme oluştur; dağılımı beğenmezsen yeniden oluştur. &quot;Uygula&quot; dediğinde takımlar kurulur ve katılımcılara bildirilir.</p>
                </div>
                <ActionForm
                  action={previewTeamsAction.bind(null, eventId)}
                  submitLabel={<><Shuffle className="size-4" aria-hidden /> {board.preview ? "Yeniden oluştur" : "Ön izleme oluştur"}</>}
                  variant={board.preview ? "secondary" : "primary"}
                  pendingText="Karılıyor…"
                  inline
                />
              </div>

              {board.preview && (
                <div className="mt-6 border-t border-line pt-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm"><Badge tone="warning">Ön izleme</Badge> <span className="ml-2 text-muted">{fmtDate(board.preview.createdAt, true)} · henüz uygulanmadı</span></p>
                    <ActionForm
                      action={applyGenerationAction.bind(null, board.preview.id)}
                      submitLabel="Bu dağılımı uygula"
                      pendingText="Takımlar kuruluyor…"
                      inline
                      confirm={board.teams.length ? "Mevcut takımlar ve çalışma alanlarındaki paylaşımlar SİLİNECEK, yerine bu dağılım kurulacak. Emin misin?" : "Takımlar oluşturulacak ve katılımcılara e-posta gönderilecek. Emin misin?"}
                    />
                  </div>
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {board.preview.result.teams.map((t) => (
                      <li key={t.index} className="rounded-xl border border-dashed border-line-strong p-3">
                        <p className="pixel-label text-muted">Takım {t.index}</p>
                        <ul className="mt-2 space-y-1 text-sm">
                          {t.memberIds.map((id) => <Member key={id} name={board.names.get(id)?.name ?? "Ayrılmış katılımcı"} category={board.names.get(id)?.category} />)}
                        </ul>
                      </li>
                    ))}
                  </ul>
                  {board.preview.result.unassigned.length > 0 && (
                    <Alert kind="info" className="mt-4" title={`${board.preview.result.unassigned.length} katılımcı açıkta kalıyor`}>
                      Kural dışı kalabalık takım oluşmaması için fazla katılımcılar takımlara eklenmedi: {board.preview.result.unassigned.map((id) => board.names.get(id)?.name).join(", ")}. Uyguladıktan sonra gerekçeyle elle yerleştirebilirsin.
                    </Alert>
                  )}
                </div>
              )}
            </div>
          </section>

          <section aria-labelledby="mevcut">
            <h2 id="mevcut" className="mb-3 font-display text-xl">Mevcut takımlar</h2>
            {board.teams.length ? (
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {board.teams.map((t) => (
                  <li key={t.id}>
                    <Link href={`/panel/takimlar/${t.id}`} className="block h-full rounded-xl border border-line bg-surface p-4 transition-colors hover:border-primary">
                      <div className="flex items-center gap-3">
                        <TeamBadge name={t.name} logoUrl={t.logoUrl} small />
                        <p className="font-display">{t.name}</p>
                      </div>
                      <ul className="mt-3 space-y-1 text-sm">
                        {t.members.map((m) => <Member key={m.id} name={board.names.get(m.userId)?.name ?? "—"} category={m.category} />)}
                        {t.members.length === 0 && <li className="text-muted">Üye yok</li>}
                      </ul>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={<Users className="size-7" />} title="Henüz takım oluşturulmadı">Ön izleme oluşturup uyguladığında takımlar burada görünür.</EmptyState>
            )}
            {board.teams.length > 0 && board.unassigned.length > 0 && (
              <Alert kind="warning" className="mt-4" title="Takımı olmayan onaylı katılımcılar">{board.unassigned.map((p) => p.name).join(", ")}</Alert>
            )}
          </section>

          {board.teams.length > 0 && (
            <section className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-line bg-surface p-6">
                <h2 className="font-display text-lg">Manuel değişiklik</h2>
                <p className="mt-1 text-sm text-muted">Katılımcıyı başka takıma taşı ya da takımdan çıkar. Gerekçe zorunludur ve geçmişe yazılır.</p>
                <ActionForm action={moveMemberAction.bind(null, eventId)} submitLabel="Değişikliği kaydet" size="sm" variant="secondary" className="mt-4" resetOnSuccess>
                  <label className="block text-sm font-medium">Katılımcı
                    <select name="userId" className={`${inputClass} mt-1.5`}>
                      {board.people.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.category === "PROGRAMMER" ? "programcı" : "tasarımcı"}</option>)}
                    </select>
                  </label>
                  <label className="block text-sm font-medium">Hedef takım
                    <select name="toTeamId" className={`${inputClass} mt-1.5`}>
                      {board.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                      <option value="">— takımdan çıkar —</option>
                    </select>
                  </label>
                  <label className="block text-sm font-medium">Gerekçe<input name="reason" required maxLength={300} className={`${inputClass} mt-1.5`} /></label>
                </ActionForm>
              </div>
              <div className="rounded-2xl border border-line bg-surface p-6">
                <h2 className="flex items-center gap-2 font-display text-lg"><UserMinus className="size-5 text-danger" aria-hidden /> Katılımcı ayrıldı</h2>
                <p className="mt-1 text-sm text-muted">Kişi takımından ve etkinlikten çıkarılır; takım alanına ve eğitimlere erişimi hemen kesilir.</p>
                <ActionForm action={removeParticipantAction.bind(null, eventId)} submitLabel="Etkinlikten çıkar" size="sm" variant="danger" className="mt-4" resetOnSuccess
                  confirm="Katılımcı etkinlikten çıkarılacak ve tüm katılımcı yetkileri kaldırılacak. Bu işlem geri alınamaz. Emin misin?">
                  <label className="block text-sm font-medium">Katılımcı
                    <select name="userId" className={`${inputClass} mt-1.5`}>
                      {board.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  <label className="block text-sm font-medium">Gerekçe<input name="reason" required maxLength={300} className={`${inputClass} mt-1.5`} /></label>
                </ActionForm>
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="gecmis">
            <h2 id="gecmis" className="flex items-center gap-2 font-display text-lg"><History className="size-5 text-accent" aria-hidden /> Geçmiş</h2>
            {board.generations.length === 0 && board.changes.length === 0 ? (
              <p className="mt-2 text-sm text-muted">Henüz kayıt yok.</p>
            ) : (
              <div className="mt-4 grid gap-6 lg:grid-cols-2">
                <div>
                  <p className="mb-2 text-sm font-semibold">Oluşturma denemeleri</p>
                  <ul className="space-y-2 text-sm">
                    {board.generations.map((g) => (
                      <li key={g.id} className="flex items-center justify-between gap-3 rounded-lg bg-surface-2/60 px-3 py-2">
                        <span className="text-muted">{fmtDate(g.createdAt, true)} · {board.actors.get(g.actorId) ?? "—"}</span>
                        <Badge tone={g.appliedAt ? "success" : "neutral"}>{g.appliedAt ? "Uygulandı" : "Ön izleme"}</Badge>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="mb-2 text-sm font-semibold">Manuel değişiklikler</p>
                  {board.changes.length ? (
                    <ul className="space-y-2 text-sm">
                      {board.changes.map((c) => (
                        <li key={c.id} className="rounded-lg bg-surface-2/60 px-3 py-2">
                          <p><b className="font-medium">{board.actors.get(c.userId) ?? "—"}</b>: {c.fromTeam ?? "takımsız"} → {c.toTeam ?? "takımsız"}</p>
                          <p className="text-xs text-muted">{c.reason} · {board.actors.get(c.actorId) ?? "—"} · {fmtDate(c.createdAt, true)}</p>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted">Manuel değişiklik yapılmadı.</p>
                  )}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function Member({ name, category }: { name: string; category?: string }) {
  const Icon = category === "DESIGNER" ? Palette : Code2;
  return (
    <li className="flex items-center gap-2">
      <Icon className={cn("size-3.5 shrink-0", category === "DESIGNER" ? "text-accent" : "text-primary")} aria-hidden />
      <span className="truncate">{name}</span>
      <span className="sr-only">({category === "DESIGNER" ? "tasarımcı" : "programcı"})</span>
    </li>
  );
}
