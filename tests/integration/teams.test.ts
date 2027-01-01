/**
 * Yaratıcı girdiler ve takım oluşturma — servis katmanı gerçek veritabanına karşı.
 * Kurgu: 2 takım × (2 programcı + 1 tasarımcı) = 4 programcı + 2 tasarımcı; ayrıca 1 fazla programcı.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyGeneration, creativeStatus, getTeamForViewer, moveMember, myCreativeInputs, postToTeam, previewTeams, removeParticipant,
  saveCreativeFields, saveTeamConfig, submitCreativeInputs, updateTeamProfile,
} from "@/server/services/teams";
import { DAY, IP, createFactory, db } from "../support/factory";

const f = createFactory("tm");
let eventId = "";
const id: Record<string, string> = {};
let fields: { id: string; type: string; label: string }[] = [];

beforeAll(async () => {
  eventId = await f.event("takim", { teamCount: 2, teamProgrammers: 2, teamDesigners: 1, creativeDeadline: new Date(Date.now() + DAY) });
  id.org = await f.user("org");
  await f.member(eventId, id.org, "ORGANIZER");
  id.outsider = await f.user("outsider");
  for (const k of ["p1", "p2", "p3", "p4", "p5"]) id[k] = await f.participant(eventId, k, "PROGRAMMER");
  for (const k of ["d1", "d2"]) id[k] = await f.participant(eventId, k, "DESIGNER");
  await db.creativeField.createMany({
    data: [
      { eventId, label: "Kavram", type: "CONCEPT", sortOrder: 0 },
      { eventId, label: "Renk", type: "COLOR", sortOrder: 1 },
      { eventId, label: "Cümle", type: "SENTENCE", sortOrder: 2 },
    ],
  });
  fields = await db.creativeField.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } });
});
afterAll(() => f.cleanup());

const values = (concept: string, color: string, sentence: string) => ({ [fields[0].id]: concept, [fields[1].id]: color, [fields[2].id]: sentence });

describe("yaratıcı girdiler", () => {
  it("katılımcı olmayan girdi veremez", async () => {
    await expect(submitCreativeInputs(await f.as(id.outsider), eventId, values("Zaman", "#112233", "Her şey bir tuşla başladı."), IP)).rejects.toThrow(/katılımcı/i);
    await expect(submitCreativeInputs(await f.as(id.org), eventId, values("Zaman", "#112233", "Her şey bir tuşla başladı."), IP)).rejects.toThrow(/katılımcı/i);
  });
  it("geçersiz girdi alan bazında hata verir ve hiçbir şey kaydedilmez", async () => {
    const res = await submitCreativeInputs(await f.as(id.p1), eventId, values("Zaman", "kırmızı", "kısa"), IP);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(Object.keys(res.errors).sort()).toEqual([fields[1].id, fields[2].id].sort());
    expect((await myCreativeInputs(id.p1, eventId)).size).toBe(0);
  });
  it("geçerli girdiler kaydedilir, son tarihe kadar düzenlenebilir; boş bırakılan alan silinir", async () => {
    expect(await submitCreativeInputs(await f.as(id.p1), eventId, values("Zaman", "#AABBCC", "Her şey bir tuşla başladı."), IP)).toMatchObject({ ok: true, saved: 3, total: 3 });
    expect(await submitCreativeInputs(await f.as(id.p1), eventId, values("Yankı", "#aabbcc", ""), IP)).toMatchObject({ ok: true, saved: 2 });
    const mine = await myCreativeInputs(id.p1, eventId);
    expect(mine.get(fields[0].id)).toBe("Yankı");
    expect(mine.get(fields[1].id)).toBe("#aabbcc"); // renk küçük harfe indirgenir
    expect(mine.has(fields[2].id)).toBe(false);
  });
  it("eksik girdi takibi sayıları verir ama içerik sızdırmaz", async () => {
    await submitCreativeInputs(await f.as(id.d1), eventId, values("Gölge", "#000000", "Karanlıkta bir ışık yanar."), IP);
    const status = await creativeStatus(await f.as(id.org), eventId);
    expect(status.total).toBe(3);
    expect(status.rows.find((r) => r.id === id.p1)?.filled).toBe(2);
    expect(status.rows.find((r) => r.id === id.d1)?.filled).toBe(3);
    expect(status.rows.find((r) => r.id === id.p2)?.filled).toBe(0);
    expect(JSON.stringify(status)).not.toMatch(/Yankı|Gölge|aabbcc/);
    await expect(creativeStatus(await f.as(id.p1), eventId)).rejects.toThrow(/yetki/i);
  });
  it("girdi verilmiş alan silinemez ve türü değiştirilemez", async () => {
    const org = await f.as(id.org);
    const keep = fields.map(({ id: fid, label, type }) => ({ id: fid, label, type: type as "CONCEPT" }));
    await expect(saveCreativeFields(org, eventId, null, [{ ...keep[0], remove: true }, keep[1], keep[2]], IP)).rejects.toThrow(/silinemez/);
    await expect(saveCreativeFields(org, eventId, null, [{ ...keep[0], type: "SENTENCE" }, keep[1], keep[2]], IP)).rejects.toThrow(/türü değiştirilemez/);
    expect(await db.creativeField.count({ where: { eventId } })).toBe(3);
  });
  it("son tarih geçince girdi düzenlenemez", async () => {
    await db.event.update({ where: { id: eventId }, data: { creativeDeadline: new Date(Date.now() - 1000) } });
    await expect(submitCreativeInputs(await f.as(id.p2), eventId, values("Geç", "#111111", "Bu girdi çok geç kaldı."), IP)).rejects.toThrow(/son tarihi geçti/);
    await db.event.update({ where: { id: eventId }, data: { creativeDeadline: new Date(Date.now() + DAY) } });
    await submitCreativeInputs(await f.as(id.p2), eventId, values("Pusula", "#ff0000", "Kuzey her zaman aynı yerde değildir."), IP);
  });
});

describe("takım oluşturma", () => {
  it("yalnızca organizatör ön izleme oluşturabilir", async () => {
    await expect(previewTeams(await f.as(id.p1), eventId, IP)).rejects.toThrow(/yetki/i);
  });
  it("10 — yetersiz tasarımcıda takım üretilmez, ön izleme kaydı da oluşmaz", async () => {
    const org = await f.as(id.org);
    await saveTeamConfig(org, eventId, { teamCount: 3, programmers: 1, designers: 1 }, IP); // 3 tasarımcı gerekir, 2 var
    await expect(previewTeams(org, eventId, IP)).rejects.toThrow(/Yetersiz tasarımcı: 3 takım için 3 gerekli, 2 mevcut/);
    expect(await db.team.count({ where: { eventId } })).toBe(0);
    expect(await db.teamGeneration.count({ where: { eventId } })).toBe(0);
    await saveTeamConfig(org, eventId, { teamCount: 2, programmers: 2, designers: 1 }, IP);
  });
  it("ön izleme takım oluşturmaz; ön izlemeden sonra katılımcı ayrılırsa uygulama engellenir", async () => {
    const org = await f.as(id.org);
    const genId = await previewTeams(org, eventId, IP);
    expect(await db.team.count({ where: { eventId } })).toBe(0);
    const gen = await db.teamGeneration.findUniqueOrThrow({ where: { id: genId } });
    const inPreview = (gen.result as { teams: { memberIds: string[] }[] }).teams[0].memberIds[0];
    const extra = await f.participant(eventId, "gecici", "PROGRAMMER"); // ön izlemede olmayan biri
    void extra;
    await removeParticipant(org, eventId, inPreview, "Kamptan ayrıldı", IP);
    await expect(applyGeneration(org, genId, IP)).rejects.toThrow(/yeniden oluşturun/i);
    expect(await db.team.count({ where: { eventId } })).toBe(0);
  });
  it("ayar değişince eski ön izleme uygulanamaz", async () => {
    const org = await f.as(id.org);
    const genId = await previewTeams(org, eventId, IP);
    await saveTeamConfig(org, eventId, { teamCount: 2, programmers: 1, designers: 1 }, IP);
    await expect(applyGeneration(org, genId, IP)).rejects.toThrow(/ayarları ön izlemeden sonra değişti/);
    await saveTeamConfig(org, eventId, { teamCount: 2, programmers: 2, designers: 1 }, IP);
  });
  it("uygulama: her takımda 2 programcı + 1 tasarımcı; herkes tek takımda; geçmişe yazılır", async () => {
    const org = await f.as(id.org);
    const genId = await previewTeams(org, eventId, IP);
    expect(await applyGeneration(org, genId, IP)).toBe(2);
    const teams = await db.team.findMany({ where: { eventId }, include: { members: true } });
    expect(teams).toHaveLength(2);
    for (const t of teams) {
      expect(t.members.filter((m) => m.category === "PROGRAMMER")).toHaveLength(2);
      expect(t.members.filter((m) => m.category === "DESIGNER")).toHaveLength(1);
    }
    const all = teams.flatMap((t) => t.members.map((m) => m.userId));
    expect(new Set(all).size).toBe(6);
    expect((await db.event.findUniqueOrThrow({ where: { id: eventId } })).teamsPublishedAt).not.toBeNull();
    await expect(applyGeneration(org, genId, IP)).rejects.toThrow(/zaten uygulanmış/);
    expect(await db.teamGeneration.count({ where: { eventId, appliedAt: { not: null } } })).toBe(1);
  });
  it("bir katılımcı veritabanı seviyesinde ikinci bir takıma eklenemez", async () => {
    const [a, b] = await db.team.findMany({ where: { eventId }, include: { members: true } });
    const someone = a.members[0];
    await expect(db.teamMember.create({ data: { teamId: b.id, eventId, userId: someone.userId, category: someone.category } })).rejects.toMatchObject({ code: "P2002" });
  });
});

describe("takım gizliliği", () => {
  it("yaratıcı girdiler yalnızca ilgili takım içinde görünür", async () => {
    const teams = await db.team.findMany({ where: { eventId }, include: { members: true } });
    for (const team of teams) {
      const viewer = await f.as(team.members[0].userId);
      const view = (await getTeamForViewer(viewer, team.id))!;
      const memberIds = new Set(team.members.map((m) => m.userId));
      expect(view.access.member).toBe(true);
      expect(view.inputs.every((i) => memberIds.has(i.userId))).toBe(true); // başka takımın girdisi yok
    }
    // Girdi vermiş biri (d1) kendi takımının panosunda görünür
    const d1Team = teams.find((t) => t.members.some((m) => m.userId === id.d1))!;
    const mate = d1Team.members.find((m) => m.userId !== id.d1)!;
    const view = (await getTeamForViewer(await f.as(mate.userId), d1Team.id))!;
    expect(view.inputs.some((i) => i.userId === id.d1 && i.value === "Gölge")).toBe(true);
  });
  it("başka takımın sayfası açılamaz; dışarıdan biri hiçbir takımı göremez", async () => {
    const [a, b] = await db.team.findMany({ where: { eventId }, include: { members: true } });
    expect(await getTeamForViewer(await f.as(a.members[0].userId), b.id)).toBeNull();
    expect(await getTeamForViewer(await f.as(id.outsider), a.id)).toBeNull();
  });
  it("organizatör profili görür ama özel çalışma alanını ve girdileri göremez, yazamaz", async () => {
    const [a] = await db.team.findMany({ where: { eventId }, include: { members: true } });
    await postToTeam(await f.as(a.members[0].userId), a.id, "Gizli plan: platform oyunu");
    const view = (await getTeamForViewer(await f.as(id.org), a.id))!;
    expect(view.access).toEqual({ member: false, organizer: true, mentor: false });
    expect(view.posts).toEqual([]);
    expect(view.inputs).toEqual([]);
    await expect(postToTeam(await f.as(id.org), a.id, "merhaba")).rejects.toThrow(/takım üyeleri/);
    await expect(postToTeam(await f.as(id.outsider), a.id, "merhaba")).rejects.toThrow(/takım üyeleri/);
  });
  it("takım adı etkinlik içinde benzersizdir; üye olmayan profili değiştiremez", async () => {
    const [a, b] = await db.team.findMany({ where: { eventId }, include: { members: true }, orderBy: { name: "asc" } });
    await updateTeamProfile(await f.as(a.members[0].userId), a.id, { name: "Piksel Korsanları" }, IP);
    await expect(updateTeamProfile(await f.as(b.members[0].userId), b.id, { name: "Piksel Korsanları" }, IP)).rejects.toThrow(/aynı adda/);
    await expect(updateTeamProfile(await f.as(b.members[0].userId), a.id, { name: "Ele Geçirildi" }, IP)).rejects.toThrow(/yetki/i);
  });
});

describe("manuel değişiklik ve ayrılma", () => {
  it("taşıma yalnızca organizatörce, gerekçeyle yapılır ve geçmişe yazılır", async () => {
    const [a, b] = await db.team.findMany({ where: { eventId }, include: { members: true }, orderBy: { name: "asc" } });
    const mover = a.members.find((m) => m.category === "PROGRAMMER")!;
    await expect(moveMember(await f.as(mover.userId), eventId, mover.userId, b.id, "Kendi isteğim", IP)).rejects.toThrow(/yetki/i);
    await moveMember(await f.as(id.org), eventId, mover.userId, b.id, "Dengeyi sağlamak için", IP);
    expect((await db.teamMember.findUniqueOrThrow({ where: { eventId_userId: { eventId, userId: mover.userId } } })).teamId).toBe(b.id);
    const change = await db.teamChange.findFirstOrThrow({ where: { eventId, userId: mover.userId, toTeam: b.name } });
    expect(change).toMatchObject({ fromTeam: a.name, reason: "Dengeyi sağlamak için", actorId: id.org });
    // Taşınan kişi artık eski takımın alanını göremez, yenisini görür
    expect(await getTeamForViewer(await f.as(mover.userId), a.id)).toBeNull();
    expect((await getTeamForViewer(await f.as(mover.userId), b.id))?.access.member).toBe(true);
  });
  it("başka etkinliğin takımına taşıma reddedilir", async () => {
    const otherEvent = await f.event("baska");
    const foreign = await db.team.create({ data: { eventId: otherEvent, name: "Yabancı" } });
    const someone = await db.teamMember.findFirstOrThrow({ where: { eventId } });
    await expect(moveMember(await f.as(id.org), eventId, someone.userId, foreign.id, "yanlış hedef", IP)).rejects.toThrow(/bu etkinliğe ait değil/);
  });
  it("12 — ayrılan üyenin yetkileri hemen güncellenir", async () => {
    const m = await db.teamMember.findFirstOrThrow({ where: { eventId } });
    expect((await getTeamForViewer(await f.as(m.userId), m.teamId))?.access.member).toBe(true);
    await removeParticipant(await f.as(id.org), eventId, m.userId, "Etkinlikten ayrıldı", IP);

    const after = await f.as(m.userId); // bir sonraki istekte roller yeniden okunur
    expect(after.memberships.some((x) => x.eventId === eventId)).toBe(false);
    expect(await getTeamForViewer(after, m.teamId)).toBeNull();
    await expect(postToTeam(after, m.teamId, "hâlâ burada mıyım?")).rejects.toThrow(/takım üyeleri/);
    await expect(submitCreativeInputs(after, eventId, {}, IP)).rejects.toThrow(/katılımcı/i);
    expect((await db.application.findUniqueOrThrow({ where: { eventId_userId: { eventId, userId: m.userId } } })).status).toBe("WITHDRAWN");
  });
  it("Game Jam başladıktan sonra takımlar toptan yeniden oluşturulamaz", async () => {
    const org = await f.as(id.org);
    // Ayrılmalar sonrası kuralı sağlayacak kadar katılımcı kalsın diye kural küçültülür
    await saveTeamConfig(org, eventId, { teamCount: 1, programmers: 1, designers: 1 }, IP);
    const genId = await previewTeams(org, eventId, IP);
    await db.event.update({ where: { id: eventId }, data: { jamStart: new Date(Date.now() - 1000) } });
    await expect(applyGeneration(org, genId, IP)).rejects.toThrow(/Game Jam başladı/);
    expect(await db.team.count({ where: { eventId } })).toBe(2); // mevcut takımlar yerinde
  });
});
