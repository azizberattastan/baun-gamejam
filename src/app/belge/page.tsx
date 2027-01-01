import { redirect } from "next/navigation";
import { ScanLine } from "lucide-react";
import { VerifyForm } from "@/components/certificates/verify-form";

export const metadata = { title: "Belge doğrulama", description: "BAÜN Game Jam belgelerinin geçerliliğini belge numarasıyla doğrulayın." };

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ no?: string }> }) {
  const { no } = await searchParams;
  if (no?.trim()) redirect(`/belge/${encodeURIComponent(no.trim().slice(0, 60))}`);
  return (
    <div className="relative">
      <div className="bg-grid hero-glow absolute inset-x-0 top-0 -z-10 h-80 [mask-image:linear-gradient(black,transparent)]" aria-hidden />
      <div className="mx-auto max-w-2xl px-4 py-20 sm:px-6">
        <p lang="en" className="pixel-label text-accent">Verify</p>
        <h1 className="mt-3 font-display text-4xl tracking-tight sm:text-5xl">Belge doğrulama</h1>
        <p className="mt-3 text-lg text-muted">Belgenin sol altındaki numarayı yaz ya da üzerindeki QR kodu okut. Giriş yapman gerekmez.</p>
        <div className="hud-frame mt-8"><div className="hud p-6"><VerifyForm /></div></div>
        <p className="mt-5 flex items-start gap-2 text-sm text-muted"><ScanLine className="mt-0.5 size-4 shrink-0" aria-hidden /> Yalnızca bu sayfada “geçerli” görünen belge geçerlidir; kâğıt ya da PDF çıktısı tek başına yeterli değildir.</p>
      </div>
    </div>
  );
}
