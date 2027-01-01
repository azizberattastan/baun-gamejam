import "server-only";
import { db } from "@/lib/db";
import { organizedEventIds } from "@/lib/auth/authz";
import type { CurrentUser } from "@/lib/auth/session";
import { fmtDate } from "@/lib/event-phase";
import { activeTodos, questSummary, type Quest, type Todo } from "@/lib/quest-rules";
import { attendanceRate, type AttStatus } from "@/lib/training-rules";

/**
 * Panel ana sayfası: kullanıcının görev günlüğü ve (rolüne göre) bekleyen işleri.
 * Her sorgu oturumdaki kullanıcıya ya da onun yetkili olduğu etkinliklere göre süzülür.
 */

/** Katılımcı yolculuğu: hesap → başvuru → kabul → kamp → takım → oyun → belge. */
export async function getQuestLog(user: CurrentUser, now = new Date()) {
  const [profile, apps] = await Promise.all([
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { phone: true, bio: true, github: true, portfolio: true } }),
    db.application.findMany({
      where: { userId: user.id }, orderBy: { createdAt: "desc" },
      select: { status: true, confirmDeadline: true, event: { select: { id: true, name: true, slug: true, status: true, creativeDeadline: true, jamEnd: true, attendanceThreshold: true, lateCountsAsPresent: true } } },
    }),
  ]);
  const quests: Quest[] = [
    { key: "verify", title: "E-postanı doğrula", xp: 20, done: !!user.emailVerifiedAt, href: "/panel", detail: user.emailVerifiedAt ? "Doğrulandı" : "Gelen kutundaki bağlantıya tıkla", urgent: !user.emailVerifiedAt },
    { key: "profile", title: "Profilini tamamla", xp: 20, done: !!profile.phone && !!(profile.bio || profile.github || profile.portfolio), href: "/panel/hesap", detail: "Telefon ve kısa tanıtım ya da bağlantı ekle" },
  ];
  // Ekip üyeleri (organizatör, eğitmen, jüri) başvuru yapmaz; onlara "başvur" görevi gösterilmez.
  const staff = user.isSystemAdmin || user.memberships.some((m) => m.role !== "PARTICIPANT");
  if (apps.length > 0 || !staff) {
    quests.push({ key: "apply", title: "Bir etkinliğe başvur", xp: 40, done: apps.length > 0, href: "/etkinlikler", detail: apps.length ? `${apps.length} başvuru` : "Başvurusu açık etkinliklere bak" });
  }
  if (staff) {
    const roles = new Set(user.memberships.filter((m) => m.role !== "PARTICIPANT").map((m) => m.eventId));
    quests.push({ key: "crew", title: "Etkinlik ekibine katıl", xp: 60, done: roles.size > 0 || user.isSystemAdmin, detail: user.isSystemAdmin ? "Sistem yöneticisi" : `${roles.size} etkinlikte görevlisin` });
  }

  const accepted = apps.find((a) => a.status === "ACCEPTED");
  if (accepted) {
    quests.push({ key: "confirm", title: `${accepted.event.name}: katılımını onayla`, xp: 40, done: false, href: "/panel", urgent: true, detail: accepted.confirmDeadline ? `Son tarih ${fmtDate(accepted.confirmDeadline, true)}` : undefined });
  }
  // En güncel katılımcılık (onaylanmış başvuru): kamp ve jam görevleri bu etkinlik için
  const joined = apps.find((a) => a.status === "CONFIRMED");
  if (joined) {
    const e = joined.event;
    const [fields, inputs, trainings, membership, certificate] = await Promise.all([
      db.creativeField.count({ where: { eventId: e.id } }),
      db.creativeInput.count({ where: { userId: user.id, field: { eventId: e.id } } }),
      db.training.findMany({ where: { eventId: e.id }, select: { startsAt: true, attendance: { where: { userId: user.id }, select: { status: true } } } }),
      db.teamMember.findFirst({ where: { eventId: e.id, userId: user.id }, select: { team: { select: { id: true, name: true, game: { select: { finalSubmissionId: true, status: true } } } } } }),
      db.certificate.count({ where: { eventId: e.id, userId: user.id, revokedAt: null } }),
    ]);
    quests.push({ key: "confirmed", title: `${e.name}: katılımın onaylandı`, xp: 40, done: true, detail: "Kadrodasın" });
    if (fields > 0) {
      quests.push({ key: "creative", title: "Yaratıcı girdilerini gönder", xp: 30, done: inputs >= fields, progress: inputs / fields, href: "/panel/yaratici-girdiler", detail: `${inputs} / ${fields} girdi${e.creativeDeadline ? ` · son ${fmtDate(e.creativeDeadline, true)}` : ""}`, urgent: inputs < fields && !!e.creativeDeadline && e.creativeDeadline > now && e.creativeDeadline.getTime() - now.getTime() < 3 * 86_400_000 });
    }
    if (trainings.length > 0) {
      const held = trainings.filter((t) => t.startsAt <= now || t.attendance.length > 0);
      const statuses = held.flatMap((t) => t.attendance.map((a) => a.status as AttStatus));
      const rate = attendanceRate(held.length, statuses, e.lateCountsAsPresent);
      const attended = statuses.filter((s) => s === "PRESENT" || s === "LATE").length;
      const finished = held.length === trainings.length;
      quests.push({ key: "training", title: "Eğitim kampını tamamla", xp: 60, done: finished && rate >= e.attendanceThreshold, progress: trainings.length ? attended / trainings.length : 0, href: "/panel/egitimler", detail: `${attended} / ${trainings.length} eğitim · devam %${rate} (gereken %${e.attendanceThreshold})`, urgent: held.length > 0 && rate < e.attendanceThreshold });
    }
    quests.push({ key: "team", title: "Takımına katıl", xp: 30, done: !!membership, href: membership ? `/panel/takimlar/${membership.team.id}` : "/panel/takimlar", detail: membership ? membership.team.name : "Takımlar açıklanınca burada görünecek" });
    const submitted = !!membership?.team.game?.finalSubmissionId;
    quests.push({ key: "submit", title: "Oyununu teslim et", xp: 80, done: submitted, href: membership ? `/panel/takimlar/${membership.team.id}/oyun` : undefined, detail: submitted ? "Teslim edildi" : e.jamEnd ? `Teslim bitişi ${fmtDate(e.jamEnd, true)}` : "Yarışma başlayınca açılır", urgent: !submitted && !!membership && !!e.jamEnd && e.jamEnd > now && e.jamEnd.getTime() - now.getTime() < 86_400_000 });
    quests.push({ key: "certificate", title: "Belgeni al", xp: 40, done: certificate > 0, href: "/panel/belgeler", detail: certificate ? `${certificate} belge` : "Etkinlik tamamlanınca verilir" });
  }
  return { quests, summary: questSummary(quests) };
}

