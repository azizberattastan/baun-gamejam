import { apiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hasEventRole } from "@/lib/auth/authz";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { STATUS_META } from "@/lib/status";

/**
 * Hücre kaçışı. Excel'de formül olarak çalışabilecek değerlerin (=, +, -, @ ile başlayan)
 * başına tek tırnak eklenir: "CSV injection" engeli.
 */
function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/** Başvuru listesini CSV olarak verir. Yalnızca ilgili etkinliğin organizatörü indirebilir. */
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

  const rows = await db.application.findMany({
    where: { eventId },
    orderBy: [{ category: "asc" }, { totalScore: { sort: "desc", nulls: "last" } }],
    select: {
      fullName: true, studentNo: true, email: true, phone: true, classYear: true, gpa: true, category: true, status: true,
      totalScore: true, decisionReason: true, createdAt: true, faculty: { select: { name: true } }, department: { select: { name: true } },
    },
  });
  const header = ["Ad Soyad", "Öğrenci No", "E-posta", "Telefon", "Fakülte", "Bölüm", "Sınıf", "GNO", "Kategori", "Toplam Puan", "Durum", "Karar Gerekçesi", "Başvuru Tarihi"];
  const lines = rows.map((r) =>
    [
      r.fullName, r.studentNo, r.email, r.phone, r.faculty.name, r.department.name, r.classYear, r.gpa.toFixed(2),
      r.category === "PROGRAMMER" ? "Programcı" : "Tasarımcı", r.totalScore?.toFixed(2) ?? "", STATUS_META[r.status].label,
      r.decisionReason ?? "", r.createdAt.toISOString(),
    ].map(cell).join(";"),
  );
  const { ip } = await clientInfo();
  // Kişisel veri dışa aktarımı denetim kaydına yazılır.
  await audit({ actorId: user.id, action: "application.export", entity: "Event", entityId: eventId, ip, meta: { rows: rows.length } });

  // BOM: Excel'in Türkçe karakterleri doğru açması için
  return new NextResponse("\uFEFF" + [header.map(cell).join(";"), ...lines].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="basvurular-${event.slug}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
