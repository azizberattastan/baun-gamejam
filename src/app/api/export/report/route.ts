import { hasEventRole, organizedEventIds } from "@/lib/auth/authz";
import { clientInfo, getCurrentUser } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { fmtMoney } from "@/lib/event-layout";
import { apiRateLimit } from "@/lib/rate-limit";
import { renderReportPdf } from "@/lib/report-pdf";
import { toCsv, toXlsx, type Sheet } from "@/lib/tabular";
import { REPORT_KEYS, REPORT_TITLES, comparisonSheet, getEventReport, getYearComparison, reportSheets, type ReportKey } from "@/server/services/reports";

const notFound = () => new Response("Not found", { status: 404 });
const FORMATS = ["csv", "xlsx", "pdf"] as const;

/**
 * Rapor dışa aktarımı: /api/export/report?etkinlik=<id>&rapor=<anahtar>&bicim=csv|xlsx|pdf
 *   rapor=karsilastirma → yıllar arası karşılaştırma (etkinlik gerekmez)
 * Yalnızca ilgili etkinliğin organizatörü indirebilir; yetkisiz isteğe 404 dönülür. Raporlar kişi adı ve
 * ücret içerebildiği için her indirme denetim kaydına yazılır ve yanıt önbelleklenmez.
 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const format = FORMATS.find((f) => f === q.get("bicim")) ?? null;
  const key = q.get("rapor") ?? "";
  const eventId = q.get("etkinlik") ?? "";
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword || !format) return notFound();
  const limited = await apiRateLimit("export", user.id, 20, 300);
  if (limited) return limited;

  let sheets: Sheet[], title: string, subtitle: string, slug: string, highlights: [string, string][] = [];
  if (key === "karsilastirma") {
    const allowed = organizedEventIds(user);
    if (allowed !== "ALL" && allowed.length === 0) return notFound();
    const rows = await getYearComparison(user);
    sheets = [comparisonSheet(rows)];
    title = REPORT_TITLES.karsilastirma;
    subtitle = `${rows.length} etkinlik`;
    slug = "tum-etkinlikler";
  } else {
    if (!REPORT_KEYS.includes(key as ReportKey) || !eventId || !hasEventRole(user, eventId, ["ORGANIZER"])) return notFound();
    if (!(await db.event.findUnique({ where: { id: eventId }, select: { id: true } }))) return notFound();
    const report = await getEventReport(user, eventId);
    sheets = reportSheets(report, key as ReportKey);
    title = REPORT_TITLES[key as ReportKey];
    subtitle = `${report.event.name} (${report.event.year})`;
    slug = report.event.slug;
    highlights = key === "maliyet"
      ? [["Gerçekleşen gelir", fmtMoney(report.budget.income.actual)], ["Gerçekleşen gider", fmtMoney(report.budget.expense.actual)], ["Kasa", fmtMoney(report.budget.balance.actual)], ["Ayni destek", fmtMoney(report.budget.inKind)]]
      : [["Başvuru", String(report.applications.total)], ["Kabul", String(report.applications.accepted)], ["Ortalama devam", `%${report.attendance.average}`], ["Teslim eden takım", `${report.teams.submitted} / ${report.teams.total}`]];
  }
  sheets = sheets.filter((s) => s.rows.length > 0);
  if (sheets.length === 0) sheets = [{ name: "Rapor", columns: ["Bilgi"], rows: [["Bu rapor için henüz veri yok."]] }];

  const { ip } = await clientInfo();
  await audit({ actorId: user.id, action: "report.export", entity: "Event", entityId: eventId || undefined, ip, meta: { report: key, format } });

  const filename = `${key}-${slug}.${format}`.replace(/[^a-z0-9.\-]/gi, "-");
  const headers = { "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  if (format === "xlsx") {
    return new Response(toXlsx(sheets) as BodyInit, { headers: { ...headers, "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } });
  }
  if (format === "csv") {
    // Birden çok tablo alt alta yazılır: her tablonun önünde adı, sonunda boş satır.
    const width = Math.max(...sheets.map((s) => s.columns.length));
    const pad = (r: (string | number | null | undefined)[]) => [...r, ...Array(width - r.length).fill("")];
    const body = sheets.length === 1
      ? toCsv(sheets[0].columns, sheets[0].rows)
      : toCsv(pad([`# ${sheets[0].name}`]), sheets.flatMap((s, i) => [...(i === 0 ? [] : [pad([]), pad([`# ${s.name}`])]), pad(s.columns), ...s.rows.map(pad)]));
    return new Response(body, { headers: { ...headers, "Content-Type": "text/csv; charset=utf-8" } });
  }
  const pdf = await renderReportPdf({ title, subtitle, generatedAt: new Date(), tables: sheets, highlights, note: "Kişisel veri içerebilir; paylaşırken dikkat edin." });
  return new Response(new Uint8Array(pdf), { headers: { ...headers, "Content-Type": "application/pdf" } });
}