/** Role göre bekleyen işler: organizatör, eğitmen ve jüri. Yalnızca sayısı sıfırdan büyük olanlar döner. */
export async function getTodos(user: CurrentUser, now = new Date()): Promise<Todo[]> {
  const todos: Todo[] = [];
  const org = organizedEventIds(user);
  const orgWhere = org === "ALL" ? { status: { not: "ARCHIVED" as const } } : org.length ? { id: { in: org }, status: { not: "ARCHIVED" as const } } : null;
  if (orgWhere) {
    const ev = { event: orgWhere };
    const [review, awaiting, durations, payments, support, reports, publish, failedMail] = await Promise.all([
      db.application.count({ where: { ...ev, status: { in: ["SUBMITTED", "UNDER_REVIEW"] } } }),
      db.application.count({ where: { ...ev, status: "ACCEPTED" } }),
      db.training.count({ where: { ...ev, actualMinutes: { not: null }, durationApprovedAt: null } }),
      db.earning.count({ where: { training: ev, status: { in: ["PENDING", "APPROVED"] } } }),
      db.supportRequest.count({ where: { ...ev, status: { not: "RESOLVED" } } }),
      db.mediaReport.count({ where: { ...ev, status: "OPEN" } }),
      db.game.count({ where: { ...ev, status: "SUBMITTED" } }),
      db.emailOutbox.count({ where: { status: "FAILED", ...(org === "ALL" ? {} : { eventId: { in: org } }) } }),
    ]);
    todos.push(
      { key: "review", label: "Karar bekleyen başvuru", count: review, href: "/panel/secim", tone: "primary" },
      { key: "awaiting", label: "Katılım onayı beklenen aday", count: awaiting, href: "/panel/secim", tone: "primary" },
      { key: "durations", label: "Onay bekleyen eğitim süresi", count: durations, href: "/panel/egitimler", tone: "warning" },
      { key: "payments", label: "Ödenmemiş hakediş", count: payments, href: "/panel/hakedis", tone: "primary" },
      { key: "support", label: "Açık destek talebi", count: support, href: "/panel/destek", tone: "warning" },
      { key: "reports", label: "İncelenmemiş içerik bildirimi", count: reports, href: "/panel/medya", tone: "danger" },
      { key: "publish", label: "Yayın onayı bekleyen oyun", count: publish, href: "/panel/jam", tone: "primary" },
      { key: "mail", label: "Gönderilemeyen e-posta", count: failedMail, href: "/panel/sablonlar", tone: "danger" },
    );
    const myTasks = await db.orgTask.findMany({ where: { assigneeId: user.id, status: { not: "DONE" }, ...ev }, select: { dueAt: true, eventId: true } });
    const late = myTasks.filter((t) => t.dueAt && t.dueAt < now).length;
    todos.push({ key: "tasks-late", label: "Geciken organizasyon görevin", count: late, href: "/panel/butce?sekme=gorevler", tone: "danger" });
    todos.push({ key: "tasks", label: "Sana atanmış açık görev", count: myTasks.length - late, href: "/panel/butce?sekme=gorevler", tone: "primary" });
  }
  const trainerEvents = [...new Set(user.memberships.filter((m) => m.role === "INSTRUCTOR" || m.role === "ASSISTANT_INSTRUCTOR").map((m) => m.eventId))];
  if (trainerEvents.length) {
    const mine = { instructors: { some: { userId: user.id } } };
    const [toReport, questions, support] = await Promise.all([
      db.training.count({ where: { ...mine, startsAt: { lt: now }, actualMinutes: null, event: { status: "PUBLISHED" } } }),
      db.trainingQuestion.count({ where: { answer: null, training: { ...mine, event: { status: "PUBLISHED" } } } }),
      db.supportRequest.count({ where: { eventId: { in: trainerEvents }, status: "OPEN", event: { status: "PUBLISHED" } } }),
    ]);
    todos.push(
      { key: "report-duration", label: "Süresini bildirmediğin eğitim", count: toReport, href: "/panel/egitimler", tone: "warning" },
      { key: "questions", label: "Cevap bekleyen katılımcı sorusu", count: questions, href: "/panel/egitimler", tone: "primary" },
      ...(orgWhere ? [] : [{ key: "support-open", label: "Üstlenilmemiş destek talebi", count: support, href: "/panel/destek", tone: "warning" as const }]),
    );
  }
  const juryEvents = [...new Set(user.memberships.filter((m) => m.role === "JURY").map((m) => m.eventId))];
  if (juryEvents.length) {
    const [games, approved] = await Promise.all([
      db.game.count({ where: { eventId: { in: juryEvents }, finalSubmissionId: { not: null }, event: { status: "PUBLISHED", resultsFinalizedAt: null } } }),
      db.juryEvaluation.count({ where: { jurorId: user.id, status: "SUBMITTED", eventId: { in: juryEvents }, event: { status: "PUBLISHED", resultsFinalizedAt: null } } }),
    ]);
    todos.push({ key: "jury", label: "Değerlendirmeni bekleyen oyun", count: Math.max(0, games - approved), href: "/panel/juri", tone: "warning" });
  }
  return activeTodos(todos);
}
