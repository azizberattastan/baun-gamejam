import { cookies } from "next/headers";
import Link from "next/link";
import { Laptop, ShieldCheck, Smartphone } from "lucide-react";
import { ChangePasswordForm } from "@/components/auth/forms";
import { DeleteAccountForm, ProfileForm } from "@/components/account/forms";
import { SESSION_COOKIE, requireUser } from "@/lib/auth/session";
import { fmtDate } from "@/lib/event-phase";
import { revokeOtherSessionsAction, revokeSessionAction } from "@/server/actions/account";
import { deletionStatus, getProfile, listSessions } from "@/server/services/account";
import { ActionForm } from "@/components/ui/action-form";
import { Alert, Badge } from "@/components/ui/primitives";

export const metadata = { title: "Hesap & güvenlik" };
export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const user = await requireUser("/panel/hesap");
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [profile, sessions, blockers] = await Promise.all([getProfile(user.id), listSessions(user.id, token), deletionStatus(user.id)]);
  const others = sessions.filter((s) => !s.current).length;

  return (
    <div className="space-y-8">
      <div>
        <p lang="en" className="pixel-label text-accent">Player settings</p>
        <h1 className="mt-2 font-display text-3xl font-bold">Hesap & güvenlik</h1>
        <p className="mt-1 text-muted">Profilini düzenle, şifreni ve açık oturumlarını yönet.</p>
      </div>
      {user.mustChangePassword && (
        <Alert kind="warning" title="Şifreni değiştirmen gerekiyor">
          Hesabın geçici bir şifreyle oluşturuldu. Devam etmeden önce kendi şifreni belirle.
        </Alert>
      )}

      {!user.mustChangePassword && (
        <section aria-labelledby="profil" className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="profil" className="font-display text-lg font-semibold">Profil</h2>
              <p className="mt-1 text-sm text-muted">{profile.email}{profile.studentNo ? ` · Öğrenci no ${profile.studentNo}` : ""}</p>
            </div>
            {profile.emailVerifiedAt ? <Badge tone="success"><ShieldCheck className="size-3.5" aria-hidden /> E-posta doğrulandı</Badge> : <Badge tone="warning">E-posta doğrulanmadı</Badge>}
          </div>
          <ProfileForm profile={profile} />
        </section>
      )}

      <section aria-labelledby="sifre" className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
        <h2 id="sifre" className="mb-6 font-display text-lg font-semibold">Şifre değiştir</h2>
        <ChangePasswordForm />
      </section>

      <section aria-labelledby="oturumlar" className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="oturumlar" className="font-display text-lg font-semibold">Açık oturumlar</h2>
            <p className="mt-1 text-sm text-muted">Tanımadığın bir cihaz görürsen oturumu kapat ve şifreni değiştir.</p>
          </div>
          {others > 0 && (
            <ActionForm action={revokeOtherSessionsAction} submitLabel="Diğerlerini kapat" variant="secondary" size="sm" inline confirm="Bu cihaz dışındaki tüm oturumlar kapatılsın mı?" />
          )}
        </div>
        <ul className="mt-5 divide-y divide-line">
          {sessions.map((s) => {
            const Icon = /Android|iOS/.test(s.device) ? Smartphone : Laptop;
            return (
              <li key={s.ref} className="flex flex-wrap items-center gap-4 py-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-2 text-accent"><Icon className="size-5" aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {s.device} {s.current && <Badge tone="success">Bu cihaz</Badge>}
                  </p>
                  <p className="text-xs text-muted">Giriş: {fmtDate(s.createdAt, true)} · IP {s.ip ?? "bilinmiyor"}</p>
                </div>
                {!s.current && <ActionForm action={revokeSessionAction.bind(null, s.ref)} submitLabel="Kapat" variant="ghost" size="sm" inline />}
              </li>
            );
          })}
        </ul>
      </section>

      {!user.mustChangePassword && (
        <section aria-labelledby="veri" className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
          <h2 id="veri" className="font-display text-lg font-semibold">Verilerim</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            Hesabını sildiğinde adın, e-postan, telefonun, öğrenci numaran, transkriptlerin, başvurularındaki serbest metinler,
            paylaştığın fotoğraf ve yorumlar kalıcı olarak silinir. Takım, oyun ve belge kayıtları etkinlik arşivinin bütünlüğü için
            adın gösterilmeden saklanır. Ayrıntılar için <Link href="/kvkk" className="font-medium text-primary underline-offset-4 hover:underline">aydınlatma metnine</Link> bak.
          </p>
          <div className="mt-5"><DeleteAccountForm blockers={blockers} /></div>
        </section>
      )}
    </div>
  );
}
