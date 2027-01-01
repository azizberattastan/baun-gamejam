import { notFound } from "next/navigation";
import { Code2, Lock, MessageSquare, Palette, Sparkles } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { fmtDate } from "@/lib/event-phase";
import { postToTeamAction, updateTeamProfileAction } from "@/server/actions/teams";
import { getTeamForViewer } from "@/server/services/teams";
import { ActionForm } from "@/components/ui/action-form";
import { inputClass } from "@/components/ui/styles";
import { Alert, Badge } from "@/components/ui/primitives";

export const metadata = { title: "Takım" };
export const dynamic = "force-dynamic";

const HEX = /^#[0-9a-fA-F]{6}$/;

export default async function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/takimlar/${id}`);
  const data = await getTeamForViewer(user, id);
  // Üye ya da organizatör değilse takımın varlığı da gizlenir (bulunamadı ile aynı cevap).
  if (!data) notFound();
  const { team, access, posts, inputs } = data;

  const concepts = inputs.filter((i) => i.field.type === "CONCEPT");
  const colors = inputs.filter((i) => i.field.type === "COLOR" && HEX.test(i.value));
  const sentences = inputs.filter((i) => i.field.type === "SENTENCE");
  const nameOf = new Map(team.members.map((m) => [m.userId, m.user.firstName]));
  const gradient = colors.length > 1 ? `linear-gradient(120deg, ${colors.map((c) => c.value).join(", ")})` : colors[0]?.value;

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="uyeler">
        <h2 id="uyeler" className="font-display text-xl">Üyeler</h2>
        <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {team.members.map((m) => (
            <li key={m.id} className="flex items-center gap-3 rounded-xl border border-line p-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-primary" aria-hidden>
                {m.category === "DESIGNER" ? <Palette className="size-5 text-accent" /> : <Code2 className="size-5" />}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{m.user.firstName} {m.user.lastName}{m.userId === user.id && <span className="ml-2 text-xs text-muted">(sen)</span>}</span>
                <span className="text-xs text-muted">{m.category === "DESIGNER" ? "Tasarımcı" : "Programcı"}</span>
              </span>
            </li>
          ))}
          {team.members.length === 0 && <li className="text-sm text-muted">Bu takımda üye yok.</li>}
        </ul>
      </section>

      {!access.member && (
        <Alert kind="info" title="Takıma özel alanlar">
          <span className="inline-flex items-center gap-1.5"><Lock className="size-3.5" aria-hidden /> Yaratıcı girdiler ve çalışma alanı yalnızca takım üyelerine açıktır; sen takım profilini, üyeleri, görevleri, devlog ve teslim durumunu görürsün.</span>
        </Alert>
      )}

      {access.member && (
        <>
          {/* ───────── İlham panosu: takımın birleşik yaratıcı girdileri ───────── */}
          <section className="hud-frame" aria-labelledby="ilham">
            <div className="hud p-6">
              <h2 id="ilham" className="flex items-center gap-2 font-display text-xl"><Sparkles className="size-5 text-accent" aria-hidden /> İlham panosu</h2>
              <p className="mt-1 text-sm text-muted">Takım arkadaşlarının yaratıcı girdileri. Bu pano yalnızca takımınıza görünür.</p>
              {inputs.length === 0 ? (
                <p className="mt-4 text-sm text-muted">Takımda henüz kimse yaratıcı girdi vermedi.</p>
              ) : (
                <div className="mt-5 space-y-5">
                  {gradient && (
                    <div>
                      <div className="h-20 rounded-xl border border-line" style={{ background: gradient }} role="img" aria-label={`Takım paleti: ${colors.map((c) => c.value).join(", ")}`} />
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {colors.map((c, i) => (
                          <li key={i} className="flex items-center gap-2 rounded-md border border-line px-2 py-1 text-xs">
                            <span className="size-4 rounded-sm border border-line" style={{ background: c.value }} aria-hidden />
                            <span className="font-mono uppercase">{c.value}</span>
                            <span className="text-muted">· {nameOf.get(c.userId)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {concepts.length > 0 && (
                    <ul className="flex flex-wrap gap-2">
                      {concepts.map((c, i) => (
                        <li key={i} className="rounded-lg bg-primary/12 px-3 py-1.5">
                          <span className="font-display text-primary">{c.value}</span>
                          <span className="ml-2 text-xs text-muted">{nameOf.get(c.userId)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {sentences.map((s, i) => (
                    <blockquote key={i} className="border-l-2 border-accent pl-4">
                      <p className="italic">“{s.value}”</p>
                      <footer className="mt-1 text-xs text-muted">— {nameOf.get(s.userId)}</footer>
                    </blockquote>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* ───────── Özel çalışma alanı ───────── */}
          <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="alan">
            <h2 id="alan" className="flex items-center gap-2 font-display text-xl"><MessageSquare className="size-5 text-primary" aria-hidden /> Çalışma alanı</h2>
            <p className="mt-1 text-sm text-muted">Fikirler, bağlantılar, görev paylaşımı. Yalnızca takım üyeleri okur ve yazar.</p>
            <ActionForm action={postToTeamAction.bind(null, id)} submitLabel="Paylaş" size="sm" className="mt-4" resetOnSuccess>
              <textarea name="body" rows={3} maxLength={2000} required placeholder="Takımına bir not bırak…" aria-label="Notun" className={inputClass} />
            </ActionForm>
            {posts.length ? (
              <ul className="mt-6 space-y-3">
                {posts.map((p) => (
                  <li key={p.id} className="rounded-xl border border-line p-4">
                    <p className="whitespace-pre-wrap break-words">{p.body}</p>
                    <p className="mt-2 text-xs text-muted">{p.author.firstName} {p.author.lastName} · {fmtDate(p.createdAt, true)}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-6 text-sm text-muted">Henüz paylaşım yok. İlk notu sen bırak!</p>
            )}
          </section>
        </>
      )}

      {(access.member || access.organizer) && (
      <section className="rounded-2xl border border-line bg-surface p-6" aria-labelledby="profil">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="profil" className="font-display text-xl">Takım profili</h2>
          {!access.member && access.organizer && <Badge tone="warning">Organizatör olarak düzenliyorsun</Badge>}
        </div>
        <ActionForm action={updateTeamProfileAction.bind(null, id)} submitLabel="Profili kaydet" size="sm" variant="secondary" className="mt-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium">Takım adı<input name="name" defaultValue={team.name} required maxLength={40} className={`${inputClass} mt-1.5`} /></label>
            <label className="block text-sm font-medium">Logo bağlantısı <span className="text-xs font-normal text-muted">(https://…)</span>
              <input name="logoUrl" type="url" defaultValue={team.logoUrl ?? ""} maxLength={300} placeholder="https://…/logo.png" className={`${inputClass} mt-1.5`} />
            </label>
          </div>
          <label className="block text-sm font-medium">Takım tanıtımı<textarea name="description" rows={3} maxLength={500} defaultValue={team.description ?? ""} className={`${inputClass} mt-1.5`} /></label>
        </ActionForm>
      </section>
      )}
    </div>
  );
}
