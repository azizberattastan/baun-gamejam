import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/auth-shell";
import { LoginForm } from "@/components/auth/forms";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata = { title: "Giriş yap" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; sifirlandi?: string; notice?: string }> }) {
  const sp = await searchParams;
  if (await getCurrentUser()) redirect("/panel");
  return (
    <AuthShell
      kicker="Continue?"
      title="Tekrar hoş geldin, oyuncu."
      subtitle="Başvurunu takip etmek, eğitimlere katılmak ve takımınla oyun geliştirmek için giriş yap."
      footer={
        <>
          Hesabın yok mu?{" "}
          <Link href="/kayit" className="font-semibold text-primary hover:underline">
            Kayıt ol
          </Link>
        </>
      }
    >
      <LoginForm next={sp.next} notice={sp.sifirlandi ? "Şifren güncellendi. Yeni şifrenle giriş yapabilirsin." : sp.notice === "silindi" ? "Hesabın ve kişisel verilerin silindi. Yeniden görüşmek üzere, oyuncu." : undefined} />
    </AuthShell>
  );
}
