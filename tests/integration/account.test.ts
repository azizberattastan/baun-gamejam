/**
 * Hesap, kullanıcı yönetimi, ortak listeler, veri saklama ve hız sınırı — gerçek veritabanında.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "@/lib/auth/password";
import { sha256 } from "@/lib/crypto";
import { rateLimit } from "@/lib/rate-limit";
import { profileSchema } from "@/lib/account-rules";
import {
  adminAnonymize, adminRevokeSessions, adminVerifyEmail, deleteOwnAccount, deletionStatus, listSessions, listUsers, revokeSession, setSystemAdmin, setUserActive, updateProfile,
} from "@/server/services/account";
import { listFaculties } from "@/server/services/applications";
import {
  addDepartment, addFaculty, deleteDepartment, deleteFaculty, getRetention, listAudit, runRetention, saveRetention, updateDepartment, updateFaculty,
} from "@/server/services/system";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("ac");
const id: Record<string, string> = {};
const as = (k: string) => f.as(id[k]);
const PASSWORD = "Deneme-Sifre-2027";
let liveEvent = "", oldEvent = "";
let savedRetention: unknown;
const facultyIds: string[] = [];
const session = (userId: string, token: string, over: { expiresAt?: Date; revokedAt?: Date } = {}) =>
  db.session.create({ data: { id: sha256(token), userId, expiresAt: new Date(Date.now() + DAY), ip: IP, userAgent: "Mozilla/5.0 (Windows NT 10.0) Chrome/130", ...over } });

beforeAll(async () => {
  savedRetention = (await db.systemSetting.findUnique({ where: { key: "retention" } }))?.value;
  const hash = await hashPassword(PASSWORD);
  for (const k of ["admin", "admin2", "org", "student", "leaver", "busy", "outsider", "target"]) id[k] = await f.user(k, { passwordHash: hash });
  await db.user.updateMany({ where: { id: { in: [id.admin, id.admin2] } }, data: { isSystemAdmin: true } });
  liveEvent = await f.event("canli");
  oldEvent = await f.event("eski", { status: "ARCHIVED" });
  await f.member(liveEvent, id.org, "ORGANIZER");
  await f.member(liveEvent, id.busy, "PARTICIPANT");
  await f.member(oldEvent, id.leaver, "PARTICIPANT");
});

afterAll(async () => {
  if (savedRetention === undefined) await db.systemSetting.deleteMany({ where: { key: "retention" } });
  else await db.systemSetting.update({ where: { key: "retention" }, data: { value: savedRetention as object } });
  await db.department.deleteMany({ where: { facultyId: { in: facultyIds }, applications: { none: {} } } });
  await db.rateLimit.deleteMany({ where: { key: { startsWith: `t-${f.run}` } } });
  await db.loginAttempt.deleteMany({ where: { email: { startsWith: f.run } } });
  await f.cleanup().catch(async () => {});
  const d = (await import("@/lib/db")).db;
  await d.faculty.deleteMany({ where: { id: { in: facultyIds }, applications: { none: {} }, departments: { none: {} } } }).catch(() => {});
  await d.$disconnect();
});

describe("profil", () => {
  it("kullanıcı yalnızca kendi profilini günceller; denetim kaydına değerler yazılmaz", async () => {
    const input = profileSchema.parse({ firstName: "Deniz", lastName: "Aksoy", phone: "0555 111 22 33", bio: "Pixel art sever.", github: "https://github.com/deniz-a", portfolio: "" });
    await updateProfile(await as("student"), input, IP);
    const u = await db.user.findUniqueOrThrow({ where: { id: id.student } });
    expect(u).toMatchObject({ firstName: "Deniz", lastName: "Aksoy", phone: "05551112233", bio: "Pixel art sever.", portfolio: null });
    const log = await db.auditLog.findFirstOrThrow({ where: { actorId: id.student, action: "user.profile_update" } });
    expect(JSON.stringify(log.meta)).not.toContain("0555");
    expect(log.meta).toMatchObject({ changed: ["firstName", "lastName", "phone"] });
    // başka kullanıcı etkilenmedi
    expect((await db.user.findUniqueOrThrow({ where: { id: id.outsider } })).firstName).toBe("outsider");
  });
});

describe("oturum iptali", () => {
  it("açık oturumlar listelenir; süresi dolmuş ve kapatılmış olanlar listelenmez", async () => {
    await session(id.student, "tok-a");
    await session(id.student, "tok-b");
    await session(id.student, "tok-eski", { expiresAt: new Date(Date.now() - DAY) });
    await session(id.student, "tok-kapali", { revokedAt: new Date() });
    const list = await listSessions(id.student, "tok-a");
    expect(list).toHaveLength(2);
    expect(list.find((s) => s.current)?.device).toBe("Chrome · Windows");
    // oturum anahtarının özeti dışarı verilmez
    expect(list.every((s) => s.ref !== sha256("tok-a") && s.ref !== sha256("tok-b"))).toBe(true);
  });

  it("başkasının oturumu kapatılamaz", async () => {
    const other = (await listSessions(id.student, "tok-a")).find((s) => !s.current)!;
    await expect(revokeSession(await as("outsider"), other.ref, IP)).rejects.toThrow("Oturum bulunamadı");
    expect(await listSessions(id.student, "tok-a")).toHaveLength(2);
  });

  it("kendi oturumunu kapatınca o oturum geçersiz olur", async () => {
    const other = (await listSessions(id.student, "tok-a")).find((s) => !s.current)!;
    await revokeSession(await as("student"), other.ref, IP);
    const list = await listSessions(id.student, "tok-a");
    expect(list).toHaveLength(1);
    expect((await db.session.findUniqueOrThrow({ where: { id: sha256("tok-b") } })).revokedAt).not.toBeNull();
  });
});

describe("hesap etkinleştirme / pasifleştirme", () => {
  it("yönetici olmayan kullanıcı listeleyemez ve hesap durumunu değiştiremez", async () => {
    await expect(listUsers(await as("org"), {})).rejects.toThrow("yetkiniz yok");
    await expect(setUserActive(await as("org"), id.target, false, "deneme gerekçesi", IP)).rejects.toThrow("yetkiniz yok");
    await expect(setSystemAdmin(await as("student"), id.student, true, IP)).rejects.toThrow("yetkiniz yok");
    await expect(adminRevokeSessions(await as("org"), id.target, IP)).rejects.toThrow("yetkiniz yok");
    await expect(adminAnonymize(await as("org"), id.target, IP)).rejects.toThrow("yetkiniz yok");
    expect((await db.user.findUniqueOrThrow({ where: { id: id.target } })).isActive).toBe(true);
  });

  it("pasifleştirme gerekçe ister, açık oturumları kapatır ve kayda geçer", async () => {
    await session(id.target, "tok-target");
    await expect(setUserActive(await as("admin"), id.target, false, "  ", IP)).rejects.toThrow("gerekçesi");
    await setUserActive(await as("admin"), id.target, false, "Kurallara aykırı paylaşım", IP);
    const u = await db.user.findUniqueOrThrow({ where: { id: id.target } });
    expect(u.isActive).toBe(false);
    expect(u.deactivationReason).toBe("Kurallara aykırı paylaşım");
    expect(await listSessions(id.target, undefined)).toHaveLength(0);
    expect(await db.auditLog.count({ where: { action: "user.deactivate", entityId: id.target, actorId: id.admin } })).toBe(1);
  });

  it("yeniden etkinleştirilen hesap eski oturumla değil, yeni girişle kullanılır", async () => {
    await setUserActive(await as("admin"), id.target, true, "", IP);
    const u = await db.user.findUniqueOrThrow({ where: { id: id.target } });
    expect(u).toMatchObject({ isActive: true, deactivatedAt: null, deactivationReason: null });
    expect((await db.session.findUniqueOrThrow({ where: { id: sha256("tok-target") } })).revokedAt).not.toBeNull();
  });

  it("yönetici kendi hesabını pasifleştiremez ve kendi yetkisini kaldıramaz", async () => {
    await expect(setUserActive(await as("admin"), id.admin, false, "kendimi kapatıyorum", IP)).rejects.toThrow("Kendi hesabını");
    await expect(setSystemAdmin(await as("admin"), id.admin, false, IP)).rejects.toThrow("Kendi yöneticilik");
  });

  it("yöneticilik verilir; kaldırılınca o hesabın oturumları kapanır", async () => {
    await setSystemAdmin(await as("admin"), id.target, true, IP);
    expect((await as("target")).isSystemAdmin).toBe(true);
    await session(id.target, "tok-target-2");
    await setSystemAdmin(await as("admin"), id.target, false, IP);
    expect((await as("target")).isSystemAdmin).toBe(false);
    expect(await listSessions(id.target, undefined)).toHaveLength(0);
  });

  it("yönetici e-postayı elle doğrular; yönetici olmayan doğrulayamaz, izinsiz alan adı doğrulanmaz", async () => {
    const pending = await f.user("dogrulanmamis", { emailVerifiedAt: null });
    await expect(adminVerifyEmail(await as("org"), pending, IP)).rejects.toThrow("yetkiniz yok");
    await adminVerifyEmail(await as("admin"), pending, IP);
    expect((await db.user.findUniqueOrThrow({ where: { id: pending } })).emailVerifiedAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "user.verify_email_manual", entityId: pending, actorId: id.admin } })).toBe(1);
    await expect(adminVerifyEmail(await as("admin"), pending, IP)).rejects.toThrow("zaten doğrulanmış");
    const outsiderMail = await db.user.create({ data: { email: `${f.run}.disari@gmail.com`, firstName: "Dış", lastName: "Adres", passwordHash: "x" } });
    await expect(adminVerifyEmail(await as("admin"), outsiderMail.id, IP)).rejects.toThrow("izinli üniversite");
    await db.auditLog.deleteMany({ where: { entityId: outsiderMail.id } });
    await db.user.delete({ where: { id: outsiderMail.id } });
  });

  it("arama ve süzgeç sunucuda uygulanır", async () => {
    const admin = await as("admin");
    const byMail = await listUsers(admin, { q: `${f.run}.target` });
    expect(byMail.rows.map((r) => r.id)).toEqual([id.target]);
    const admins = await listUsers(admin, { q: f.run, status: "admin" });
    expect(admins.rows.map((r) => r.id).sort()).toEqual([id.admin, id.admin2].sort());
    expect(byMail.rows[0]).not.toHaveProperty("passwordHash");
  });
});

describe("hesap silme (kişisel verinin silinmesi)", () => {
  let appId = "", fileId = "";
  beforeAll(async () => {
    appId = await f.application(oldEvent, id.leaver, { status: "CONFIRMED" });
    const app = await db.application.update({ where: { id: appId }, data: { motivation: "Oyun yapmak istiyorum", github: "https://github.com/leaver", phone: "05559998877" } });
    fileId = app.transcriptFileId;
    await db.applicationNote.create({ data: { applicationId: appId, authorId: id.org, body: "Transkript iyi." } });
    await db.notification.create({ data: { userId: id.leaver, kind: "info", title: "Merhaba" } });
    await session(id.leaver, "tok-leaver");
    await db.loginAttempt.create({ data: { email: `${f.run}.leaver@ogr.balikesir.edu.tr`, ip: IP, success: true } });
  });

  it("şifre yanlışsa silinmez", async () => {
    await expect(deleteOwnAccount(await as("leaver"), "yanlis-sifre", IP)).rejects.toThrow("Şifre hatalı");
    expect((await db.user.findUniqueOrThrow({ where: { id: id.leaver } })).anonymizedAt).toBeNull();
  });

  it("süren etkinlikte görevi olan ya da yönetici olan hesap silinemez", async () => {
    expect(await deletionStatus(id.busy)).toHaveLength(1);
    await expect(deleteOwnAccount(await as("busy"), PASSWORD, IP)).rejects.toThrow("Süren bir etkinlikte");
    await expect(deleteOwnAccount(await as("admin2"), PASSWORD, IP)).rejects.toThrow("Sistem yöneticisi");
  });

  it("silinince kişisel veri kalmaz, ilişkili kayıtlar adsız olarak korunur", async () => {
    const email = `${f.run}.leaver@ogr.balikesir.edu.tr`;
    await deleteOwnAccount(await as("leaver"), PASSWORD, IP);
    const u = await db.user.findUniqueOrThrow({ where: { id: id.leaver } });
    expect(u).toMatchObject({ firstName: "Silinmiş", lastName: "Kullanıcı", phone: null, studentNo: null, isActive: false, bio: null });
    expect(u.email).not.toBe(email);
    expect(u.anonymizedAt).not.toBeNull();
    const app = await db.application.findUniqueOrThrow({ where: { id: appId } });
    expect(app).toMatchObject({ fullName: "Silinmiş Kullanıcı", phone: "", motivation: null, github: null, status: "CONFIRMED" });
    expect(app.email).toBe(u.email);
    expect((await db.storedFile.findUniqueOrThrow({ where: { id: fileId } })).purgedAt).not.toBeNull();
    expect(await db.applicationNote.count({ where: { applicationId: appId } })).toBe(0);
    expect(await db.notification.count({ where: { userId: id.leaver } })).toBe(0);
    expect(await db.loginAttempt.count({ where: { email } })).toBe(0);
    expect(await listSessions(id.leaver, undefined)).toHaveLength(0);
    // etkinlik kaydı (rol) duruyor: arşivin bütünlüğü bozulmaz
    expect(await db.eventMember.count({ where: { userId: id.leaver, eventId: oldEvent } })).toBe(1);
  });

  it("eski şifreyle giriş yapılamaz; ikinci kez silinemez", async () => {
    const { verifyPassword } = await import("@/lib/auth/password");
    const u = await db.user.findUniqueOrThrow({ where: { id: id.leaver } });
    expect(await verifyPassword(PASSWORD, u.passwordHash)).toBe(false);
    await expect(adminAnonymize(await as("admin"), id.leaver, IP)).rejects.toThrow("zaten silinmiş");
  });

  it("yönetici bir kullanıcının verisini siler; verisi silinen hesap üzerinde başka işlem yapılamaz", async () => {
    await adminAnonymize(await as("admin"), id.outsider, IP);
    expect((await db.user.findUniqueOrThrow({ where: { id: id.outsider } })).anonymizedAt).not.toBeNull();
    await expect(setUserActive(await as("admin"), id.outsider, true, "", IP)).rejects.toThrow("Verileri silinmiş");
    const deleted = await listUsers(await as("admin"), { q: "silindi", status: "deleted" });
    expect(deleted.rows.some((r) => r.id === id.outsider)).toBe(true);
    const normal = await listUsers(await as("admin"), { q: "silindi" });
    expect(normal.rows.some((r) => r.id === id.outsider)).toBe(false);
  });
});

describe("fakülte ve bölüm listeleri", () => {
  const name = `Test Fakültesi ${f.run}`;
  let facultyId = "", deptId = "";

  it("organizatör ekler, rol sahibi olmayan ekleyemez; aynı ad ikinci kez eklenemez", async () => {
    await expect(addFaculty(await as("student"), name, IP)).rejects.toThrow("yetkiniz yok");
    facultyId = await addFaculty(await as("org"), `  ${name}  `, IP);
    facultyIds.push(facultyId);
    await expect(addFaculty(await as("org"), name, IP)).rejects.toThrow("zaten var");
    deptId = await addDepartment(await as("org"), facultyId, "Oyun Tasarımı", IP);
    await expect(addDepartment(await as("org"), facultyId, "Oyun Tasarımı", IP)).rejects.toThrow("zaten var");
    await expect(addFaculty(await as("org"), "ab", IP)).rejects.toThrow("3 ile 120");
  });

  it("yeniden adlandırma ve silme yalnızca sistem yöneticisine açıktır", async () => {
    await expect(updateFaculty(await as("org"), facultyId, { name: "Başka", isActive: true }, IP)).rejects.toThrow("yetkiniz yok");
    await expect(deleteDepartment(await as("org"), deptId, IP)).rejects.toThrow("yetkiniz yok");
    await updateDepartment(await as("admin"), deptId, { name: "Dijital Oyun Tasarımı", isActive: true }, IP);
    expect((await db.department.findUniqueOrThrow({ where: { id: deptId } })).name).toBe("Dijital Oyun Tasarımı");
  });

  it("pasif bölüm başvuru formunda listelenmez", async () => {
    const before = (await listFaculties()).find((x) => x.id === facultyId);
    expect(before?.departments.map((d) => d.id)).toEqual([deptId]);
    await updateDepartment(await as("admin"), deptId, { name: "Dijital Oyun Tasarımı", isActive: false }, IP);
    expect((await listFaculties()).find((x) => x.id === facultyId)?.departments).toEqual([]);
    await updateFaculty(await as("admin"), facultyId, { name, isActive: false }, IP);
    expect((await listFaculties()).some((x) => x.id === facultyId)).toBe(false);
  });

  it("başvurusu olan kayıt silinemez; kullanılmayan silinir", async () => {
    const used = await db.application.findFirstOrThrow({ where: { eventId: oldEvent }, select: { facultyId: true, departmentId: true } });
    await expect(deleteFaculty(await as("admin"), used.facultyId, IP)).rejects.toThrow("pasifleştir");
    await expect(deleteDepartment(await as("admin"), used.departmentId, IP)).rejects.toThrow("pasifleştir");
    await expect(deleteFaculty(await as("admin"), facultyId, IP)).rejects.toThrow("Önce fakültenin bölümlerini");
    await deleteDepartment(await as("admin"), deptId, IP);
    await deleteFaculty(await as("admin"), facultyId, IP);
    expect(await db.faculty.count({ where: { id: facultyId } })).toBe(0);
  });
});

describe("veri saklama", () => {
  it("süreleri yalnızca yönetici değiştirir; sınır dışı değer reddedilir", async () => {
    const d = await getRetention();
    await expect(saveRetention(await as("org"), d, IP)).rejects.toThrow("yetkiniz yok");
    await expect(saveRetention(await as("admin"), { ...d, transcriptDays: 1 }, IP)).rejects.toThrow("30 ile 3650");
    expect(await getRetention()).toEqual(d);
    expect((await saveRetention(await as("admin"), { ...d, loginAttemptDays: "45" }, IP)).loginAttemptDays).toBe(45);
    expect((await getRetention()).loginAttemptDays).toBe(45);
  });

  it("süresi dolan transkript ve kayıtlar silinir, süresi dolmayanlar kalır", async () => {
    const policy = await getRetention();
    const fresh = await f.event("yeni-arsiv", { status: "ARCHIVED" });
    const u1 = await f.user("ret1"), u2 = await f.user("ret2");
    const oldApp = await db.application.findUniqueOrThrow({ where: { id: await f.application(oldEvent, u1) } });
    const freshApp = await db.application.findUniqueOrThrow({ where: { id: await f.application(fresh, u2) } });
    // "eski" etkinlik saklama süresinden daha önce arşivlenmiş gibi
    await db.$executeRaw`UPDATE "Event" SET "updatedAt" = ${new Date(Date.now() - (policy.transcriptDays + 5) * DAY)} WHERE "id" = ${oldEvent}`;
    const mail = `${f.run}.ret@ogr.balikesir.edu.tr`;
    await db.loginAttempt.createMany({ data: [
      { email: mail, ip: IP, success: false, createdAt: new Date(Date.now() - (policy.loginAttemptDays + 2) * DAY) },
      { email: mail, ip: IP, success: false },
    ] });
    await session(u1, "tok-ret-eski", { expiresAt: new Date(Date.now() - (policy.sessionDays + 2) * DAY) });
    await session(u1, "tok-ret-yeni");

    const r = await runRetention();
    expect(r.transcripts).toBeGreaterThanOrEqual(1);
    expect((await db.storedFile.findUniqueOrThrow({ where: { id: oldApp.transcriptFileId } })).purgedAt).not.toBeNull();
    expect((await db.storedFile.findUniqueOrThrow({ where: { id: freshApp.transcriptFileId } })).purgedAt).toBeNull();
    expect(await db.loginAttempt.count({ where: { email: mail } })).toBe(1);
    expect(await db.session.count({ where: { id: sha256("tok-ret-eski") } })).toBe(0);
    expect(await db.session.count({ where: { id: sha256("tok-ret-yeni") } })).toBe(1);
    // başvuru kaydı (puan, karar) silinmez; yalnızca dosya içeriği gider
    expect(await db.application.count({ where: { id: oldApp.id } })).toBe(1);
    // ikinci çalıştırma aynı dosyaya tekrar dokunmaz
    expect((await runRetention()).transcripts).toBe(0);
  });

  it("denetim kayıtlarını yalnızca yönetici okur", async () => {
    await expect(listAudit(await as("org"), {})).rejects.toThrow("yetkiniz yok");
    const a = await listAudit(await as("admin"), { group: "user", q: `${f.run}.admin@` });
    expect(a.rows.length).toBeGreaterThan(0);
    expect(a.rows.every((x) => x.action.startsWith("user."))).toBe(true);
  });
});

describe("genel hız sınırı", () => {
  it("pencere içinde sınırı aşan istek reddedilir; anahtarlar birbirini etkilemez", async () => {
    const key = `t-${f.run}-a`;
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit(key, "u1", 3, 600));
    expect(results).toEqual([true, true, true, false]);
    expect(await rateLimit(key, "u2", 3, 600)).toBe(true);
  });

  it("eş zamanlı isteklerde sayaç şaşmaz", async () => {
    const key = `t-${f.run}-b`;
    const results = await Promise.all(Array.from({ length: 12 }, () => rateLimit(key, "u", 5, 600)));
    expect(results.filter(Boolean)).toHaveLength(5);
  });
});
