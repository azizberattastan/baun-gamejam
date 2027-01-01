import "server-only";
import type { ApplicantCategory, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { assertEventRole, organizedEventIds } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { ForbiddenError } from "@/lib/errors";
import { summarizeBudget } from "@/lib/budget-rules";
import { STATUS_META } from "@/lib/status";
import { countBy, dailySeries, percent, type Sheet } from "@/lib/tabular";
import { attendanceRate, type AttStatus } from "@/lib/training-rules";
import { budgetInputs } from "./budget";

/**
 * Yönetim paneli raporları. Bütün sayılar tek bir yerde, veritabanındaki kayıtlardan hesaplanır;
 * ekran (grafik/tablo) ve dışa aktarım (CSV, Excel, PDF) aynı sonucu kullanır.
 * Yalnızca etkinliğin organizatörü (ve sistem yöneticisi) erişir.
 */

export type ReportFilter = { category?: ApplicantCategory; classYear?: number; facultyId?: string };
const CATEGORY = { PROGRAMMER: "Programcı", DESIGNER: "Tasarımcı" } as const;
const ROLE = { INSTRUCTOR: "Eğitmen", ASSISTANT_INSTRUCTOR: "Yardımcı eğitmen" } as const;
const EARNING = { PENDING: "Ödeme bekliyor", APPROVED: "Onaylandı", PAID: "Ödendi" } as const;
const hours = (min: number) => Math.round((min / 60) * 10) / 10;

async function budgetSummary(eventId: string) {
  const b = await budgetInputs(eventId);
  return summarizeBudget({
    categories: b.categories.map((c) => ({ id: c.id, kind: c.kind, name: c.name, planned: c.planned.toString() })),
    entries: b.entries.map((e) => ({ categoryId: e.categoryId, amount: e.amount.toString() })),
    sponsors: b.sponsors.map((s) => ({ cashAmount: s.cashAmount?.toString() ?? null, inKindValue: s.inKindValue?.toString() ?? null })),
    earnings: b.earnings.map((e) => ({ amount: e.amount.toString(), status: e.status })),
    catering: b.catering.map((c) => ({ headcount: c.headcount, unitCost: c.unitCost.toString(), status: c.status })),
  });
}

/** Katılımcı başına devam oranları (tamamlanmış ya da yoklaması alınmış eğitimler üzerinden). */
async function attendanceStats(eventId: string, threshold: number, lateCountsAsPresent: boolean, now: Date) {
  const trainings = await db.training.findMany({
    where: { eventId }, orderBy: { startsAt: "asc" },
    select: { id: true, title: true, startsAt: true, plannedMinutes: true, actualMinutes: true, durationApprovedAt: true, attendance: { select: { userId: true, status: true } } },
  });
  const held = trainings.filter((t) => t.startsAt <= now || t.attendance.length > 0);
  const participants = await db.eventMember.findMany({ where: { eventId, role: "PARTICIPANT" }, select: { userId: true, user: { select: { firstName: true, lastName: true } } } });
  const people = participants.map((p) => {
    const statuses = held.flatMap((t) => t.attendance.filter((a) => a.userId === p.userId).map((a) => a.status as AttStatus));
    const rate = attendanceRate(held.length, statuses, lateCountsAsPresent);
    return { name: `${p.user.firstName} ${p.user.lastName}`, rate, ok: rate >= threshold, present: statuses.filter((s) => s === "PRESENT").length, late: statuses.filter((s) => s === "LATE").length, excused: statuses.filter((s) => s === "EXCUSED").length, absent: held.length - statuses.filter((s) => s !== "ABSENT").length };
  }).sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name, "tr"));
  const bucket = (lo: number, hi: number) => people.filter((p) => p.rate >= lo && p.rate < hi).length;
  return {
    sessions: held.length, planned: trainings.length, threshold, people,
    average: people.length ? Math.round((people.reduce((s, p) => s + p.rate, 0) / people.length) * 10) / 10 : 0,
    below: people.filter((p) => !p.ok).length,
    buckets: [
      { label: "%0–49", value: bucket(0, 50) }, { label: "%50–79", value: bucket(50, 80) },
      { label: "%80–99", value: bucket(80, 100) }, { label: "%100", value: people.filter((p) => p.rate >= 100).length },
    ],
    perTraining: held.map((t) => {
      const c = (s: AttStatus) => t.attendance.filter((a) => a.status === s).length;
      return { label: t.title, present: c("PRESENT"), late: c("LATE"), excused: c("EXCUSED"), absent: Math.max(0, participants.length - c("PRESENT") - c("LATE") - c("EXCUSED")) };
    }),
    hours: {
      planned: hours(trainings.reduce((s, t) => s + t.plannedMinutes, 0)),
      actual: hours(trainings.reduce((s, t) => s + (t.durationApprovedAt ? (t.actualMinutes ?? 0) : 0), 0)),
      perTraining: trainings.map((t) => ({ label: t.title, planned: hours(t.plannedMinutes), actual: t.durationApprovedAt ? hours(t.actualMinutes ?? 0) : 0, approved: !!t.durationApprovedAt })),
    },
  };
}

