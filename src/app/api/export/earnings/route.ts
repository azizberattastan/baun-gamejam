import { apiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hasEventRole } from "@/lib/auth/authz";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";

const STATUS = { PENDING: "Ödeme bekliyor", APPROVED: "Onaylandı", PAID: "Ödendi" } as const;

/** Formül enjeksiyonuna karşı kaçış (bkz. başvuru dışa aktarımı). */
function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Ödeme ve maliyet raporu. Ücret verisi hassastır: yalnızca etkinliğin organizatörü indirebilir. */
export async function GET(req: Request) {
  const eventId = new URL(req.url).searchParams.get("etkinlik") ?? "";
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword || !eventId || !hasEventRole(user, eventId, ["ORGANIZER"])) {
    return new NextResponse("Not found", { status: 404 });
  }
  {
    const limited = await apiRateLimit("export", user.id, 20, 300);
    if (limited) return limited;
  }
  const event = await db.event.findUnique({ where: { id: eventId }, select: { slug: true } });
  if (!event) return new NextResponse("Not found", { status: 404 });

  const rows = await db.earning.findMany({
    where: { training: { eventId } },
    orderBy: { training: { startsAt: "asc" } },
    include: { user: { select: { firstName: true, lastName: true, email: true } }, training: { select: { title: true, startsAt: true } } },
  });
  const header = ["Eğitim", "Tarih", "Ad Soyad", "E-posta", "Görev", "Süre (dk)", "Saat Ücreti", "Tutar", "Durum", "Ödeme Tarihi", "Açıklama"];
  const lines = rows.map((r) =>
    [
      r.training.title, r.training.startsAt.toISOString().slice(0, 10), `${r.user.firstName} ${r.user.lastName}`, r.user.email,
      r.role === "INSTRUCTOR" ? "Eğitmen" : "Yardımcı eğitmen", r.minutes, r.hourlyRate.toFixed(2), r.amount.toFixed(2),
      STATUS[r.status], r.paidAt?.toISOString().slice(0, 10) ?? "", r.paymentNote ?? "",
    ].map(cell).join(";"),
  );
  const total = rows.reduce((s, r) => s + Number(r.amount), 0);
  lines.push(["TOPLAM", "", "", "", "", rows.reduce((s, r) => s + r.minutes, 0), "", total.toFixed(2), "", "", ""].map(cell).join(";"));

  const { ip } = await clientInfo();
  await audit({ actorId: user.id, action: "earning.export", entity: "Event", entityId: eventId, ip, meta: { rows: rows.length } });
  return new NextResponse("\uFEFF" + [header.map(cell).join(";"), ...lines].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="hakedisler-${event.slug}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
