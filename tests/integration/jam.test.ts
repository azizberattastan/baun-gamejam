/**
 * Game Jam süreci ve oyun teslimi — servis katmanı gerçek veritabanına karşı.
 * Kurgu: iki takım (A: p1, p2, d1 — B: p3, d2), bir organizatör, bir eğitmen, bir dış kullanıcı.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addDevlog, createTask, deleteTask, extendDeadline, getJamBoard, getPublishedGame, listPublishedGames, listSupport, openSupport,
  overrideFinal, pinFinal, replySupport, saveGame, setPublished, setRepoUrl, setSupportStatus, submitVersion, teamScope, updateTask,
} from "@/server/services/jam";
import { removeParticipant } from "@/server/services/teams";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("jm");
const HOUR = 3_600_000;
let eventId = "";
const id: Record<string, string> = {};
const team: Record<string, string> = {};

const game = (title = "Fener Bekçileri") => ({
  title, description: "Karın altında kaybolan fenerleri bulan bir bulmaca-platform oyunu.", genre: "Platform", engine: "Godot",
  credits: [] as { userId: string; role: string }[],
});
const setWindow = (startOffset: number, endOffset: number) =>
  db.event.update({ where: { id: eventId }, data: { jamStart: new Date(Date.now() + startOffset), jamEnd: new Date(Date.now() + endOffset) } });

beforeAll(async () => {
  eventId = await f.event("jam", { jamStart: new Date(Date.now() - HOUR), jamEnd: new Date(Date.now() + DAY), resultsAt: new Date(Date.now() + 5 * DAY) });
  id.org = await f.user("org");
  id.mentor = await f.user("mentor");
  id.outsider = await f.user("outsider");
  await f.member(eventId, id.org, "ORGANIZER");
  await f.member(eventId, id.mentor, "INSTRUCTOR");
  for (const k of ["p1", "p2", "p3"]) id[k] = await f.participant(eventId, k, "PROGRAMMER");
  for (const k of ["d1", "d2"]) id[k] = await f.participant(eventId, k, "DESIGNER");
  const mk = async (name: string, members: [string, "PROGRAMMER" | "DESIGNER"][]) =>
    (await db.team.create({ data: { eventId, name, members: { create: members.map(([k, category]) => ({ eventId, userId: id[k], category })) } } })).id;
  team.a = await mk("A Takımı", [["p1", "PROGRAMMER"], ["p2", "PROGRAMMER"], ["d1", "DESIGNER"]]);
  team.b = await mk("B Takımı", [["p3", "PROGRAMMER"], ["d2", "DESIGNER"]]);
});
afterAll(async () => {
  await db.game.deleteMany({ where: { eventId } }); // Game → Team/Event ilişkisi Restrict
  await f.cleanup();
});

describe("erişim kapsamı", () => {
  it("üye, organizatör ve eğitmen takımı görür; başka takımın üyesi ve dış kullanıcı göremez", async () => {
    expect(await teamScope(await f.as(id.p1), team.a)).toMatchObject({ member: true, organizer: false, mentor: false });
    expect(await teamScope(await f.as(id.org), team.a)).toMatchObject({ member: false, organizer: true });
    expect(await teamScope(await f.as(id.mentor), team.a)).toMatchObject({ member: false, mentor: true });
    expect(await teamScope(await f.as(id.p3), team.a)).toBeNull();
    expect(await teamScope(await f.as(id.outsider), team.a)).toBeNull();
  });
});

describe("görevler", () => {
  it("yalnızca takım üyeleri görev ekler; görev yalnızca takım üyesine atanır", async () => {
    await expect(createTask(await f.as(id.p3), team.a, { title: "Sızma", assigneeId: null })).rejects.toThrow(/bulunamadı/);
    await expect(createTask(await f.as(id.org), team.a, { title: "Organizatör görevi", assigneeId: null })).rejects.toThrow(/takım üyeleri/);
    await expect(createTask(await f.as(id.p1), team.a, { title: "Ses", assigneeId: id.p3 })).rejects.toThrow(/takım üyelerine atanabilir/);
    const t = await createTask(await f.as(id.p1), team.a, { title: "Karakter hareketi", assigneeId: id.p2 });
    expect(t).toMatchObject({ status: "TODO", assigneeId: id.p2 });
  });
  it("başka takımın görevi değiştirilemez veya silinemez", async () => {
    const t = await db.teamTask.findFirstOrThrow({ where: { teamId: team.a } });
    await expect(updateTask(await f.as(id.p3), t.id, { status: "DONE" })).rejects.toThrow(/bulunamadı/);
    await expect(deleteTask(await f.as(id.p3), t.id)).rejects.toThrow(/bulunamadı/);
    await updateTask(await f.as(id.d1), t.id, { status: "DONE" });
    expect((await db.teamTask.findUniqueOrThrow({ where: { id: t.id } })).status).toBe("DONE");
  });
});

describe("devlog ve depo", () => {
  it("yalnızca üye yazar; eğitmen ve organizatör yazamaz", async () => {
    await addDevlog(await f.as(id.p1), team.a, { title: "1. gün", body: "Prototip hazır, karakter zıplıyor." });
    await expect(addDevlog(await f.as(id.mentor), team.a, { title: "x", body: "eğitmen yazısı" })).rejects.toThrow(/takım üyeleri/);
    await expect(setRepoUrl(await f.as(id.p3), team.a, "https://github.com/baska/depo", IP)).rejects.toThrow(/bulunamadı/);
    await setRepoUrl(await f.as(id.p2), team.a, "https://github.com/a-takimi/oyun", IP);
    expect((await db.team.findUniqueOrThrow({ where: { id: team.a } })).repoUrl).toBe("https://github.com/a-takimi/oyun");
  });
});

describe("destek talepleri", () => {
  let reqId = "";
  it("takım talep açar; eğitmenler e-postayla bilgilendirilir", async () => {
    reqId = await openSupport(await f.as(id.p1), team.a, { subject: "Çarpışma algılanmıyor", body: "Zemin ile karakter arasında çarpışma çalışmıyor." });
    await expect(openSupport(await f.as(id.mentor), team.a, { subject: "x y z", body: "eğitmen talep açamaz" })).rejects.toThrow(/takım üyeleri/);
    const mentorMail = (await f.as(id.mentor)).email;
    expect(await db.emailOutbox.count({ where: { to: mentorMail, template: "support_opened" } })).toBe(1);
  });
  it("başka takım talebi göremez ve yanıtlayamaz", async () => {
    await expect(replySupport(await f.as(id.p3), reqId, "ben de bilmek isterim")).rejects.toThrow(/bulunamadı/);
    await expect(setSupportStatus(await f.as(id.outsider), reqId, "RESOLVED")).rejects.toThrow(/bulunamadı/);
    await expect(listSupport(await f.as(id.p1), eventId)).rejects.toThrow(/yetki/i);
  });
  it("eğitmenin ilk yanıtı talebi üstlenir; takım çözüldü yapabilir ama yeniden açamaz", async () => {
    await replySupport(await f.as(id.mentor), reqId, "Collider katmanlarını kontrol et.");
    expect(await db.supportRequest.findUniqueOrThrow({ where: { id: reqId } })).toMatchObject({ status: "IN_PROGRESS", handlerId: id.mentor });
    await expect(setSupportStatus(await f.as(id.p1), reqId, "OPEN")).rejects.toThrow(/yetki/i);
    await setSupportStatus(await f.as(id.p1), reqId, "RESOLVED");
    expect((await db.supportRequest.findUniqueOrThrow({ where: { id: reqId } })).resolvedAt).not.toBeNull();
    // Takım yeni yanıt yazarsa çözülmüş talep yeniden açılır
    await replySupport(await f.as(id.p2), reqId, "Sorun geri geldi.");
    expect((await db.supportRequest.findUniqueOrThrow({ where: { id: reqId } })).status).toBe("OPEN");
    expect((await listSupport(await f.as(id.mentor), eventId))[0].replies).toHaveLength(2);
  });
});

describe("oyun kaydı ve teslim", () => {
  it("yarışma başlamadan oyun kaydı ve teslim yapılamaz", async () => {
    await setWindow(HOUR, DAY);
    await expect(saveGame(await f.as(id.p1), team.a, game(), IP)).rejects.toThrow(/henüz başlamadı/);
    await setWindow(-HOUR, DAY);
  });
  it("yalnızca üye oyun kaydeder; takım dışı kişi künyeye eklenemez; adres kalıcıdır", async () => {
    await expect(saveGame(await f.as(id.p3), team.a, game(), IP)).rejects.toThrow(/bulunamadı/);
    await expect(saveGame(await f.as(id.org), team.a, game(), IP)).rejects.toThrow(/takım üyeleri/);
    const gameId = await saveGame(await f.as(id.p1), team.a, { ...game(), credits: [{ userId: id.p1, role: "Programlama" }, { userId: id.p3, role: "Sızan" }] }, IP);
    const saved = await db.game.findUniqueOrThrow({ where: { id: gameId }, include: { credits: true } });
    expect(saved.status).toBe("DRAFT");
    expect(saved.credits.map((c) => c.userId)).toEqual([id.p1]);
    const slug = saved.slug;
    await saveGame(await f.as(id.d1), team.a, { ...game("Bambaşka Bir Ad"), credits: [] }, IP);
    expect((await db.game.findUniqueOrThrow({ where: { id: gameId } })).slug).toBe(slug); // ad değişse de bağlantı değişmez
  });
  it("oyun kaydı olmadan teslim yapılamaz", async () => {
    await expect(submitVersion(await f.as(id.p3), team.b, { downloadUrl: "https://example.com/b.zip" }, IP)).rejects.toThrow(/Önce oyun bilgilerini/);
  });
  it("sürümler artarak numaralanır; eş zamanlı teslimler çakışmaz; son teslim kesin sürüm olur", async () => {
    const p1 = await f.as(id.p1);
    expect(await submitVersion(p1, team.a, { downloadUrl: "https://example.com/v1.zip", notes: "ilk" }, IP)).toBe(1);
    const results = await Promise.all([
      submitVersion(await f.as(id.p2), team.a, { downloadUrl: "https://example.com/v2.zip" }, IP),
      submitVersion(await f.as(id.d1), team.a, { downloadUrl: "https://example.com/v3.zip" }, IP),
    ]);
    expect([...results].sort()).toEqual([2, 3]);
    const g = await db.game.findUniqueOrThrow({ where: { teamId: team.a }, include: { submissions: true, finalSubmission: true } });
    expect(g.submissions.map((s) => s.version).sort()).toEqual([1, 2, 3]);
    expect(g.finalSubmission?.version).toBe(3);
    expect(g.status).toBe("SUBMITTED");
  });
  it("takım jüriye sunulacak sürümü seçebilir; başka takımın sürümünü seçemez", async () => {
    const g = await db.game.findUniqueOrThrow({ where: { teamId: team.a }, include: { submissions: true } });
    const v2 = g.submissions.find((s) => s.version === 2)!;
    await expect(pinFinal(await f.as(id.p3), team.b, v2.id, IP)).rejects.toThrow(/bu takıma ait değil/);
    await pinFinal(await f.as(id.p1), team.a, v2.id, IP);
    expect((await db.game.findUniqueOrThrow({ where: { id: g.id } })).finalSubmissionId).toBe(v2.id);
  });
  it("13 — süre dolduktan sonra teslim, sürüm seçimi ve oyun bilgisi değişikliği engellenir", async () => {
    await setWindow(-2 * DAY, -HOUR);
    const p1 = await f.as(id.p1);
    const g = await db.game.findUniqueOrThrow({ where: { teamId: team.a }, include: { submissions: true } });
    await expect(submitVersion(p1, team.a, { downloadUrl: "https://example.com/gec.zip" }, IP)).rejects.toThrow(/süresi doldu/);
    await expect(pinFinal(p1, team.a, g.submissions.find((s) => s.version === 1)!.id, IP)).rejects.toThrow(/süresi doldu/);
    await expect(saveGame(p1, team.a, game("Geç Değişiklik"), IP)).rejects.toThrow(/süresi doldu/);
    const after = await db.game.findUniqueOrThrow({ where: { id: g.id }, include: { submissions: true } });
    expect(after.submissions).toHaveLength(3);
    expect(after.title).toBe("Bambaşka Bir Ad");
  });
  it("organizatör süre dolduktan sonra kesin sürümü gerekçeyle değiştirebilir; kayda geçer", async () => {
    const g = await db.game.findUniqueOrThrow({ where: { teamId: team.a }, include: { submissions: true } });
    const v3 = g.submissions.find((s) => s.version === 3)!;
    await expect(overrideFinal(await f.as(id.p1), g.id, v3.id, "kendi isteğim", IP)).rejects.toThrow(/bulunamadı/);
    await overrideFinal(await f.as(id.org), g.id, v3.id, "Takım yanlış sürümü işaretlemiş", IP);
    expect((await db.game.findUniqueOrThrow({ where: { id: g.id } })).finalSubmissionId).toBe(v3.id);
    expect(await db.auditLog.count({ where: { action: "game.override_final", entityId: g.id } })).toBe(1);
  });
});

describe("süre uzatma", () => {
  it("yalnızca organizatör, gerekçeyle uzatır; uzatma kayda geçer ve teslim yeniden açılır", async () => {
    const newEnd = new Date(Date.now() + 2 * HOUR);
    await expect(extendDeadline(await f.as(id.p1), eventId, newEnd, "biraz daha süre", IP)).rejects.toThrow(/yetki/i);
    await expect(extendDeadline(await f.as(id.org), eventId, new Date(Date.now() - 2 * HOUR), "geçmişe uzatma", IP)).rejects.toThrow(/mevcut bitiş/);
    await expect(extendDeadline(await f.as(id.org), eventId, new Date(Date.now() + 10 * DAY), "sonuçtan sonra", IP)).rejects.toThrow(/sonuç açıklama/);
    await extendDeadline(await f.as(id.org), eventId, newEnd, "Elektrik kesintisi", IP);
    expect(await db.deadlineExtension.findFirstOrThrow({ where: { eventId } })).toMatchObject({ reason: "Elektrik kesintisi", actorId: id.org });
    expect(await submitVersion(await f.as(id.p1), team.a, { downloadUrl: "https://example.com/v4.zip" }, IP)).toBe(4);
  });
});

describe("yayınlama", () => {
  it("yayınlanmamış oyun herkese açık sorgularda görünmez", async () => {
    const g = await db.game.findUniqueOrThrow({ where: { teamId: team.a } });
    expect(await getPublishedGame(g.slug)).toBeNull();
    expect((await listPublishedGames(eventId)).length).toBe(0);
  });
  it("yalnızca organizatör yayınlar; teslimi olmayan oyun yayınlanamaz", async () => {
    const a = await db.game.findUniqueOrThrow({ where: { teamId: team.a } });
    await expect(setPublished(await f.as(id.p1), a.id, true, IP)).rejects.toThrow(/bulunamadı/);
    await expect(setPublished(await f.as(id.mentor), a.id, true, IP)).rejects.toThrow(/bulunamadı/);
    const bId = await saveGame(await f.as(id.p3), team.b, game("Teslimsiz Oyun"), IP);
    await expect(setPublished(await f.as(id.org), bId, true, IP)).rejects.toThrow(/Teslim edilmiş sürümü olmayan/);
    await setPublished(await f.as(id.org), a.id, true, IP);
  });
  it("yayınlanan oyun kalıcı sayfasında kesin sürümle görünür; e-posta gibi kişisel veri içermez", async () => {
    const a = await db.game.findUniqueOrThrow({ where: { teamId: team.a } });
    const pub = (await getPublishedGame(a.slug))!;
    expect(pub.finalSubmission?.version).toBe(4);
    expect(pub.team.name).toBe("A Takımı");
    expect(JSON.stringify(pub)).not.toMatch(/@ogr\.balikesir\.edu\.tr|studentNo|phone/);
    expect((await listPublishedGames(eventId)).map((g) => g.slug)).toEqual([a.slug]);
    await setPublished(await f.as(id.org), a.id, false, IP);
    expect(await getPublishedGame(a.slug)).toBeNull();
  });
});

describe("izleme ve ayrılan üye", () => {
  it("organizatör panosu görev, devlog, destek ve teslim durumunu özetler", async () => {
    await expect(getJamBoard(await f.as(id.mentor), eventId)).rejects.toThrow(/yetki/i);
    const board = await getJamBoard(await f.as(id.org), eventId);
    const a = board.teams.find((t) => t.id === team.a)!;
    expect(a.tasks).toEqual({ todo: 0, doing: 0, done: 1 });
    expect(a._count.devlogs).toBe(1);
    expect(a.openSupport).toBe(1);
    expect(a.game?.submissions).toHaveLength(4);
    expect(board.extensions).toHaveLength(1);
  });
  it("12 — etkinlikten ayrılan üye teslim yapamaz, görev ekleyemez", async () => {
    await removeParticipant(await f.as(id.org), eventId, id.p2, "Ayrıldı", IP);
    const gone = await f.as(id.p2);
    await expect(submitVersion(gone, team.a, { downloadUrl: "https://example.com/x.zip" }, IP)).rejects.toThrow(/bulunamadı/);
    await expect(createTask(gone, team.a, { title: "Hâlâ burada mıyım", assigneeId: null })).rejects.toThrow(/bulunamadı/);
    expect(await teamScope(gone, team.a)).toBeNull();
  });
});