export async function getEventReport(user: CurrentUser, eventId: string, filter: ReportFilter = {}, now = new Date()) {
  assertEventRole(user, eventId, ["ORGANIZER"]);
  const event = await db.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { id: true, name: true, year: true, slug: true, quotaProgrammer: true, quotaDesigner: true, applicationStart: true, applicationEnd: true, attendanceThreshold: true, lateCountsAsPresent: true, resultsFinalizedAt: true },
  });
  const where: Prisma.ApplicationWhereInput = {
    eventId,
    ...(filter.category ? { category: filter.category } : {}),
    ...(filter.classYear ? { classYear: filter.classYear } : {}),
    ...(filter.facultyId ? { facultyId: filter.facultyId } : {}),
  };
  const apps = await db.application.findMany({
    where,
    select: { userId: true, studentNo: true, status: true, category: true, classYear: true, gpa: true, createdAt: true, studentVerified: true, faculty: { select: { id: true, name: true } }, department: { select: { name: true } } },
  });
  // Tekrar başvuru: aynı kişi (hesap ya da öğrenci numarası) DAHA ÖNCEKİ bir etkinliğe de başvurmuş mu?
  const earlier = apps.length
    ? await db.application.findMany({
        where: { eventId: { not: eventId }, event: { applicationStart: { lt: event.applicationStart } }, OR: [{ userId: { in: apps.map((a) => a.userId) } }, { studentNo: { in: apps.map((a) => a.studentNo) } }] },
        select: { userId: true, studentNo: true, status: true },
      })
    : [];
  const seen = (a: { userId: string; studentNo: string }, onlyRejected: boolean) => earlier.some((e) => (e.userId === a.userId || e.studentNo === a.studentNo) && (!onlyRejected || e.status === "REJECTED"));
  const accepted = apps.filter((a) => a.status === "ACCEPTED" || a.status === "CONFIRMED").length;
  const rejected = apps.filter((a) => a.status === "REJECTED").length;
  const decided = apps.filter((a) => !["SUBMITTED", "UNDER_REVIEW"].includes(a.status)).length;

  const [attendance, earnings, teams, jurors, evaluations, results, budget, faculties] = await Promise.all([
    attendanceStats(eventId, event.attendanceThreshold, event.lateCountsAsPresent, now),
    db.earning.findMany({ where: { training: { eventId } }, select: { userId: true, role: true, minutes: true, amount: true, status: true, user: { select: { firstName: true, lastName: true } } } }),
    db.team.findMany({ where: { eventId }, orderBy: { name: "asc" }, select: { name: true, _count: { select: { members: true, tasks: true, devlogs: true } }, game: { select: { title: true, status: true, finalSubmissionId: true, _count: { select: { submissions: true } } } } } }),
    db.eventMember.findMany({ where: { eventId, role: "JURY" }, select: { userId: true, user: { select: { firstName: true, lastName: true } } } }),
    db.juryEvaluation.findMany({ where: { eventId }, select: { jurorId: true, status: true } }),
    db.gameResult.findMany({ where: { eventId }, orderBy: { rank: "asc" }, select: { rank: true, finalScore: true, jurorCount: true, voteCount: true, game: { select: { title: true, team: { select: { name: true } } } } } }),
    budgetSummary(eventId),
    db.faculty.findMany({ where: { applications: { some: { eventId } } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  const byPerson = new Map<string, { name: string; role: string; minutes: number; amount: number; paid: number; pending: number }>();
  for (const e of earnings) {
    const key = `${e.userId}:${e.role}`;
    const row = byPerson.get(key) ?? { name: `${e.user.firstName} ${e.user.lastName}`, role: ROLE[e.role], minutes: 0, amount: 0, paid: 0, pending: 0 };
    row.minutes += e.minutes;
    row.amount += Number(e.amount);
    if (e.status === "PAID") row.paid += Number(e.amount);
    if (e.status === "PENDING") row.pending += Number(e.amount);
    byPerson.set(key, row);
  }
  const judgeable = teams.filter((t) => t.game?.finalSubmissionId).length;

  return {
    event, filter, faculties, generatedAt: now,
    applications: {
      total: apps.length, accepted, rejected, decided, pending: apps.length - decided,
      confirmed: apps.filter((a) => a.status === "CONFIRMED").length,
      waitlisted: apps.filter((a) => a.status === "WAITLISTED").length,
      verified: apps.filter((a) => a.studentVerified).length,
      acceptanceRate: percent(accepted, apps.length),
      averageGpa: apps.length ? Math.round((apps.reduce((s, a) => s + Number(a.gpa), 0) / apps.length) * 100) / 100 : 0,
      byStatus: countBy(apps, (a) => STATUS_META[a.status].label),
      byFaculty: countBy(apps, (a) => a.faculty.name),
      byDepartment: countBy(apps, (a) => a.department.name),
      byClass: [1, 2, 3, 4, 5, 6].map((y) => ({ label: `${y}. sınıf`, value: apps.filter((a) => a.classYear === y).length })).filter((r) => r.value > 0),
      byCategory: (["PROGRAMMER", "DESIGNER"] as const).map((c) => ({ label: CATEGORY[c], value: apps.filter((a) => a.category === c).length, accepted: apps.filter((a) => a.category === c && (a.status === "ACCEPTED" || a.status === "CONFIRMED")).length, quota: c === "PROGRAMMER" ? event.quotaProgrammer : event.quotaDesigner })),
      repeat: { again: apps.filter((a) => seen(a, false)).length, previouslyRejected: apps.filter((a) => seen(a, true)).length, first: apps.filter((a) => !seen(a, false)).length },
      // Aralık: başvuru döneminin başından (ya da daha erken girilmiş ilk başvurudan) bugüne/dönem sonuna; en çok son 60 gün.
      daily: (() => {
        const end = new Date(Math.min(event.applicationEnd.getTime(), now.getTime()));
        const first = apps.reduce((m, a) => Math.min(m, a.createdAt.getTime()), event.applicationStart.getTime());
        return dailySeries(apps.map((a) => a.createdAt), new Date(Math.max(first, end.getTime() - 60 * 86_400_000)), end);
      })(),
    },
    attendance,
    earnings: {
      total: earnings.reduce((s, e) => s + Number(e.amount), 0),
      byStatus: (["PENDING", "APPROVED", "PAID"] as const).map((st) => ({ label: EARNING[st], value: earnings.filter((e) => e.status === st).reduce((s, e) => s + Number(e.amount), 0) })),
      perPerson: [...byPerson.values()].sort((a, b) => b.amount - a.amount).map((p) => ({ ...p, hours: hours(p.minutes) })),
    },
    teams: {
      total: teams.length, withGame: teams.filter((t) => t.game).length, submitted: judgeable,
      published: teams.filter((t) => t.game?.status === "PUBLISHED").length,
      list: teams.map((t) => ({ team: t.name, members: t._count.members, tasks: t._count.tasks, devlogs: t._count.devlogs, game: t.game?.title ?? "—", versions: t.game?._count.submissions ?? 0, status: !t.game ? "Oyun kaydı yok" : t.game.status === "PUBLISHED" ? "Yayında" : t.game.finalSubmissionId ? "Teslim edildi" : "Taslak" })),
    },
    jury: {
      games: judgeable,
      expected: judgeable * jurors.length,
      approved: evaluations.filter((e) => e.status === "SUBMITTED").length,
      jurors: jurors.map((j) => ({ name: `${j.user.firstName} ${j.user.lastName}`, approved: evaluations.filter((e) => e.jurorId === j.userId && e.status === "SUBMITTED").length, draft: evaluations.filter((e) => e.jurorId === j.userId && e.status === "DRAFT").length, total: judgeable })),
    },
    results: { finalized: !!event.resultsFinalizedAt, rows: results.map((r) => ({ rank: r.rank, game: r.game.title, team: r.game.team.name, score: Number(r.finalScore), jurors: r.jurorCount, votes: r.voteCount })) },
    budget,
  };
}
export type EventReport = Awaited<ReturnType<typeof getEventReport>>;

/** Yıllar arası karşılaştırma: kullanıcının organizatörü olduğu (yönetici için tüm) etkinlikler, eskiden yeniye. */
export async function getYearComparison(user: CurrentUser, now = new Date()) {
  const allowed = organizedEventIds(user);
  if (allowed !== "ALL" && allowed.length === 0) throw new ForbiddenError();
  const events = await db.event.findMany({
    where: allowed === "ALL" ? { status: { not: "DRAFT" } } : { id: { in: allowed }, status: { not: "DRAFT" } },
    orderBy: [{ year: "asc" }, { applicationStart: "asc" }],
    select: { id: true, name: true, year: true, attendanceThreshold: true, lateCountsAsPresent: true, quotaProgrammer: true, quotaDesigner: true },
  });
  const rows = [];
  for (const e of events) {
    const [apps, teams, games, att, budget] = await Promise.all([
      db.application.groupBy({ by: ["status"], where: { eventId: e.id }, _count: true }),
      db.team.count({ where: { eventId: e.id } }),
      db.game.count({ where: { eventId: e.id, status: "PUBLISHED" } }),
      attendanceStats(e.id, e.attendanceThreshold, e.lateCountsAsPresent, now),
      budgetSummary(e.id),
    ]);
    const n = (...st: string[]) => apps.filter((a) => st.includes(a.status)).reduce((s, a) => s + a._count, 0);
    const total = apps.reduce((s, a) => s + a._count, 0);
    rows.push({
      id: e.id, name: e.name, year: e.year, label: e.name.replace(/^BAÜN\s+/i, ""),
      applications: total, accepted: n("ACCEPTED", "CONFIRMED"), participants: n("CONFIRMED"), quota: e.quotaProgrammer + e.quotaDesigner,
      acceptanceRate: percent(n("ACCEPTED", "CONFIRMED"), total), teams, games,
      attendance: att.people.length ? att.average : 0, trainingHours: att.hours.planned,
      income: budget.income.actual, expense: budget.expense.actual, balance: budget.balance.actual,
    });
  }
  return rows;
}

// ─────────────────────────── Dışa aktarım tabloları ───────────────────────────

export const REPORT_KEYS = ["basvuru", "devam", "egitim", "hakedis", "teslim", "juri", "sonuc", "maliyet", "tam"] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];
export const REPORT_TITLES: Record<ReportKey | "karsilastirma", string> = {
  basvuru: "Başvuru raporu", devam: "Devam raporu", egitim: "Eğitim saati raporu", hakedis: "Eğitmen hakediş raporu", teslim: "Takım teslim raporu",
  juri: "Jüri ilerleme raporu", sonuc: "Sonuç raporu", maliyet: "Etkinlik maliyet raporu", tam: "Etkinlik raporu (tümü)", karsilastirma: "Yıllar arası karşılaştırma",
};

const counts = (name: string, head: string, rows: { label: string; value: number }[]): Sheet => ({ name, columns: [head, "Sayı"], rows: rows.map((r) => [r.label, r.value]) });

/** Raporun tabloları (Excel'de her biri ayrı sayfa; PDF ve CSV'de alt alta). */
export function reportSheets(r: EventReport, key: ReportKey): Sheet[] {
  const a = r.applications;
  const parts: Record<Exclude<ReportKey, "tam">, Sheet[]> = {
    basvuru: [
      { name: "Başvuru özeti", columns: ["Gösterge", "Değer"], rows: [
        ["Toplam başvuru", a.total], ["Kabul edilen (onay bekleyen + onaylayan)", a.accepted], ["Katılımını onaylayan", a.confirmed], ["Kabul edilmeyen", a.rejected],
        ["Yedek listede", a.waitlisted], ["Karar bekleyen", a.pending], ["Kabul oranı (%)", a.acceptanceRate], ["Ortalama GNO", a.averageGpa],
        ["Öğrenciliği doğrulanan", a.verified], ["İlk kez başvuran", a.repeat.first], ["Tekrar başvuran", a.repeat.again], ["Önceki yıllarda reddedilmiş", a.repeat.previouslyRejected],
      ] },
      counts("Durum", "Durum", a.byStatus), counts("Fakülte", "Fakülte / yüksekokul", a.byFaculty), counts("Bölüm", "Bölüm", a.byDepartment), counts("Sınıf", "Sınıf", a.byClass),
      { name: "Kategori", columns: ["Kategori", "Başvuru", "Kabul", "Kontenjan"], rows: a.byCategory.map((c) => [c.label, c.value, c.accepted, c.quota]) },
      counts("Günlük başvuru", "Gün", a.daily),
    ],
    devam: [
      { name: "Devam özeti", columns: ["Gösterge", "Değer"], rows: [["Tamamlanan eğitim", r.attendance.sessions], ["Planlanan eğitim", r.attendance.planned], ["Devam koşulu (%)", r.attendance.threshold], ["Ortalama devam oranı (%)", r.attendance.average], ["Koşulun altındaki katılımcı", r.attendance.below]] },
      { name: "Katılımcı devamı", columns: ["Katılımcı", "Oran (%)", "Katıldı", "Geç", "Mazeretli", "Devamsız", "Koşul"], rows: r.attendance.people.map((p) => [p.name, p.rate, p.present, p.late, p.excused, p.absent, p.ok ? "Karşılıyor" : "Altında"]) },
      { name: "Eğitim bazında yoklama", columns: ["Eğitim", "Katıldı", "Geç", "Mazeretli", "Devamsız"], rows: r.attendance.perTraining.map((t) => [t.label, t.present, t.late, t.excused, t.absent]) },
    ],
    egitim: [
      { name: "Eğitim saatleri", columns: ["Eğitim", "Planlanan (saat)", "Onaylanan (saat)", "Süre onayı"], rows: [...r.attendance.hours.perTraining.map((t) => [t.label, t.planned, t.actual, t.approved ? "Onaylandı" : "Bekliyor"]), ["TOPLAM", r.attendance.hours.planned, r.attendance.hours.actual, ""]] },
    ],
    hakedis: [
      { name: "Hakediş (kişi)", columns: ["Kişi", "Görev", "Süre (saat)", "Hakediş (TL)", "Ödenen (TL)", "Onay bekleyen (TL)"], rows: r.earnings.perPerson.map((p) => [p.name, p.role, p.hours, p.amount, p.paid, p.pending]) },
      { name: "Hakediş (durum)", columns: ["Durum", "Tutar (TL)"], rows: [...r.earnings.byStatus.map((s) => [s.label, s.value]), ["TOPLAM", r.earnings.total]] },
    ],
    teslim: [
      { name: "Takım teslimleri", columns: ["Takım", "Üye", "Oyun", "Teslim sürümü", "Görev", "Devlog", "Durum"], rows: r.teams.list.map((t) => [t.team, t.members, t.game, t.versions, t.tasks, t.devlogs, t.status]) },
    ],
    juri: [
      { name: "Jüri ilerlemesi", columns: ["Jüri üyesi", "Onaylanan", "Taslak", "Değerlendirilecek oyun", "Tamamlanma (%)"], rows: r.jury.jurors.map((j) => [j.name, j.approved, j.draft, j.total, percent(j.approved, j.total)]) },
    ],
    sonuc: [
      { name: "Sonuçlar", columns: ["Sıra", "Oyun", "Takım", "Jüri puanı", "Jüri sayısı", "Halk oyu"], rows: r.results.rows.map((x) => [x.rank, x.game, x.team, x.score, x.jurors, x.votes]) },
    ],
    maliyet: [
      { name: "Bütçe özeti", columns: ["Kalem", "Tür", "Planlanan (TL)", "Gerçekleşen (TL)", "Kaynak"], rows: [
        ...r.budget.lines.map((l) => [l.name, l.kind === "INCOME" ? "Gelir" : "Gider", l.planned, l.actual, l.auto ? "Otomatik" : "Elle giriş"]),
        ["TOPLAM GELİR", "", r.budget.income.planned, r.budget.income.actual, ""], ["TOPLAM GİDER", "", r.budget.expense.planned, r.budget.expense.actual, ""],
        ["KASA (GELİR − GİDER)", "", r.budget.balance.planned, r.budget.balance.actual, ""], ["Ayni destek (kasaya katılmaz)", "", "", r.budget.inKind, ""],
      ] },
    ],
  };
  if (key !== "tam") return parts[key];
  return (Object.keys(parts) as Exclude<ReportKey, "tam">[]).flatMap((k) => parts[k]);
}

export function comparisonSheet(rows: Awaited<ReturnType<typeof getYearComparison>>): Sheet {
  return {
    name: "Karşılaştırma",
    columns: ["Etkinlik", "Yıl", "Başvuru", "Kabul", "Katılımcı", "Kontenjan", "Kabul oranı (%)", "Takım", "Yayınlanan oyun", "Ort. devam (%)", "Eğitim (saat)", "Gelir (TL)", "Gider (TL)", "Kasa (TL)"],
    rows: rows.map((r) => [r.name, r.year, r.applications, r.accepted, r.participants, r.quota, r.acceptanceRate, r.teams, r.games, r.attendance, r.trainingHours, r.income, r.expense, r.balance]),
  };
}
