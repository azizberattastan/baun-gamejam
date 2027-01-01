import { AuthShell } from "@/components/auth/auth-shell";
import { VerifyForm } from "@/components/auth/forms";
import { Alert, ButtonLink } from "@/components/ui/primitives";

export const metadata = { title: "E-posta doğrulama" };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return (
    <AuthShell kicker="Unlock account" title="E-posta doğrulama" subtitle="Son bir adım kaldı.">
      {token ? (
        <VerifyForm token={token} />
      ) : (
        <div className="space-y-5">
          <Alert kind="error" title="Bağlantı eksik">E-postandaki bağlantıyı tam olarak açtığından emin ol.</Alert>
          <ButtonLink href="/panel" variant="secondary" className="w-full">Panele dön</ButtonLink>
        </div>
      )}
    </AuthShell>
  );
}
