import { AuthShell } from "@/components/auth/auth-shell";
import { ResetForm } from "@/components/auth/forms";
import { Alert, ButtonLink } from "@/components/ui/primitives";

export const metadata = { title: "Şifre sıfırla" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthShell kicker="Respawn" title="Yeni şifre belirle">
      {token ? (
        <ResetForm token={token} />
      ) : (
        <div className="space-y-5">
          <Alert kind="error" title="Bağlantı geçersiz">Yeni bir sıfırlama isteği oluşturabilirsin.</Alert>
          <ButtonLink href="/sifremi-unuttum" variant="secondary" className="w-full">Yeni bağlantı iste</ButtonLink>
        </div>
      )}
    </AuthShell>
  );
}
