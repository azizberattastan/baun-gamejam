import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { RegisterForm } from "@/components/auth/forms";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata = { title: "Kayıt ol" };

export default async function RegisterPage() {
  if (await getCurrentUser()) redirect("/panel");
  return (
    <AuthShell
      kicker="New game"
      title="Karakterini oluştur."
      subtitle="BAÜN öğrencisi misin? Üniversite e-postanla hesap aç, doğrula ve Game Jam'e başvur."
      footer={
        <>
          Zaten hesabın var mı?{" "}
          <Link href="/giris" className="font-semibold text-primary hover:underline">
            Giriş yap
          </Link>
        </>
      }
    >
      <RegisterForm />
    </AuthShell>
  );
}
