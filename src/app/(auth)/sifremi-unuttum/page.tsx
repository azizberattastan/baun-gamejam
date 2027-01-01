import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import { ResetRequestForm } from "@/components/auth/forms";

export const metadata = { title: "Şifremi unuttum" };

export default function ForgotPage() {
  return (
    <AuthShell
      kicker="Respawn"
      title="Şifreni mi unuttun?"
      subtitle="E-posta adresini yaz; 30 dakika geçerli, tek kullanımlık bir sıfırlama bağlantısı gönderelim."
      footer={<Link href="/giris" className="font-semibold text-primary hover:underline">Girişe dön</Link>}
    >
      <ResetRequestForm />
    </AuthShell>
  );
}
