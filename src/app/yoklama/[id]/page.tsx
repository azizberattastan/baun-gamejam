import { notFound } from "next/navigation";
import { QrCode } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { checkInAction } from "@/server/actions/training";
import { ActionForm } from "@/components/ui/action-form";
import { Alert, ButtonLink } from "@/components/ui/primitives";

export const metadata = { title: "Yoklama" };
export const dynamic = "force-dynamic";

/**
 * QR okutulunca açılan sayfa. Yoklama sayfa açılışında (GET) değil, butonla (POST) alınır;
 * giriş yapmamış kullanıcı önce girişe yönlendirilir ve aynı bağlantıya geri döner.
 */
export default async function CheckInPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ k?: string }> }) {
  const { id } = await params;
  const { k } = await searchParams;
  const code = typeof k === "string" && /^[A-Za-z0-9_-]{10,40}$/.test(k) ? k : null;
  await requireActiveUser(`/yoklama/${id}${code ? `?k=${code}` : ""}`);
  const t = await db.training.findUnique({ where: { id }, select: { title: true, location: true } });
  if (!t) notFound();

  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center">
      <div className="mx-auto grid size-16 place-items-center rounded-2xl bg-primary/12 text-primary"><QrCode className="size-8" aria-hidden /></div>
      <p lang="en" className="pixel-label mt-6 text-accent">Check-in</p>
      <h1 className="mt-2 font-display text-3xl">{t.title}</h1>
      <p className="mt-1 text-muted">{t.location}</p>
      <div className="mt-8">
        {code ? (
          <ActionForm action={checkInAction.bind(null, id, code)} submitLabel="Yoklamaya katıl" pendingText="Kaydediliyor…" size="lg" buttonClassName="w-full" />
        ) : (
          <Alert kind="error" title="Kod eksik">Ekrandaki QR kodu telefonunun kamerasıyla yeniden okut.</Alert>
        )}
      </div>
      <ButtonLink href="/panel/egitimler" variant="ghost" className="mt-6">Eğitim takvimine dön</ButtonLink>
    </div>
  );
}
