/**
 * Jüri değerlendirmesi, sonuçların kesinleştirilmesi/açıklanması ve halk oylaması — gerçek veritabanında.
 * Testler sırayla ilerleyen tek bir senaryodur (değerlendirme → oylama → kesinleştirme → açıklama).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  castVote, finalizeResults, getEvaluationForm, getJurorDashboard, getJuryBoard, getPublicResults, getTeamResult, getVoteBox, publicAwardsByGame,
  reopenEvaluation, retractVote, saveAwardCategories, saveEvaluation, saveJuryCriteria, saveVoteWindow, setSpecialAward, unfinalizeResults,
} from "@/server/services/jury";
import { createEvent } from "@/server/services/event-admin";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("jr");
const HOUR = 3_600_000;
const FEEDBACK = "Oynanış akıcı, tema iyi işlenmiş; ses tarafı geliştirilebilir.";
let eventId = "";
const id: Record<string, string> = {};
const game: Record<string, string> = {};
const team: Record<string, string> = {};
const crit: Record<string, string> = {};
const cat: Record<string, string> = {};
const voters: string[] = [];

async function makeGame(key: string, memberIds: string[], published: boolean, submittedAt: Date) {
  const t = await db.team.create({ data: { eventId, name: `Takım ${key}`, members: { create: memberIds.map((userId) => ({ eventId, userId, category: "PROGRAMMER" as const })) } } });
  const g = await db.game.create({ data: { eventId, teamId: t.id, slug: `${f.run}-${key}`, title: `Oyun ${key}`, description: "Entegrasyon testi oyunu.", status: published ? "PUBLISHED" : "SUBMITTED" } });
  const sub = await db.gameSubmission.create({ data: { gameId: g.id, version: 1, submittedById: memberIds[0], downloadUrl: "https://example.com/oyun.zip", createdAt: submittedAt } });
  await db.game.update({ where: { id: g.id }, data: { finalSubmissionId: sub.id } });
  team[key] = t.id;
  game[key] = g.id;
}
const scores = (oyn: number, tema: number, gor: number) => ({ [crit.oyn]: oyn, [crit.tema]: tema, [crit.gor]: gor });
const evaluate = async (juror: string, g: string, s: Record<string, number>, submit = true) => saveEvaluation(await f.as(id[juror]), game[g], { scores: s, feedback: FEEDBACK }, submit, IP);
const row = (juror: string, g: string) => db.juryEvaluation.findUnique({ where: { gameId_jurorId: { gameId: game[g], jurorId: id[juror] } }, include: { scores: true } });
const votesFor = (g: string) => db.publicVote.count({ where: { gameId: game[g] } });

beforeAll(async () => {
  eventId = await f.event("juri", { jamStart: new Date(Date.now() - 3 * DAY), jamEnd: new Date(Date.now() - HOUR), resultsAt: new Date(Date.now() + 2 * DAY) });
  for (const k of ["org", "j1", "j2", "jc", "outsider", "unverified"]) id[k] = await f.user(k, k === "unverified" ? { emailVerifiedAt: null } : {});
  id.admin = await f.user("admin", { isSystemAdmin: true });
  await f.member(eventId, id.org, "ORGANIZER");
  for (const k of ["j1", "j2", "jc"]) await f.member(eventId, id[k], "JURY");
  for (const k of ["p1", "p2", "p3", "p4"]) id[k] = await f.participant(eventId, k, "PROGRAMMER");
  await makeGame("a", [id.p1], true, new Date(Date.now() - 5 * HOUR));
  await makeGame("b", [id.p2], true, new Date(Date.now() - 4 * HOUR));
  await makeGame("c", [id.p3, id.jc], false, new Date(Date.now() - 3 * HOUR)); // jc bu takımın üyesi: çıkar çatışması
  // Teslimi olmayan oyun değerlendirmeye girmez
  const t = await db.team.create({ data: { eventId, name: "Takım teslimsiz", members: { create: [{ eventId, userId: id.p4, category: "PROGRAMMER" }] } } });
  team.d = t.id;
  game.d = (await db.game.create({ data: { eventId, teamId: t.id, slug: `${f.run}-d`, title: "Oyun d", description: "Teslim edilmemiş oyun." } })).id;
  for (let i = 0; i < 12; i++) voters.push(await f.user(`v${i}`));
});

afterAll(async () => {
  await db.game.deleteMany({ where: { eventId: { in: await db.event.findMany({ where: { slug: { startsWith: f.run } }, select: { id: true } }).then((e) => e.map((x) => x.id)) } } });
  await f.cleanup();
});

describe("jüri kriterleri", () => {
  const base = [
    { name: "Oynanış", weight: 50, minScore: 0, maxScore: 10 },
    { name: "Temaya uyum", weight: 30, minScore: 0, maxScore: 10 },
    { name: "Görsellik", weight: 20, minScore: 1, maxScore: 5 },
  ];
  it("15 — ağırlık toplamı 100 olmayan kriterler reddedilir, hiçbir şey kaydedilmez", async () => {
    const org = await f.as(id.org);
    await expect(saveJuryCriteria(org, eventId, [{ ...base[0], weight: 60 }, base[1], base[2]], IP)).rejects.toThrow(/toplamı 100/);
    await expect(saveJuryCriteria(org, eventId, [{ ...base[0], weight: 100 }, { ...base[1], weight: 0 }], IP)).rejects.toThrow(/0'dan büyük/);
    await expect(saveJuryCriteria(org, eventId, [{ ...base[0], weight: 100, minScore: 5, maxScore: 5 }], IP)).rejects.toThrow(/büyük olmalı/);
    expect(await db.juryCriterion.count({ where: { eventId } })).toBe(0);
  });
  it("kriterleri yalnızca organizatör yönetir", async () => {
    await expect(saveJuryCriteria(await f.as(id.j1), eventId, base, IP)).rejects.toThrow(/yetkiniz yok/);
    await expect(saveJuryCriteria(await f.as(id.outsider), eventId, base, IP)).rejects.toThrow(/yetkiniz yok/);
  });
  it("geçerli kriterler puan aralıkları ve ağırlıklarıyla kaydedilir", async () => {
    await saveJuryCriteria(await f.as(id.org), eventId, base, IP);
    const saved = await db.juryCriterion.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } });
    expect(saved.map((c) => [c.name, Number(c.weight), c.minScore, c.maxScore])).toEqual([["Oynanış", 50, 0, 10], ["Temaya uyum", 30, 0, 10], ["Görsellik", 20, 1, 5]]);
    [crit.oyn, crit.tema, crit.gor] = saved.map((c) => c.id);
  });
  it("başka etkinliğin kriteri bu etkinlik üzerinden değiştirilemez", async () => {
    const other = await f.event("baska");
    await f.member(other, id.org, "ORGANIZER");
    await expect(saveJuryCriteria(await f.as(id.org), other, [{ id: crit.oyn, name: "Ele geçirildi", weight: 100, minScore: 0, maxScore: 10 }], IP)).rejects.toThrow(/yetkiniz yok/);
    expect((await db.juryCriterion.findUniqueOrThrow({ where: { id: crit.oyn } })).name).toBe("Oynanış");
  });
  it("ödül kategorileri (çoklu) kaydedilir; geçersiz olan reddedilir", async () => {
    const org = await f.as(id.org);
    await expect(saveAwardCategories(org, eventId, [{ name: "En iyi ses", kind: "CRITERION", criterionId: "yok", places: 1 }], IP)).rejects.toThrow(/kriteri seçilmeli/);
    await saveAwardCategories(org, eventId, [
      { name: "Genel sıralama", kind: "RANKING", criterionId: null, places: 2 },
      { name: "En iyi görsel tasarım", kind: "CRITERION", criterionId: crit.gor, places: 1 },
      { name: "Halkın favorisi", kind: "PUBLIC_VOTE", criterionId: null, places: 1 },
      { name: "Jüri özel ödülü", kind: "SPECIAL", criterionId: null, places: 1 },
    ], IP);
    const saved = await db.awardCategory.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } });
    expect(saved.map((c) => c.kind)).toEqual(["RANKING", "CRITERION", "PUBLIC_VOTE", "SPECIAL"]);
    [cat.rank, cat.gor, cat.vote, cat.special] = saved.map((c) => c.id);
  });
  it("yeni etkinlik varsayılan jüri ayarlarıyla açılır; kopyalanan etkinlik kaynağın kriter ve ödüllerini alır", async () => {
    const org = await f.as(id.org);
    const fresh = await createEvent(org, { name: `Sıfırdan ${f.run}`, year: 2031 }, IP);
    const copy = await createEvent(org, { name: `Kopya ${f.run}`, year: 2031, copyFromId: eventId }, IP);
    try {
      const defaults = await db.juryCriterion.findMany({ where: { eventId: fresh.id } });
      expect(defaults.length).toBeGreaterThan(0);
      expect(defaults.reduce((sum, c) => sum + Number(c.weight), 0)).toBe(100);
      expect(await db.awardCategory.count({ where: { eventId: fresh.id } })).toBeGreaterThan(0);

      const criteria = await db.juryCriterion.findMany({ where: { eventId: copy.id }, orderBy: { sortOrder: "asc" } });
      expect(criteria.map((c) => [c.name, Number(c.weight), c.minScore, c.maxScore])).toEqual([["Oynanış", 50, 0, 10], ["Temaya uyum", 30, 0, 10], ["Görsellik", 20, 1, 5]]);
      const cats = await db.awardCategory.findMany({ where: { eventId: copy.id }, orderBy: { sortOrder: "asc" } });
      expect(cats.map((c) => [c.name, c.kind, c.places])).toEqual([["Genel sıralama", "RANKING", 2], ["En iyi görsel tasarım", "CRITERION", 1], ["Halkın favorisi", "PUBLIC_VOTE", 1], ["Jüri özel ödülü", "SPECIAL", 1]]);
      // Kriter ödülü, kaynağın değil YENİ etkinliğin kriterine bağlanır
      expect(cats[1].criterionId).toBe(criteria[2].id);
      expect(cats[1].criterionId).not.toBe(crit.gor);
    } finally {
      await db.event.deleteMany({ where: { id: { in: [fresh.id, copy.id] } } });
    }
  });
});

describe("bağımsız değerlendirme", () => {
  it("jüri üyesi olmayan kişi değerlendirme formunu göremez, puan veremez (varlığı da gizlenir)", async () => {
    for (const k of ["outsider", "org", "p1", "admin"]) {
      const u = await f.as(id[k]);
      await expect(getEvaluationForm(u, game.a), k).rejects.toThrow(/bulunamadı/);
      await expect(saveEvaluation(u, game.a, { scores: scores(10, 10, 5), feedback: FEEDBACK }, true, IP), k).rejects.toThrow(/bulunamadı/);
    }
    expect(await db.juryEvaluation.count({ where: { eventId } })).toBe(0);
  });
  it("jüri üyesi formu, kriterleri ve kesin sürümü görür; teslimi olmayan oyun listede yoktur", async () => {
    const form = await getEvaluationForm(await f.as(id.j1), game.a);
    expect(form.criteria.map((c) => c.name)).toEqual(["Oynanış", "Temaya uyum", "Görsellik"]);
    expect(form.game.finalSubmission?.version).toBe(1);
    expect(form.blocked).toBeNull();
    const [dash] = await getJurorDashboard(await f.as(id.j1));
    expect(dash.games.map((g) => g.title)).toEqual(["Oyun a", "Oyun b", "Oyun c"]);
    expect(dash).toMatchObject({ total: 3, done: 0 });
    await expect(getEvaluationForm(await f.as(id.j1), game.d)).rejects.toThrow(/bulunamadı/);
  });
  it("taslak eksik kriterle kaydedilir; aralık dışı ve yabancı kriter puanı reddedilir", async () => {
    const r = await saveEvaluation(await f.as(id.j1), game.a, { scores: { [crit.oyn]: 7 } }, false, IP);
    expect(r.total).toBe(35);
    expect((await row("j1", "a"))?.status).toBe("DRAFT");
    await expect(evaluate("j1", "a", scores(11, 5, 3), false)).rejects.toThrow(/0 ile 10/);
    await expect(evaluate("j1", "a", scores(5, 5, 0), false)).rejects.toThrow(/1 ile 5/);
    await expect(evaluate("j1", "a", { ...scores(5, 5, 3), yabanci: 5 }, false)).rejects.toThrow(/ait olmayan/);
    expect((await row("j1", "a"))?.scores).toHaveLength(1); // reddedilen istekler taslağı bozmadı
  });
  it("onay için tüm kriterler ve yazılı geri bildirim gerekir", async () => {
    await expect(evaluate("j1", "a", { [crit.oyn]: 10, [crit.tema]: 10 })).rejects.toThrow(/Eksik: Görsellik/);
    await expect(saveEvaluation(await f.as(id.j1), game.a, { scores: scores(10, 10, 5), feedback: "kısa" }, true, IP)).rejects.toThrow(/geri bildirim/);
    expect((await row("j1", "a"))?.status).toBe("DRAFT");
  });
  it("14 — bir jüri üyesi başka jürinin puanını değiştiremez: herkes yalnızca kendi satırını yazar", async () => {
    await evaluate("j1", "a", scores(10, 10, 5)); // j1 onayladı → 100
    await evaluate("j2", "a", scores(8, 8, 5)); // j2 aynı oyunu puanlıyor → 84
    const mine = await row("j1", "a");
    expect(mine?.status).toBe("SUBMITTED");
    expect(Object.fromEntries(mine!.scores.map((s) => [s.criterionId, s.score]))).toEqual(scores(10, 10, 5));
    expect(Object.fromEntries((await row("j2", "a"))!.scores.map((s) => [s.criterionId, s.score]))).toEqual(scores(8, 8, 5));
    expect(await db.juryEvaluation.count({ where: { gameId: game.a } })).toBe(2);
  });
  it("jüri üyesi yalnızca kendi durumunu görür; diğer jürilerin puanları ona dönmez", async () => {
    const [dash] = await getJurorDashboard(await f.as(id.j2));
    expect(dash.games.find((g) => g.title === "Oyun a")?.status).toBe("SUBMITTED");
    expect(dash.done).toBe(1);
    const form = await getEvaluationForm(await f.as(id.j2), game.a);
    expect(form.evaluation?.scores).toEqual(scores(8, 8, 5));
    expect(JSON.stringify(form)).not.toContain(id.j1);
  });
  it("onaylanan değerlendirme kilitlidir: sahibi de organizatör de puanı değiştiremez", async () => {
    await expect(evaluate("j1", "a", scores(1, 1, 1))).rejects.toThrow(/kilitlendi/);
    await expect(evaluate("j1", "a", scores(1, 1, 1), false)).rejects.toThrow(/kilitlendi/);
    expect(Object.fromEntries((await row("j1", "a"))!.scores.map((s) => [s.criterionId, s.score]))).toEqual(scores(10, 10, 5));
  });
  it("onaylı değerlendirme varken kriterler değiştirilemez (onaylananlar korunur)", async () => {
    await expect(saveJuryCriteria(await f.as(id.org), eventId, [{ id: crit.oyn, name: "Oynanış", weight: 100, minScore: 0, maxScore: 10 }], IP)).rejects.toThrow(/Onaylanmış 2 değerlendirme/);
    expect(await db.juryCriterion.count({ where: { eventId } })).toBe(3);
  });
  it("jüri üyesi kendi takımının oyununu değerlendiremez", async () => {
    await expect(evaluate("jc", "c", scores(10, 10, 5))).rejects.toThrow(/Kendi takımınızın/);
    const [dash] = await getJurorDashboard(await f.as(id.jc));
    expect(dash.games.find((g) => g.title === "Oyun c")?.conflict).toBe(true);
    expect(dash.total).toBe(2);
  });
  it("teslim süresi dolmadan değerlendirme yapılamaz", async () => {
    await db.event.update({ where: { id: eventId }, data: { jamEnd: new Date(Date.now() + HOUR) } });
    await expect(evaluate("j1", "b", scores(6, 6, 3))).rejects.toThrow(/teslim süresi dolunca/);
    await db.event.update({ where: { id: eventId }, data: { jamEnd: new Date(Date.now() - HOUR) } });
  });
});

describe("yeniden açma ve eksik takibi", () => {
  it("organizatör onaylı değerlendirmeyi gerekçeyle yeniden açar; başkası açamaz", async () => {
    const ev = (await row("j2", "a"))!;
    await expect(reopenEvaluation(await f.as(id.j1), ev.id, "merak ettim", IP)).rejects.toThrow(/bulunamadı/);
    await reopenEvaluation(await f.as(id.org), ev.id, "Jüri üyesi yanlış oyunu puanladığını bildirdi", IP);
    expect((await row("j2", "a"))?.status).toBe("DRAFT");
    const log = await db.auditLog.findFirst({ where: { action: "jury.reopen", entityId: ev.id } });
    expect(log?.meta).toMatchObject({ reason: "Jüri üyesi yanlış oyunu puanladığını bildirdi" });
    expect(await db.emailOutbox.count({ where: { to: { startsWith: f.run }, template: "jury_reopen" } })).toBe(1);
    await expect(reopenEvaluation(await f.as(id.org), ev.id, "ikinci kez", IP)).rejects.toThrow(/zaten taslak/);
    await evaluate("j2", "a", scores(8, 8, 5)); // düzeltip yeniden onaylar
    expect((await row("j2", "a"))?.status).toBe("SUBMITTED");
  });
  it("eksik değerlendirmeler izlenir; çıkar çatışması olan çift beklenmez", async () => {
    const board = await getJuryBoard(await f.as(id.org), eventId);
    // 3 jüri × 3 oyun = 9; jc×c beklenmez → 8; 2'si onaylı → 6 eksik
    expect(board.missing).toHaveLength(6);
    expect(board.missing).not.toContainEqual({ gameId: game.c, jurorId: id.jc });
    expect(board.games.map((g) => g.title)).toEqual(["Oyun a", "Oyun b", "Oyun c"]);
    await expect(getJuryBoard(await f.as(id.j1), eventId)).rejects.toThrow(/yetkiniz yok/);
  });
  it("eksik varken sonuçlar kesinleştirilemez; hiç değerlendirilmemiş oyun varsa gerekçeyle de olmaz", async () => {
    const org = await f.as(id.org);
    await expect(finalizeResults(org, eventId, { allowIncomplete: false }, IP)).rejects.toThrow(/6 değerlendirme eksik/);
    await expect(finalizeResults(org, eventId, { allowIncomplete: true }, IP)).rejects.toThrow(/gerekçe yazın/);
    await expect(finalizeResults(org, eventId, { allowIncomplete: true, note: "Süre yetmedi" }, IP)).rejects.toThrow(/Onaylı değerlendirmesi olmayan oyun/);
    expect((await db.event.findUniqueOrThrow({ where: { id: eventId } })).resultsFinalizedAt).toBeNull();
    expect(await db.gameResult.count({ where: { eventId } })).toBe(0);
  });
  it("kalan değerlendirmeler tamamlanır", async () => {
    await evaluate("jc", "a", scores(9, 9, 5)); // 92 → a ortalaması (100+84+92)/3 = 92
    await evaluate("j1", "b", scores(6, 6, 3)); // 58
    await evaluate("j2", "b", scores(8, 4, 3)); // 62
    await evaluate("jc", "b", scores(7, 5, 3)); // 60 → b ortalaması 60
    await evaluate("j1", "c", scores(6, 6, 3)); // 58
    await evaluate("j2", "c", scores(8, 4, 3)); // 62 → c ortalaması 60 (b ile her kriterde eşit)
    expect((await getJuryBoard(await f.as(id.org), eventId)).missing).toEqual([]);
  });
});

describe("halkın favorisi oylaması", () => {
  it("oylama penceresi geçersizse reddedilir; pencere açılmadan oy kullanılamaz", async () => {
    const org = await f.as(id.org);
    await expect(saveVoteWindow(org, eventId, new Date(Date.now() + DAY), new Date(Date.now() + HOUR), IP)).rejects.toThrow(/sonra olmalı/);
    await expect(castVote(await f.as(voters[0]), game.a, IP)).rejects.toThrow(/halk oylaması yok/);
    await saveVoteWindow(org, eventId, new Date(Date.now() + HOUR), new Date(Date.now() + DAY), IP);
    await expect(castVote(await f.as(voters[0]), game.a, IP)).rejects.toThrow(/henüz başlamadı/);
    await saveVoteWindow(org, eventId, new Date(Date.now() - HOUR), new Date(Date.now() + DAY), IP);
    expect(await db.publicVote.count({ where: { eventId } })).toBe(0);
  });
  it("mükerrer oy engellenir: aynı hesabın ikinci oyu yeni oy değil, oy değişikliğidir", async () => {
    const v = await f.as(voters[0]);
    await castVote(v, game.a, IP);
    await castVote(v, game.a, IP);
    expect(await db.publicVote.count({ where: { eventId, userId: voters[0] } })).toBe(1);
    await castVote(v, game.b, IP);
    expect(await db.publicVote.count({ where: { eventId, userId: voters[0] } })).toBe(1);
    expect([await votesFor("a"), await votesFor("b")]).toEqual([0, 1]);
    const box = await getVoteBox(v, { id: game.a, eventId });
    expect(box).toMatchObject({ state: "open", votedThis: false, votedOther: "Oyun b" });
  });
  it("kötüye kullanım engellenir: kendi takımına, yayınlanmamış oyuna, doğrulanmamış hesapla oy verilemez", async () => {
    await expect(castVote(await f.as(id.p1), game.a, IP)).rejects.toThrow(/Kendi takımınızın/);
    await expect(castVote(await f.as(voters[1]), game.c, IP)).rejects.toThrow(/bulunamadı/); // yayınlanmamış
    await expect(castVote(await f.as(id.unverified), game.a, IP)).rejects.toThrow(/doğrulayın/);
    expect(await db.publicVote.count({ where: { eventId } })).toBe(1);
  });
  it("kısa sürede çok sayıda oy değiştirme sınırlandırılır", async () => {
    const v = await f.as(voters[1]);
    for (let i = 0; i < 10; i++) await castVote(v, i % 2 ? game.a : game.b, IP);
    await expect(castVote(v, game.a, IP)).rejects.toThrow(/çok fazla oy/);
    expect(await db.publicVote.count({ where: { eventId, userId: voters[1] } })).toBe(1);
    await retractVote(v, eventId, IP);
    expect(await db.publicVote.count({ where: { eventId, userId: voters[1] } })).toBe(0);
  });
  it("24 — eş zamanlı oylar tutarlı kalır: kişi başı tek oy, toplam = oy veren kişi sayısı", async () => {
    await db.publicVote.deleteMany({ where: { eventId } });
    const users = await Promise.all(voters.slice(2).map((v) => f.as(v))); // 10 kişi
    const results = await Promise.allSettled([
      ...users.slice(0, 7).map((u) => castVote(u, game.b, IP)), // 7 kişi b'ye
      ...users.slice(7).map((u) => castVote(u, game.a, IP)), // 3 kişi a'ya
      // Aynı üç kişi aynı anda birden fazla istek gönderiyor (çift tıklama / betik)
      ...users.slice(0, 3).flatMap((u) => [castVote(u, game.b, IP), castVote(u, game.b, IP), castVote(u, game.b, IP)]),
    ]);
    expect(results.filter((r) => r.status === "rejected")).toEqual([]);
    const rows = await db.publicVote.findMany({ where: { eventId }, select: { userId: true } });
    expect(rows).toHaveLength(10);
    expect(new Set(rows.map((r) => r.userId)).size).toBe(10);
    expect([await votesFor("a"), await votesFor("b")]).toEqual([3, 7]);
    // Aynı anda farklı oyunlara giden iki istek: sonuçta yine tek oy kalır
    await Promise.all([castVote(users[9], game.a, IP), castVote(users[9], game.b, IP)]);
    expect(await db.publicVote.count({ where: { eventId, userId: users[9].id } })).toBe(1);
    expect((await votesFor("a")) + (await votesFor("b"))).toBe(10);
    await castVote(users[9], game.a, IP); // sonraki testler için bilinen duruma getir: a=3, b=7
    expect([await votesFor("a"), await votesFor("b")]).toEqual([3, 7]);
  });
});

describe("sonuçların kesinleştirilmesi ve açıklanması", () => {
  it("halk oylaması sürerken sonuçlar kesinleştirilemez", async () => {
    await expect(finalizeResults(await f.as(id.org), eventId, { allowIncomplete: false }, IP)).rejects.toThrow(/Halk oylaması bitmeden/);
    await db.event.update({ where: { id: eventId }, data: { voteEndsAt: new Date(Date.now() - 1000) } });
    await expect(castVote(await f.as(voters[0]), game.a, IP)).rejects.toThrow(/sona erdi/);
  });
  it("özel ödül gerekçeyle verilir", async () => {
    const org = await f.as(id.org);
    await expect(setSpecialAward(org, cat.special, game.c, undefined, IP)).rejects.toThrow(/gerekçe/);
    await expect(setSpecialAward(org, cat.rank, game.c, "olmaz", IP)).rejects.toThrow(/otomatik hesaplanır/);
    await expect(setSpecialAward(await f.as(id.j1), cat.special, game.c, "jüri veremez", IP)).rejects.toThrow(/bulunamadı/);
    await setSpecialAward(org, cat.special, game.c, "Tek kişilik ekipten beklenmedik derinlik", IP);
    expect(await db.award.count({ where: { categoryId: cat.special, gameId: game.c } })).toBe(1);
  });
  it("yalnızca organizatör kesinleştirir; nihai puan, sıra, eşitlik kuralı ve ödüller yazılır", async () => {
    await expect(finalizeResults(await f.as(id.j1), eventId, { allowIncomplete: false }, IP)).rejects.toThrow(/yetkiniz yok/);
    const r = await finalizeResults(await f.as(id.org), eventId, { allowIncomplete: false }, IP);
    expect(r.games).toBe(3);
    const results = await db.gameResult.findMany({ where: { eventId }, orderBy: { rank: "asc" } });
    expect(results.map((x) => [x.gameId, x.rank, Number(x.finalScore), x.jurorCount])).toEqual([[game.a, 1, 92, 3], [game.b, 2, 60, 3], [game.c, 3, 60, 2]]);
    // b ve c hem nihai puanda hem tüm kriter ortalamalarında eşit; halk oyu ayırdı
    expect(results[1].tieBreak).toBe("halk oyu sayısı");
    expect(results[2].tieBreak).toBe("halk oyu sayısı");
    expect(results[0].tieBreak).toBeNull();
    expect(results[1].voteCount).toBe(7);

    const awards = await db.award.findMany({ where: { category: { eventId } }, select: { categoryId: true, gameId: true, place: true, value: true } });
    const of = (c: string) => awards.filter((a) => a.categoryId === c).map((a) => [a.gameId, a.place, a.value === null ? null : Number(a.value)]).sort();
    expect(of(cat.rank)).toEqual([[game.a, 1, 92], [game.b, 2, 60]].sort());
    expect(of(cat.gor)).toEqual([[game.a, 1, 100]]);
    expect(of(cat.vote)).toEqual([[game.b, 1, 7]]);
    expect(of(cat.special)).toEqual([[game.c, 1, null]]); // elle verilen ödül korundu
    await expect(finalizeResults(await f.as(id.org), eventId, { allowIncomplete: false }, IP)).rejects.toThrow(/zaten kesinleştirildi/);
  });
  it("planlanan zamandan önce sonuçlar hiçbir genel sorguda dönmez", async () => {
    expect(await getPublicResults(eventId)).toBeNull();
    expect((await publicAwardsByGame([game.a, game.b, game.c])).size).toBe(0);
    expect(await getTeamResult(await f.as(id.p1), team.a)).toMatchObject({ visible: false, finalized: true });
    expect(JSON.stringify(await getTeamResult(await f.as(id.p1), team.a))).not.toContain("92");
  });
  it("kesinleşen sonuçtan sonra puan, kriter, kategori ve oy değiştirilemez", async () => {
    const org = await f.as(id.org);
    await expect(evaluate("j1", "a", scores(1, 1, 1))).rejects.toThrow(/kesinleştirildi/);
    await expect(reopenEvaluation(org, (await row("j1", "a"))!.id, "geç kalındı", IP)).rejects.toThrow(/kesinleştirildi/);
    await expect(saveJuryCriteria(org, eventId, [{ name: "Yeni", weight: 100, minScore: 0, maxScore: 10 }], IP)).rejects.toThrow(/kesinleştirildi/);
    await expect(saveAwardCategories(org, eventId, [], IP)).rejects.toThrow(/kesinleştirildi/);
    await expect(saveVoteWindow(org, eventId, new Date(Date.now() - HOUR), new Date(Date.now() + DAY), IP)).rejects.toThrow(/kesinleştirildi/);
    await expect(castVote(await f.as(voters[0]), game.a, IP)).rejects.toThrow(/sona erdi/);
    expect(Number((await db.gameResult.findUniqueOrThrow({ where: { gameId: game.a } })).finalScore)).toBe(92);
  });
  it("açıklanmadan önce kesinleştirme gerekçeyle geri alınabilir ve yeniden yapılabilir", async () => {
    const org = await f.as(id.org);
    await expect(unfinalizeResults(await f.as(id.j1), eventId, "jüri geri alamaz", IP)).rejects.toThrow(/yetkiniz yok/);
    await unfinalizeResults(org, eventId, "Bir değerlendirme düzeltilecek", IP);
    expect(await db.gameResult.count({ where: { eventId } })).toBe(0);
    expect(await db.award.count({ where: { category: { eventId } } })).toBe(1); // yalnızca özel ödül kaldı
    await finalizeResults(org, eventId, { allowIncomplete: false }, IP);
    expect(await db.gameResult.count({ where: { eventId } })).toBe(3);
    expect(await db.auditLog.count({ where: { entityId: eventId, action: { in: ["results.finalize", "results.unfinalize"] } } })).toBe(3);
  });
  it("planlanan zaman gelince sonuçlar herkese açılır; kişisel veri ve jüri kimliği içermez", async () => {
    await db.event.update({ where: { id: eventId }, data: { resultsAt: new Date(Date.now() - 1000) } });
    const pub = (await getPublicResults(eventId))!;
    expect(pub.results.map((r) => [r.game.title, r.rank])).toEqual([["Oyun a", 1], ["Oyun b", 2], ["Oyun c", 3]]);
    expect(pub.categories.map((c) => [c.name, c.awards.map((a) => a.game.title)])).toEqual([
      ["Genel sıralama", ["Oyun a", "Oyun b"]], ["En iyi görsel tasarım", ["Oyun a"]], ["Halkın favorisi", ["Oyun b"]], ["Jüri özel ödülü", ["Oyun c"]],
    ]);
    const json = JSON.stringify(pub);
    for (const secret of [id.j1, id.j2, "@ogr.balikesir.edu.tr", FEEDBACK]) expect(json).not.toContain(secret);
    const byGame = await publicAwardsByGame([game.a, game.b, game.c]);
    expect(byGame.get(game.a)?.map((a) => a.category)).toEqual(["Genel sıralama", "En iyi görsel tasarım"]);
  });
  it("açıklanan sonuç geri alınamaz, özel ödül değiştirilemez", async () => {
    const org = await f.as(id.org);
    await expect(unfinalizeResults(org, eventId, "vazgeçtik", IP)).rejects.toThrow(/Açıklanmış sonuçlar geri alınamaz/);
    await expect(setSpecialAward(org, cat.special, game.a, "değiştirelim", IP)).rejects.toThrow(/Açıklanmış sonuçlar değiştirilemez/);
    expect(await db.award.count({ where: { categoryId: cat.special, gameId: game.c } })).toBe(1);
  });
  it("takım kendi sonucunu ve jüri geri bildirimini (jüri adı olmadan) görür; ilgisiz kişi göremez", async () => {
    const mine = await getTeamResult(await f.as(id.p1), team.a);
    expect(mine).toMatchObject({ visible: true, totalGames: 3 });
    expect(mine && "result" in mine && mine.result?.rank).toBe(1);
    expect(mine && "feedback" in mine && mine.feedback).toHaveLength(3);
    expect(JSON.stringify(mine)).not.toContain(id.j1);
    expect(await getTeamResult(await f.as(id.outsider), team.a)).toBeNull();
    expect(await getTeamResult(await f.as(id.p2), team.a)).toBeNull(); // başka takımın üyesi
  });
});
