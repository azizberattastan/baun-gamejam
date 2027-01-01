import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireActiveUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { trainingAccess } from "@/server/services/training";
import { QrScreen } from "@/components/training/qr-screen";

export const metadata = { title: "QR yoklama" };
export const dynamic = "force-dynamic";

export default async function QrPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireActiveUser(`/panel/egitimler/${id}/qr`);
  const t = await db.training.findUnique({ where: { id }, select: { id: true, eventId: true, title: true } });
  if (!t) notFound();
  const a = await trainingAccess(user, t);
  if (!a.organizer && !a.trainer) notFound();
  return (
    <div className="space-y-6">
      <Link href={`/panel/egitimler/${id}`} className="inline-flex items-center gap-2 text-sm font-medium text-muted hover:text-fg">
        <ArrowLeft className="size-4" aria-hidden /> {t.title}
      </Link>
      <div className="text-center">
        <p lang="en" className="pixel-label text-accent">Check-in</p>
        <h1 className="mt-2 font-display text-3xl">Yoklama için QR&apos;ı okut</h1>
        <p className="mt-1 text-muted">Telefonunun kamerasıyla okut, açılan sayfada &quot;Yoklamaya katıl&quot;a bas.</p>
      </div>
      <QrScreen trainingId={id} />
    </div>
  );
}
