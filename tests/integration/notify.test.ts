/**
 * Duyurular, uygulama içi bildirimler, e-posta şablonları ve otomatik hatırlatmalar — gerçek veritabanında.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as cronTick } from "@/app/api/cron/tick/route";
import { reminderKey } from "@/lib/notify-rules";
import {
  deleteAnnouncement, dispatchAnnouncement, dispatchDueAnnouncements, listForOrganizer, listForViewer, publicAnnouncements, saveAnnouncement,
  type AnnouncementInput,
} from "@/server/services/announcements";
import { GLOBAL_SCOPE, getOutbox, listTemplates, resetTemplate, retryOutbox, saveTemplate, sendMail } from "@/server/services/mailer";
import { listNotifications, markAllRead, markRead, notify, unreadSummary } from "@/server/services/notifications";
import { announceResults, getReminderSettings, runReminders, saveReminderSettings, type ReminderSetting } from "@/server/services/reminders";
import { decide } from "@/server/services/selection";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("nt");
const HOUR = 3_600_000;
let eventId = "";
let otherEventId = "";
const id: Record<string, string> = {};
const ann: Record<string, string> = {};
let appId = "";

const draft = (over: Partial<AnnouncementInput> = {}): AnnouncementInput => ({
  title: "Açılış töreni", body: "Açılış töreni Cuma 18:00'de konferans salonunda yapılacak.", audience: [], isPublic: false, sendEmail: false, pinned: false, mode: "now", publishAt: null, ...over,
});
const notifs = (userKey: string, where: object = {}) => db.notification.findMany({ where: { userId: id[userKey], eventId, ...where }, orderBy: { createdAt: "asc" } });
const recipients = async (announcementId: string) => (await db.notification.findMany({ where: { announcementId }, select: { userId: true } })).map((n) => n.userId).sort();
const ids = (...keys: string[]) => keys.map((k) => id[k]).sort();
const outbox = (template: string) => db.emailOutbox.findMany({ where: { eventId, template }, orderBy: { createdAt: "asc" } });
const setRules = async (over: Partial<Record<ReminderSetting["kind"], Partial<ReminderSetting>>>) => {
  const current = await getReminderSettings(eventId);
  await saveReminderSettings(await f.as(id.org), eventId, current.map((r) => ({ ...r, enabled: false, ...over[r.kind] })), IP);
};

beforeAll(async () => {
  eventId = await f.event("duyuru", {
    applicationStart: new Date(Date.now() - 10 * DAY), applicationEnd: new Date(Date.now() + 30 * DAY),
    jamStart: new Date(Date.now() - DAY), jamEnd: new Date(Date.now() + 3 * HOUR), resultsAt: new Date(Date.now() + 2 * DAY),
  });
  otherEventId = await f.event("baska");
  for (const k of ["org", "otherOrg", "jury", "trainer", "outsider"]) id[k] = await f.user(k);
  id.admin = await f.user("admin", { isSystemAdmin: true });
  await f.member(eventId, id.org, "ORGANIZER");
  await f.member(otherEventId, id.otherOrg, "ORGANIZER");
  await f.member(eventId, id.jury, "JURY");
  await f.member(eventId, id.trainer, "INSTRUCTOR");
  id.p1 = await f.participant(eventId, "p1", "PROGRAMMER");
  id.p2 = await f.participant(eventId, "p2", "DESIGNER");
  id.applicant = await f.user("applicant");
  appId = await f.application(eventId, id.applicant);
  id.team = (await db.team.create({ data: { eventId, name: "Bildirim Takımı", members: { create: [{ eventId, userId: id.p1, category: "PROGRAMMER" }, { eventId, userId: id.p2, category: "DESIGNER" }] } } })).id;
});

afterAll(async () => {
  await db.emailTemplate.deleteMany({ where: { scope: { in: [eventId, otherEventId] } } });
  await db.emailOutbox.deleteMany({ where: { eventId: { in: [eventId, otherEventId] } } });
  await db.game.deleteMany({ where: { eventId } });
  await f.cleanup();
});

describe("duyuru yayınlama ve rol bazlı görünürlük", () => {
  it("yalnızca etkinliğin organizatörü duyuru yayınlar", async () => {
    for (const k of ["jury", "p1", "outsider", "otherOrg"]) await expect(saveAnnouncement(await f.as(id[k]), eventId, draft(), IP), k).rejects.toThrow(/yetkiniz yok/);
    await expect(saveAnnouncement(await f.as(id.org), eventId, draft({ audience: ["JURY", "HERKES"] }), IP)).rejects.toThrow(/Geçersiz hedef kitle/);
    expect(await db.announcement.count({ where: { eventId } })).toBe(0);
  });
  it("role yazılan duyuru yalnızca o role bildirilir ve yalnızca o rol okuyabilir", async () => {
    const r = await saveAnnouncement(await f.as(id.org), eventId, draft({ title: "Jüri toplantısı", body: "Jüri toplantısı yarın 10:00'da, değerlendirme ölçütleri konuşulacak.", audience: ["JURY"] }), IP);
    ann.jury = r.id;
    expect(r).toMatchObject({ dispatched: 1, state: "published" });
    expect(await recipients(ann.jury)).toEqual(ids("jury"));
    expect((await listForViewer(await f.as(id.jury))).map((a) => a.title)).toEqual(["Jüri toplantısı"]);
    for (const k of ["p1", "trainer", "applicant", "outsider"]) expect((await listForViewer(await f.as(id[k]))).map((a) => a.title), k).toEqual([]);
  });
  it("hedef kitle boşsa etkinlikle ilişkili herkese gider; ilişkisi olmayana gitmez", async () => {
    ann.all = (await saveAnnouncement(await f.as(id.org), eventId, draft({ sendEmail: true }), IP)).id;
    expect(await recipients(ann.all)).toEqual(ids("jury", "trainer", "p1", "p2", "applicant")); // yazarın kendisi hariç
    expect(await listForViewer(await f.as(id.outsider))).toEqual([]);
    expect((await listForViewer(await f.as(id.p1))).map((a) => a.title)).toEqual(["Açılış töreni"]);
  });
  it("e-postayla gönder seçiliyse hedef kitleye şablonlu e-posta kuyruğa yazılır", async () => {
    const mails = await outbox("announcement");
    expect(mails).toHaveLength(5);
    expect(mails.every((m) => m.subject === "Test duyuru: Açılış töreni")).toBe(true);
    expect(mails[0].body).toContain("Açılış töreni Cuma 18:00'de konferans salonunda yapılacak.");
    expect(mails.map((m) => m.to).some((to) => to.includes(".outsider@"))).toBe(false);
  });
  it("başvuru sahiplerine yazılan duyuru katılımcıya dönüşmüş kişilere gitmez", async () => {
    ann.applicants = (await saveAnnouncement(await f.as(id.org), eventId, draft({ title: "Başvuru sonuçları", body: "Başvuru sonuçları hafta sonuna kadar açıklanacak.", audience: ["APPLICANT"] }), IP)).id;
    expect(await recipients(ann.applicants)).toEqual(ids("applicant"));
    expect((await listForViewer(await f.as(id.p1))).map((a) => a.title)).not.toContain("Başvuru sonuçları");
  });
  it("herkese açık işaretlenmeyen duyuru etkinlik sayfasında görünmez", async () => {
    expect(await publicAnnouncements(eventId)).toEqual([]);
    await saveAnnouncement(await f.as(id.org), eventId, draft({ id: ann.all, isPublic: true, pinned: true }), IP);
    const pub = await publicAnnouncements(eventId);
    expect(pub.map((a) => a.title)).toEqual(["Açılış töreni"]);
    expect(Object.keys(pub[0]).sort()).toEqual(["body", "id", "pinned", "publishAt", "title"]); // yazar, hedef kitle vb. dönmez
  });
});

describe("planlanmış yayın", () => {
  const later = new Date(Date.now() + 2 * HOUR);
  it("geçmişe planlama reddedilir", async () => {
    await expect(saveAnnouncement(await f.as(id.org), eventId, draft({ mode: "schedule", publishAt: new Date(Date.now() - HOUR) }), IP)).rejects.toThrow(/gelecekte/);
    await expect(saveAnnouncement(await f.as(id.org), eventId, draft({ mode: "schedule", publishAt: null }), IP)).rejects.toThrow(/tarih ve saat/);
  });
  it("planlanan duyuru zamanı gelmeden kimseye görünmez, bildirilmez", async () => {
    const r = await saveAnnouncement(await f.as(id.org), eventId, draft({ title: "Tema ipucu", body: "Tema ile ilgili küçük bir ipucu: bu yıl ses önemli.", audience: ["PARTICIPANT"], isPublic: true, mode: "schedule", publishAt: later }), IP);
    ann.scheduled = r.id;
    expect(r).toMatchObject({ dispatched: 0, state: "scheduled" });
    expect(await recipients(ann.scheduled)).toEqual([]);
    expect((await listForViewer(await f.as(id.p1))).map((a) => a.title)).not.toContain("Tema ipucu");
    expect((await publicAnnouncements(eventId)).map((a) => a.title)).not.toContain("Tema ipucu");
    expect(await dispatchDueAnnouncements(new Date(), eventId)).toEqual({ announcements: 0, notifications: 0 });
    expect(await dispatchAnnouncement(ann.scheduled)).toBe(0); // doğrudan çağrı da zamanı beklemek zorunda
  });
  it("taslak hiçbir zaman dağıtılmaz", async () => {
    ann.draft = (await saveAnnouncement(await f.as(id.org), eventId, draft({ title: "Taslak not", mode: "draft" }), IP)).id;
    await dispatchDueAnnouncements(new Date(Date.now() + 365 * DAY), eventId);
    expect(await recipients(ann.draft)).toEqual([]);
    expect((await listForViewer(await f.as(id.p1), new Date(Date.now() + 365 * DAY))).map((a) => a.title)).not.toContain("Taslak not");
    await db.announcement.update({ where: { id: ann.scheduled }, data: { dispatchedAt: null } }); // üstteki çağrı planlı duyuruyu dağıttı; sonraki test için geri al
    await db.notification.deleteMany({ where: { announcementId: ann.scheduled } });
  });
  it("zamanı gelince bir kez dağıtılır; görev tekrar ya da eş zamanlı çalışsa da mükerrer bildirim oluşmaz", async () => {
    const due = new Date(later.getTime() + 1000);
    const runs = await Promise.all([dispatchAnnouncement(ann.scheduled, due), dispatchAnnouncement(ann.scheduled, due), dispatchDueAnnouncements(due, eventId)]);
    expect((runs[0] as number) + (runs[1] as number) + (runs[2] as { notifications: number }).notifications).toBe(2);
    expect(await recipients(ann.scheduled)).toEqual(ids("p1", "p2"));
    expect(await dispatchDueAnnouncements(due, eventId)).toEqual({ announcements: 0, notifications: 0 });
    expect(await recipients(ann.scheduled)).toHaveLength(2);
    expect((await listForViewer(await f.as(id.p1), due)).map((a) => a.title)).toContain("Tema ipucu");
    expect((await publicAnnouncements(eventId, due)).map((a) => a.title)).toContain("Tema ipucu");
  });
  it("dağıtılmış duyuruda metin düzeltilir ama hedef kitle geriye dönük değişmez", async () => {
    await saveAnnouncement(await f.as(id.org), eventId, draft({ id: ann.jury, title: "Jüri toplantısı (güncellendi)", body: "Toplantı 11:00'e alındı, yer aynı.", audience: ["PARTICIPANT"], mode: "now" }), IP);
    const a = await db.announcement.findUniqueOrThrow({ where: { id: ann.jury } });
    expect(a).toMatchObject({ title: "Jüri toplantısı (güncellendi)", audience: ["JURY"] });
    expect(await recipients(ann.jury)).toEqual(ids("jury"));
  });
  it("başka etkinliğin organizatörü duyuruyu düzenleyemez, silemez", async () => {
    const other = await f.as(id.otherOrg);
    await expect(saveAnnouncement(other, otherEventId, draft({ id: ann.jury, title: "Ele geçirildi" }), IP)).rejects.toThrow(/bulunamadı/);
    await expect(deleteAnnouncement(other, ann.jury, IP)).rejects.toThrow(/bulunamadı/);
    await expect(listForOrganizer(other, eventId)).rejects.toThrow(/yetkiniz yok/);
    expect((await db.announcement.findUniqueOrThrow({ where: { id: ann.jury } })).title).toBe("Jüri toplantısı (güncellendi)");
  });
});

describe("okunma durumu", () => {
  it("bildirim varsayılan olarak okunmamıştır; zil özeti sayıyı verir", async () => {
    const s = await unreadSummary(id.jury);
    expect(s.unread).toBe(2);
    expect(s.items.map((i) => i.title).sort()).toEqual(["Açılış töreni", "Jüri toplantısı"]); // bildirim, dağıtım anındaki başlığı taşır
  });
  it("kimse başkasının bildirimini okundu işaretleyemez (IDOR)", async () => {
    const [n] = await notifs("jury", { announcementId: ann.jury });
    expect(await markRead(await f.as(id.p1), n.id)).toBeNull();
    expect(await markRead(await f.as(id.org), n.id)).toBeNull();
    expect((await db.notification.findUniqueOrThrow({ where: { id: n.id } })).readAt).toBeNull();
  });
  it("sahibi okuyunca okundu olur; organizatör okunma sayısını görür", async () => {
    const [n] = await notifs("jury", { announcementId: ann.jury });
    expect(await markRead(await f.as(id.jury), n.id)).toEqual({ href: `/panel/duyurular?d=${ann.jury}` });
    expect((await db.notification.findUniqueOrThrow({ where: { id: n.id } })).readAt).not.toBeNull();
    expect((await unreadSummary(id.jury)).unread).toBe(1);
    const managed = await listForOrganizer(await f.as(id.org), eventId);
    expect(managed.find((a) => a.id === ann.jury)).toMatchObject({ recipients: 1, read: 1 });
    expect(managed.find((a) => a.id === ann.all)).toMatchObject({ recipients: 5, read: 0 });
    const mine = await listForViewer(await f.as(id.jury));
    expect(mine.find((a) => a.id === ann.jury)?.unread).toBe(false);
    expect(mine.find((a) => a.id === ann.all)?.unread).toBe(true);
  });
  it("tümünü okundu işaretle yalnızca kendi bildirimlerini etkiler", async () => {
    expect(await markAllRead(await f.as(id.p1))).toBe(2);
    expect((await unreadSummary(id.p1)).unread).toBe(0);
    expect((await unreadSummary(id.p2)).unread).toBe(2);
    const box = await listNotifications(await f.as(id.p2), { unreadOnly: true });
    expect(box).toMatchObject({ total: 2, unread: 2, page: 1, pages: 1 });
  });
  it("bildirim bağlantısı site dışına çıkamaz", async () => {
    await expect(notify({ userIds: [id.p1], kind: "test", title: "x", href: "https://kotu.example/oltalama" })).rejects.toThrow(/site içi/);
    await expect(notify({ userIds: [id.p1], kind: "test", title: "x", href: "//kotu.example" })).rejects.toThrow(/site içi/);
  });
  it("duyuru silinince bildirimleri de silinir", async () => {
    await expect(deleteAnnouncement(await f.as(id.jury), ann.applicants, IP)).rejects.toThrow(/bulunamadı/);
    await deleteAnnouncement(await f.as(id.org), ann.applicants, IP);
    expect(await db.notification.count({ where: { announcementId: ann.applicants } })).toBe(0);
  });
});

describe("yönetilebilir e-posta şablonları", () => {
  it("etkinliğin şablonunu yalnızca o etkinliğin organizatörü, genel şablonu yalnızca sistem yöneticisi değiştirir", async () => {
    const tpl = { subject: "Konu başlığı", body: "Merhaba {{ad}}, bu bir denemedir." };
    for (const k of ["jury", "p1", "otherOrg", "outsider"]) await expect(saveTemplate(await f.as(id[k]), eventId, "team_assigned", tpl, IP), k).rejects.toThrow(/yetkiniz yok/);
    await expect(saveTemplate(await f.as(id.org), GLOBAL_SCOPE, "team_assigned", tpl, IP)).rejects.toThrow(/yetkiniz yok/);
    await expect(listTemplates(await f.as(id.org), GLOBAL_SCOPE)).rejects.toThrow(/yetkiniz yok/);
    await expect(saveTemplate(await f.as(id.org), eventId, "password_reset", { subject: "Şifre sıfırlama", body: "Bağlantı: {{link}} — organizatör değiştirdi" }, IP)).rejects.toThrow(/yalnızca genel kapsamda/);
    expect(await db.emailTemplate.count({ where: { scope: eventId } })).toBe(0);
  });
  it("bilinmeyen değişken ve eksik zorunlu değişken reddedilir", async () => {
    const org = await f.as(id.org);
    await expect(saveTemplate(org, eventId, "announcement", { subject: "{{etkinlik}}", body: "Merhaba {{ad}} {{sifre}} {{metin}}" }, IP)).rejects.toThrow(/Bilinmeyen değişken: \{\{sifre\}\}/);
    await expect(saveTemplate(org, eventId, "announcement", { subject: "{{etkinlik}} duyurusu", body: "Merhaba {{ad}}, yeni bir duyuru var." }, IP)).rejects.toThrow(/Zorunlu değişken metinde yok: \{\{metin\}\}/);
    await expect(saveTemplate(org, eventId, "activation", { subject: "Hoş geldin", body: "Merhaba {{ad}}, hesabın hazır." }, IP)).rejects.toThrow(/\{\{link\}\}/);
    await expect(saveTemplate(org, eventId, "olmayan_sablon", { subject: "Konu başlığı", body: "Metin metin metin" }, IP)).rejects.toThrow(/bulunamadı/);
  });
  it("özelleştirilen şablon o etkinliğin e-postalarında kullanılır; diğer etkinlik etkilenmez", async () => {
    await saveTemplate(await f.as(id.org), eventId, "announcement", { subject: "[{{etkinlik}}] {{baslik}}", body: "Sevgili {{ad}},\n\n{{metin}}\n\n— Organizasyon ekibi" }, IP);
    const vars = { ad: "Ece", etkinlik: "Jam", baslik: "Deneme", metin: "Metin burada.", link: "https://ornek" };
    const mine = await db.emailOutbox.findUniqueOrThrow({ where: { id: await sendMail("announcement", { to: `${f.run}.x@example.com`, eventId, vars }) } });
    expect(mine).toMatchObject({ subject: "[Jam] Deneme", body: "Sevgili Ece,\n\nMetin burada.\n\n— Organizasyon ekibi" });
    const other = await db.emailOutbox.findUniqueOrThrow({ where: { id: await sendMail("announcement", { to: `${f.run}.y@example.com`, eventId: otherEventId, vars }) } });
    expect(other.subject).toBe("Jam: Deneme"); // varsayılan
    const list = await listTemplates(await f.as(id.org), eventId);
    expect(list.find((t) => t.key === "announcement")?.source).toBe("custom");
    expect(list.find((t) => t.key === "team_assigned")?.source).toBe("default");
    expect(list.some((t) => t.scope === "system")).toBe(false); // hesap şablonları etkinlik kapsamında listelenmez
  });
  it("değişken değeri konuya satır ekleyemez ve yeniden işlenmez", async () => {
    const row = await db.emailOutbox.findUniqueOrThrow({
      where: { id: await sendMail("announcement", { to: `${f.run}.z@example.com`, eventId: otherEventId, vars: { ad: "{{link}}", etkinlik: "Jam", baslik: "Başlık\r\nBcc: kotu@example.com", metin: "m", link: "GİZLİ" } }) },
    });
    expect(row.subject).not.toMatch(/[\r\n]/);
    expect(row.body.startsWith("Merhaba {{link}},")).toBe(true);
  });
  it("genel şablon, özelleştirmemiş etkinliklerde geçerlidir; etkinliğin kendi ayarı önceliklidir; sıfırlanınca üst düzeye döner", async () => {
    const admin = await f.as(id.admin);
    const before = await db.emailTemplate.findUnique({ where: { scope_key: { scope: GLOBAL_SCOPE, key: "announcement" } } });
    try {
      await saveTemplate(admin, GLOBAL_SCOPE, "announcement", { subject: "GENEL {{baslik}}", body: "Genel şablon: {{metin}}" }, IP);
      const vars = { ad: "Ece", etkinlik: "Jam", baslik: "B", metin: "M", link: "L" };
      const subject = async (ev: string) => (await db.emailOutbox.findUniqueOrThrow({ where: { id: await sendMail("announcement", { to: `${f.run}.g@example.com`, eventId: ev, vars }) } })).subject;
      expect(await subject(otherEventId)).toBe("GENEL B");
      expect(await subject(eventId)).toBe("[Jam] B");
      expect((await listTemplates(await f.as(id.otherOrg), otherEventId)).find((t) => t.key === "announcement")?.source).toBe("global");
      await resetTemplate(await f.as(id.org), eventId, "announcement", IP);
      expect(await subject(eventId)).toBe("GENEL B");
    } finally {
      await db.emailTemplate.deleteMany({ where: { scope: GLOBAL_SCOPE, key: "announcement" } });
      if (before) await db.emailTemplate.create({ data: { scope: before.scope, key: before.key, subject: before.subject, body: before.body } });
    }
  });
});

describe("otomatik hatırlatmalar", () => {
  it("ayarları yalnızca organizatör değiştirir; geçersiz süre reddedilir", async () => {
    const current = await getReminderSettings(eventId);
    expect(current.map((r) => [r.kind, r.enabled, r.hoursBefore])).toContainEqual(["SUBMISSION_DEADLINE", true, 6]); // varsayılan
    await expect(saveReminderSettings(await f.as(id.jury), eventId, current, IP)).rejects.toThrow(/yetkiniz yok/);
    await expect(saveReminderSettings(await f.as(id.org), eventId, current.map((r) => ({ ...r, hoursBefore: 0 })), IP)).rejects.toThrow(/1 ile 336/);
    expect(await db.reminderRule.count({ where: { eventId } })).toBe(0);
  });
  it("teslim hatırlatması süre dolmadan önce takım üyelerine bir kez gider; tekrar çalıştırma mükerrer üretmez", async () => {
    await setRules({ SUBMISSION_DEADLINE: { enabled: true, hoursBefore: 6, sendEmail: true } });
    const first = await runReminders(new Date(), eventId);
    expect(first.SUBMISSION_DEADLINE).toBe(2);
    const [second, third] = await Promise.all([runReminders(new Date(), eventId), runReminders(new Date(), eventId)]);
    expect(second.SUBMISSION_DEADLINE + third.SUBMISSION_DEADLINE).toBe(0);
    const mine = await notifs("p1", { kind: "reminder.SUBMISSION_DEADLINE" });
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ href: `/panel/takimlar/${id.team}/oyun`, readAt: null });
    expect(mine[0].body).toContain("henüz teslim yok");
    expect(await outbox("reminder_submission")).toHaveLength(2);
    expect(await notifs("jury", { kind: "reminder.SUBMISSION_DEADLINE" })).toHaveLength(0);
  });
  it("henüz erkense ya da kural kapalıysa hatırlatma gitmez", async () => {
    await db.notification.deleteMany({ where: { eventId, kind: "reminder.SUBMISSION_DEADLINE" } });
    await setRules({ SUBMISSION_DEADLINE: { enabled: true, hoursBefore: 2 } }); // bitişe 3 saat var, eşik 2 saat
    expect((await runReminders(new Date(), eventId)).SUBMISSION_DEADLINE).toBe(0);
    await setRules({ SUBMISSION_DEADLINE: { enabled: false, hoursBefore: 6 } });
    expect((await runReminders(new Date(), eventId)).SUBMISSION_DEADLINE).toBe(0);
    expect(await db.notification.count({ where: { eventId, kind: "reminder.SUBMISSION_DEADLINE" } })).toBe(0);
  });
  it("süre uzatılırsa yeni tarih için yeniden hatırlatılır", async () => {
    await setRules({ SUBMISSION_DEADLINE: { enabled: true, hoursBefore: 6, sendEmail: false } });
    expect((await runReminders(new Date(), eventId)).SUBMISSION_DEADLINE).toBe(2);
    const extended = new Date(Date.now() + 5 * HOUR);
    await db.event.update({ where: { id: eventId }, data: { jamEnd: extended } });
    expect((await runReminders(new Date(), eventId)).SUBMISSION_DEADLINE).toBe(2);
    const keys = (await notifs("p1", { kind: "reminder.SUBMISSION_DEADLINE" })).map((n) => n.dedupeKey);
    expect(keys).toHaveLength(2);
    expect(keys).toContain(reminderKey("SUBMISSION_DEADLINE", eventId, extended));
  });
  it("katılım onayı hatırlatması yalnızca onay bekleyen adaya gider", async () => {
    await db.application.update({ where: { id: appId }, data: { status: "ACCEPTED", confirmDeadline: new Date(Date.now() + 5 * HOUR) } });
    await setRules({ CONFIRMATION_DEADLINE: { enabled: true, hoursBefore: 24, sendEmail: true } });
    expect((await runReminders(new Date(), eventId)).CONFIRMATION_DEADLINE).toBe(1);
    expect((await runReminders(new Date(), eventId)).CONFIRMATION_DEADLINE).toBe(0);
    expect(await notifs("applicant", { kind: "reminder.CONFIRMATION_DEADLINE" })).toHaveLength(1);
    expect((await outbox("reminder_confirmation")).map((m) => m.to)).toEqual([`${f.run}.applicant@ogr.balikesir.edu.tr`]);
    await db.application.update({ where: { id: appId }, data: { status: "SUBMITTED", confirmDeadline: null } });
  });
  it("eğitim hatırlatması katılımcılara ve o eğitimin eğitmenine gider", async () => {
    const t = await db.training.create({ data: { eventId, title: "Unity'ye Giriş", location: "Lab 204", startsAt: new Date(Date.now() + 2 * HOUR), plannedMinutes: 90, qrSecret: "x", instructors: { create: { userId: id.trainer, role: "INSTRUCTOR" } } } });
    await setRules({ TRAINING_START: { enabled: true, hoursBefore: 24, sendEmail: false } });
    expect((await runReminders(new Date(), eventId)).TRAINING_START).toBe(3);
    const got = (await db.notification.findMany({ where: { eventId, kind: "reminder.TRAINING_START" }, select: { userId: true, href: true } }));
    expect(got.map((n) => n.userId).sort()).toEqual(ids("p1", "p2", "trainer"));
    expect(got[0].href).toBe(`/panel/egitimler/${t.id}`);
    expect((await runReminders(new Date(), eventId)).TRAINING_START).toBe(0);
  });
  it("başvuru hatırlatması başvurmamış hesaplara gider; başvurmuş olana ve ekip üyesine gitmez", async () => {
    await db.event.update({ where: { id: eventId }, data: { applicationEnd: new Date(Date.now() + 5 * HOUR) } });
    await setRules({ APPLICATION_DEADLINE: { enabled: true, hoursBefore: 48, sendEmail: false } });
    expect((await runReminders(new Date(), eventId)).APPLICATION_DEADLINE).toBeGreaterThan(0);
    expect(await notifs("outsider", { kind: "reminder.APPLICATION_DEADLINE" })).toHaveLength(1);
    for (const k of ["applicant", "p1", "jury", "org", "admin"]) expect(await notifs(k, { kind: "reminder.APPLICATION_DEADLINE" }), k).toHaveLength(0);
    expect((await runReminders(new Date(), eventId)).APPLICATION_DEADLINE).toBe(0);
    await db.event.update({ where: { id: eventId }, data: { applicationEnd: new Date(Date.now() + 30 * DAY) } });
  });
  it("jüri hatırlatması yalnızca onaylanmamış değerlendirmesi olan jüri üyesine gider", async () => {
    const game = await db.game.create({ data: { eventId, teamId: id.team, slug: `${f.run}-oyun`, title: "Bildirim Oyunu", description: "Entegrasyon testi oyunu." } });
    const sub = await db.gameSubmission.create({ data: { gameId: game.id, version: 1, submittedById: id.p1, downloadUrl: "https://example.com/o.zip" } });
    await db.game.update({ where: { id: game.id }, data: { finalSubmissionId: sub.id, status: "SUBMITTED" } });
    await db.event.update({ where: { id: eventId }, data: { jamStart: new Date(Date.now() - 2 * DAY), jamEnd: new Date(Date.now() - HOUR), resultsAt: new Date(Date.now() + 5 * HOUR) } });
    await setRules({ JURY_PENDING: { enabled: true, hoursBefore: 24, sendEmail: true } });
    expect((await runReminders(new Date(), eventId)).JURY_PENDING).toBe(1);
    expect((await runReminders(new Date(), eventId)).JURY_PENDING).toBe(0);
    const [n] = await notifs("jury", { kind: "reminder.JURY_PENDING" });
    expect(n).toMatchObject({ title: "Test duyuru: 1 oyun değerlendirmeni bekliyor", href: "/panel/juri" });
    expect((await outbox("reminder_jury")).map((m) => m.to)).toEqual([`${f.run}.jury@ogr.balikesir.edu.tr`]);
    // Değerlendirme onaylanınca artık hatırlatılmaz (yeni tarih için bile)
    await db.juryEvaluation.create({ data: { eventId, gameId: game.id, jurorId: id.jury, status: "SUBMITTED", submittedAt: new Date() } });
    await db.event.update({ where: { id: eventId }, data: { resultsAt: new Date(Date.now() + 6 * HOUR) } });
    expect((await runReminders(new Date(), eventId)).JURY_PENDING).toBe(0);
  });
});

describe("sonuç duyurusu ve iş akışı bildirimleri", () => {
  it("sonuçlar açıklanmadan bildirim gitmez; açıklanınca takım, jüri ve organizatöre bir kez gider", async () => {
    await db.event.update({ where: { id: eventId }, data: { resultsFinalizedAt: new Date() } }); // kesinleşti, açıklama 6 saat sonra
    expect(await announceResults(new Date(), eventId)).toBe(0);
    expect(await db.notification.count({ where: { eventId, kind: "results" } })).toBe(0);
    const later = new Date(Date.now() + 7 * HOUR);
    const [a, b] = await Promise.all([announceResults(later, eventId), announceResults(later, eventId)]);
    expect(a + b).toBe(4);
    const got = await db.notification.findMany({ where: { eventId, kind: "results" }, select: { userId: true, href: true } });
    expect(got.map((n) => n.userId).sort()).toEqual(ids("p1", "p2", "jury", "org"));
    expect(got[0].href).toMatch(/^\/etkinlikler\/.+\/sonuclar$/);
    expect(await outbox("results_announced")).toHaveLength(4);
    expect(await announceResults(later, eventId)).toBe(0);
  });
  it("çok eski sonuçlar için bildirim gönderilmez (arşiv içe aktarımı)", async () => {
    await db.notification.deleteMany({ where: { eventId, kind: "results" } });
    await db.event.update({ where: { id: eventId }, data: { resultsNotifiedAt: null, resultsAt: new Date(Date.now() - 10 * DAY), resultsFinalizedAt: new Date(Date.now() - 11 * DAY) } });
    expect(await announceResults(new Date(), eventId)).toBe(0);
    expect(await db.notification.count({ where: { eventId, kind: "results" } })).toBe(0);
    expect((await db.event.findUniqueOrThrow({ where: { id: eventId } })).resultsNotifiedAt).not.toBeNull();
  });
  it("başvuru kararı adaya hem e-posta hem uygulama içi bildirim olarak ulaşır", async () => {
    await decide(await f.as(id.org), appId, "WAITLIST", undefined, IP);
    const [n] = await notifs("applicant", { kind: "application" });
    expect(n).toMatchObject({ body: "Yedek listeye alındın.", href: "/panel" });
    expect(await outbox("application_waitlisted")).toHaveLength(1);
  });
});

describe("gönderim durumu ve zamanlayıcı ucu", () => {
  it("organizatör yalnızca kendi etkinliğinin gönderimlerini görür; e-posta metni dönmez", async () => {
    const box = await getOutbox(await f.as(id.org), eventId);
    expect(box.sent + box.pending + box.failed).toBeGreaterThan(5);
    expect(box.recent.length).toBeGreaterThan(0);
    expect(Object.keys(box.recent[0])).not.toContain("body");
    const mine = new Set((await db.emailOutbox.findMany({ where: { eventId }, select: { id: true } })).map((m) => m.id));
    expect(box.recent.every((m) => mine.has(m.id))).toBe(true);
    for (const k of ["jury", "otherOrg", "outsider"]) await expect(getOutbox(await f.as(id[k]), eventId), k).rejects.toThrow(/yetkiniz yok/);
    await expect(getOutbox(await f.as(id.org), GLOBAL_SCOPE)).rejects.toThrow(/yetkiniz yok/);
  });
  it("başarısız gönderim yeniden denenir", async () => {
    const failed = await db.emailOutbox.create({ data: { eventId, to: `${f.run}.hata@example.com`, subject: "Deneme", body: "Metin", template: "announcement", status: "FAILED", attempts: 1, lastError: "ECONNREFUSED" } });
    await expect(retryOutbox(await f.as(id.jury), eventId, IP)).rejects.toThrow(/yetkiniz yok/);
    expect(await retryOutbox(await f.as(id.org), eventId, IP)).toBeGreaterThan(0);
    expect(await db.emailOutbox.findUniqueOrThrow({ where: { id: failed.id } })).toMatchObject({ status: "SENT", attempts: 2, lastError: null });
  });
  it("zamanlayıcı ucu gizli anahtar tanımlı değilken yokmuş gibi davranır", async () => {
    expect(process.env.CRON_SECRET).toBeUndefined();
    const res = await cronTick(new Request("http://localhost/api/cron/tick", { headers: { authorization: "Bearer tahmin" } }));
    expect(res.status).toBe(404);
  });
});
