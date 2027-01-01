/**
 * Eğitim aşamasındaki demo etkinliği için zengin sentetik veri:
 * onaylı katılımcılar, değerlendirilmiş başvurular, eğitimler, yoklama, hakediş ve yaratıcı girdiler.
 * Tüm kişiler uydurmadır (GERÇEK ÖĞRENCİ VERİSİ YOK). Etkinlikte başvuru varsa hiçbir şey yapmaz.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";

const PROGRAMMERS = ["Arda Yıldız", "Elif Kaya", "Kerem Demir", "Zeynep Şahin", "Emre Çelik", "Defne Aydın", "Burak Koç", "İrem Arslan", "Onur Polat", "Ceren Güneş", "Tuna Aksoy", "Melis Erdem"];
const DESIGNERS = ["Nehir Özkan", "Kaan Yavuz", "Azra Bulut", "Deniz Tekin", "Lara Öztürk", "Mete Karaca"];
const NOT_SELECTED: [string, "WAITLISTED" | "REJECTED", "PROGRAMMER" | "DESIGNER"][] = [
  ["Sarp Uçar", "WAITLISTED", "PROGRAMMER"], ["Ece Doğan", "WAITLISTED", "DESIGNER"],
  ["Batu Şimşek", "REJECTED", "PROGRAMMER"], ["Nil Çakır", "REJECTED", "PROGRAMMER"],
];
const CONCEPTS = ["Yankı", "Kayıp anahtar", "Gölge", "Pusula", "Kış uykusu", "Çatlak", "Fener", "Dönence", "Sis", "Kök", "Kıvılcım", "Sessizlik", "Ayna", "Göç", "Zemberek", "Pas"];
const COLORS = ["#f97316", "#ec4899", "#22d3ee", "#8b5cf6", "#22c55e", "#facc15", "#ef4444", "#0ea5e9", "#14b8a6", "#f43f5e"];
const SENTENCES = [
  "Kar yağarken kimse ayak izlerini saklayamaz.", "Her kapı, kapanmadan önce bir şey fısıldar.", "Saat geri sayarken şehir uyanır.",
  "En küçük ışık, en uzun gölgeyi yapar.", "Harita yanlışsa yol doğrudur.", "Buz erimeden önce son bir şarkı söyler.",
];

const DAY = 86_400_000;
const atBase = (days: number, hour: number) => {
  const d = new Date(Date.now() + days * DAY);
  d.setHours(hour, 0, 0, 0);
  return d;
};
const at = atBase;
const slug = (s: string) => s.toLocaleLowerCase("tr").replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[c]!).replace(/[^a-z]+/g, ".");

export async function seedCampDemo(
  db: PrismaClient,
  eventId: string,
  staff: { organizerId: string; instructorId: string; assistantId: string },
  passwordHash: string,
) {
  if ((await db.application.count({ where: { eventId } })) > 0) return false;
  const startAt = 0;

  const faculty = await db.faculty.findFirstOrThrow({ where: { name: "Mühendislik Fakültesi" }, include: { departments: true } });
  const arts = await db.faculty.findFirstOrThrow({ where: { name: "Güzel Sanatlar Fakültesi" }, include: { departments: true } });
  const criteria = await db.evaluationCriterion.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } });
  const fields = await db.creativeField.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } });
  const storage = path.join(process.cwd(), "storage", "private");
  await mkdir(storage, { recursive: true });

  let n = startAt;
  async function applicant(fullName: string, category: "PROGRAMMER" | "DESIGNER", status: "CONFIRMED" | "WAITLISTED" | "REJECTED") {
    n++;
    const [firstName, ...rest] = fullName.split(" ");
    const email = `${slug(fullName)}@ogr.balikesir.edu.tr`;
    const studentNo = `2099${String(1000 + n)}00${n % 10}`;
    const user = await db.user.upsert({
      where: { email },
      update: { isDemo: true },
      create: { email, firstName, lastName: rest.join(" "), passwordHash, emailVerifiedAt: new Date(), isDemo: true, studentNo, phone: `0555000${String(1000 + n)}` },
    });
    // Demo transkripti: yetki kontrollü indirme bağlantısı çalışsın diye küçük bir PDF dosyası yazılır.
    const storedName = `${randomBytes(18).toString("base64url")}.pdf`;
    const pdf = Buffer.from(`%PDF-1.4\n% Demo transkript (sentetik veri) - ${studentNo}\n%%EOF\n`);
    await writeFile(path.join(storage, storedName), pdf);
    const file = await db.storedFile.create({
      data: { ownerId: user.id, kind: "transcript", originalName: "transkript.pdf", storedName, mimeType: "application/pdf", size: pdf.length, sha256: "demo" },
    });
    const fac = category === "DESIGNER" ? arts : faculty;
    const score = status === "REJECTED" ? 38 + n : status === "WAITLISTED" ? 58 + (n % 5) : 68 + ((n * 7) % 27);
    const app = await db.application.create({
      data: {
        eventId, userId: user.id, fullName, studentNo, phone: user.phone!, email,
        facultyId: fac.id, departmentId: fac.departments[n % fac.departments.length].id,
        classYear: 1 + (n % 4), gpa: new Prisma.Decimal((2.2 + ((n * 13) % 17) / 10).toFixed(2)), category,
        transcriptFileId: file.id, status, studentVerified: true, totalScore: new Prisma.Decimal(score),
        github: category === "PROGRAMMER" ? `https://github.com/demo-${slug(firstName)}` : null,
        motivation: "İlk oyunumu bir takımla, baştan sona bitirmek istiyorum.",
        decidedById: staff.organizerId, decidedAt: at(-20, 12),
        decisionReason: status === "REJECTED" ? "Kontenjan ve puan sıralaması" : null,
        respondedAt: status === "CONFIRMED" ? at(-18, 20) : null,
      },
    });
    // Organizatörün kriter puanları (toplam puanla tutarlı ölçekte)
    await db.applicationScore.createMany({
      data: criteria.map((c, i) => ({ applicationId: app.id, criterionId: c.id, organizerId: staff.organizerId, score: Math.max(1, Math.min(c.maxScore, Math.round(score / 10) + ((n + i) % 3) - 1)) })),
    });
    if (status === "CONFIRMED") {
      await db.eventMember.create({ data: { eventId, userId: user.id, role: "PARTICIPANT", isPublic: false } });
      // Çoğu katılımcı yaratıcı girdilerini vermiş; birkaçı eksik (eksik girdi takibi görünsün)
      if (n % 5 !== 0) {
        const complete = n % 4 !== 0;
        let ci = 0, co = 0;
        for (const f of complete ? fields : fields.slice(0, 2)) {
          const value = f.type === "CONCEPT" ? CONCEPTS[(n * 3 + ci++) % CONCEPTS.length] : f.type === "COLOR" ? COLORS[(n + co++ * 3) % COLORS.length] : SENTENCES[n % SENTENCES.length];
          await db.creativeInput.create({ data: { fieldId: f.id, userId: user.id, value } });
        }
      }
    }
    return user.id;
  }

  const participants: string[] = [];
  for (const name of PROGRAMMERS) participants.push(await applicant(name, "PROGRAMMER", "CONFIRMED"));
  for (const name of DESIGNERS) participants.push(await applicant(name, "DESIGNER", "CONFIRMED"));
  for (const [name, status, category] of NOT_SELECTED) await applicant(name, category, status);

  // Takım kuralı: 12 programcı + 6 tasarımcı → 6 takım (2 + 1)
  await db.event.update({ where: { id: eventId }, data: { teamCount: 6, teamProgrammers: 2, teamDesigners: 1, creativeDeadline: at(5, 23) } });

  // Tarifeler ve eğitimler (kamp tamamlandı, hepsi yapılmış)
  await db.feeRate.createMany({
    data: [
      { eventId, userId: null, role: "INSTRUCTOR", hourlyRate: 600 },
      { eventId, userId: null, role: "ASSISTANT_INSTRUCTOR", hourlyRate: 300 },
    ],
  });
  const plan = [
    { title: "Oyun tasarımına giriş", days: -12, hour: 10, minutes: 120, location: "Mühendislik Fakültesi, Amfi 1", done: true, absent: [3, 9] },
    { title: "Unity ile 2B oyun temelleri", days: -8, hour: 14, minutes: 180, location: "Bilgisayar Lab 2", done: true, absent: [9, 14], late: [1, 6] },
    { title: "Pixel art ve animasyon", days: -4, hour: 10, minutes: 150, location: "Güzel Sanatlar Fakültesi, Atölye 3", done: true, absent: [9] },
  ];
  for (const p of plan) {
    const t = await db.training.create({
      data: {
        eventId, title: p.title, location: p.location, startsAt: at(p.days, p.hour), plannedMinutes: p.minutes, qrSecret: randomBytes(32).toString("base64url"),
        description: "Uygulamalı oturum. Dizüstü bilgisayarını getirmeyi unutma.",
        instructors: { create: [{ userId: staff.instructorId, role: "INSTRUCTOR" }, { userId: staff.assistantId, role: "ASSISTANT_INSTRUCTOR" }] },
        materials: { create: [{ authorId: staff.instructorId, kind: "SLIDES", title: `${p.title} — sunum`, url: "https://example.com/sunum.pdf" }] },
      },
    });
    if (!p.done) continue;
    await db.attendanceRecord.createMany({
      data: participants.map((userId, i) => ({
        trainingId: t.id, userId, method: i % 3 === 0 ? "manual" : "qr", markedById: i % 3 === 0 ? staff.instructorId : null,
        status: p.absent?.includes(i) ? ("ABSENT" as const) : p.late?.includes(i) ? ("LATE" as const) : ("PRESENT" as const),
      })),
    });
    await db.trainingRating.createMany({ data: participants.slice(0, 9).map((userId, i) => ({ trainingId: t.id, userId, rating: 4 + (i % 2), comment: i === 0 ? "Örnekler çok açıklayıcıydı." : null })) });
    await db.trainingQuestion.create({
      data: { trainingId: t.id, authorId: participants[2], body: "Sunumdaki örnek proje paylaşılacak mı?", answer: "Evet, materyaller bölümüne ekledim.", answeredById: staff.instructorId, answeredAt: at(p.days, p.hour + 4) },
    });
  }
  // İlk eğitimin süresi onaylanmış → hakedişler oluşmuş (ücret o anki tarifeden kopyalanır)
  const first = await db.training.findFirstOrThrow({ where: { eventId }, orderBy: { startsAt: "asc" } });
  await db.training.update({ where: { id: first.id }, data: { actualMinutes: 120, durationApprovedAt: at(-11, 9), durationApprovedById: staff.organizerId } });
  await db.earning.createMany({
    data: [
      { trainingId: first.id, userId: staff.instructorId, role: "INSTRUCTOR", minutes: 120, hourlyRate: 600, amount: 1200, status: "APPROVED", approvedAt: at(-10, 10) },
      { trainingId: first.id, userId: staff.assistantId, role: "ASSISTANT_INSTRUCTOR", minutes: 120, hourlyRate: 300, amount: 600 },
    ],
  });
  return true;
}

// ─────────────────────────── Arşiv etkinliği: takımlar ve yayınlanmış oyunlar ───────────────────────────

const ARCHIVE_TEAMS = [
  {
    name: "Piksel Korsanları", members: ["Ozan Kılıç", "Selin Acar", "Derin Yaman"],
    game: { title: "Tek Tuşla Uzay", genre: "Arcade", engine: "Unity", technologies: "C#, Aseprite", description: "Tek bir tuşla yön değiştiren bir gemiyle asteroit kuşağından geçmeye çalıştığın, hızlandıkça zorlaşan bir refleks oyunu.", instructions: "Boşluk: yön değiştir. Çarpmadan mümkün olduğunca uzağa git." },
  },
  {
    name: "Gece Vardiyası", members: ["Baran Tunç", "Yağmur Sezer", "Asya Korkmaz"],
    game: { title: "Zıpla Kurbağa", genre: "Platform", engine: "Godot", technologies: "GDScript, Krita", description: "Basılı tuttukça güç toplayan, bırakınca zıplayan bir kurbağayla nilüferden nilüfere atladığın tek tuşlu platform oyunu.", instructions: "Boşluğa basılı tut, bırak. Ne kadar uzun tutarsan o kadar uzağa zıplarsın." },
  },
  {
    name: "Bit Kardeşliği", members: ["Emir Sönmez", "Naz Bozkurt", "Poyraz Ateş"],
    game: { title: "Ritim Kalbi", genre: "Ritim", engine: "Unity", technologies: "C#, FMOD", description: "Kalp atışının ritmine göre tek tuşa basarak koşan bir karakteri hayatta tuttuğun ritim oyunu.", instructions: "Ritim çizgisi kalbe ulaştığında Boşluk tuşuna bas." },
  },
  {
    name: "Yarım Kalp", members: ["Güneş Aktaş", "Rüzgar Kaplan", "Ilgın Özer"],
    game: { title: "Son Işık", genre: "Bulmaca", engine: "GameMaker", technologies: "GML, Pixelorama", description: "Karanlık bir fenerde tek tuşla ışığı açıp kapatarak gemilere yol gösterdiğin kısa bir bulmaca oyunu.", instructions: "Boşluk: ışığı aç/kapat. Gemileri kayalara çarptırmadan limana ulaştır." },
  },
];

type TeamSeed = (typeof ARCHIVE_TEAMS)[number];
export type TeamsSeedConfig = {
  teams: TeamSeed[];
  /** Arşiv etkinliğinin tarihlerine göre gün kaydırması (arşiv: 0). */
  shiftDays: number;
  label: string; // takım açıklaması ve depo adında kullanılır
  repoSuffix: string;
  theme: string;
  /** Öğrenci numarası / telefon üretimi için başlangıç sayacı (etkinlikler arası çakışmayı önler). */
  seqStart: number;
  /** Teslim edilmiş ama henüz yayınlanmamış oyunların sıra numaraları. */
  unpublished: number[];
};
const ARCHIVE_CONFIG: TeamsSeedConfig = { teams: ARCHIVE_TEAMS, shiftDays: 0, label: "BAÜN Game Jam 2025", repoSuffix: "jam-2025", theme: "Tek Tuş", seqStart: 100, unpublished: [] };

/** Jüri değerlendirmesi süren demo etkinliğinin takımları ve oyunları (tema: Yankı). */
export const JUDGING_CONFIG: TeamsSeedConfig = {
  shiftDays: 367, label: "Güz Mini Jam 2026", repoSuffix: "guz-jam-2026", theme: "Yankı", seqStart: 200, unpublished: [3],
  teams: [
    {
      name: "Sessiz Piksel", members: ["Bora Tuncer", "İdil Sezgin", "Kuzey Aydemir"],
      game: { title: "Yankı Vadisi", genre: "Platform", engine: "Godot", technologies: "GDScript, Aseprite", description: "Sesinin yankısını basamaklara dönüştürerek uçurumları aştığın, tek tuşla oynanan bir platform oyunu.", instructions: "Boşluk: zıpla. Engellere çarpmadan mümkün olduğunca ilerle." },
    },
    {
      name: "Kod Kaşifleri", members: ["Defne Uysal", "Çınar Polater", "Lara Erdemli"],
      game: { title: "Eko Koşusu", genre: "Arcade", engine: "Unity", technologies: "C#, Krita", description: "Bir mağarada yankıdan kaçan küçük bir yarasayı kontrol ettiğin, giderek hızlanan sonsuz koşu oyunu.", instructions: "Boşluk ya da dokunma: zıpla. Sarkıtlara çarpma." },
    },
    {
      name: "Gece Kuşları", members: ["Aras Demirtaş", "Mina Korkut", "Toprak Güleryüz"],
      game: { title: "Geri Dönen Ses", genre: "Ritim", engine: "GameMaker", technologies: "GML, Bfxr", description: "Gönderdiğin her ses dalgası duvardan geri döner; doğru anda zıplayarak kendi yankından kurtulduğun bir refleks oyunu.", instructions: "Boşluk: zıpla. Geri dönen dalgaların üzerinden atla." },
    },
    {
      name: "Tuhaf Fizik", members: ["Ege Sarıkaya", "Nehir Tekinalp", "Alp Yurtsever"],
      game: { title: "Çınlama", genre: "Bulmaca", engine: "Godot", technologies: "GDScript, Pixelorama", description: "Çanlara doğru sırayla vurarak kapıları açtığın, yankıların ipucu verdiği kısa bir bulmaca-platform oyunu.", instructions: "Boşluk: zıpla ve çana vur." },
    },
  ],
};

/** Takımlar, başvurular, görevler, devlog ve teslim edilmiş oyunlar. Etkinlikte takım varsa hiçbir şey yapmaz. */
export async function seedArchiveDemo(db: PrismaClient, eventId: string, organizerId: string, passwordHash: string, cfg: TeamsSeedConfig = ARCHIVE_CONFIG) {
  if ((await db.team.count({ where: { eventId } })) > 0) return false;
  const at = (days: number, hour: number) => atBase(days + cfg.shiftDays, hour);
  const faculty = await db.faculty.findFirstOrThrow({ where: { name: "Mühendislik Fakültesi" }, include: { departments: true } });
  const storage = path.join(process.cwd(), "storage", "private");
  await mkdir(storage, { recursive: true });
  const jamEnd = at(-368, 18);
  let n = cfg.seqStart;

  for (const [ti, t] of cfg.teams.entries()) {
    const memberIds: string[] = [];
    for (const [mi, fullName] of t.members.entries()) {
      n++;
      const [firstName, ...rest] = fullName.split(" ");
      const email = `${slug(fullName)}@ogr.balikesir.edu.tr`;
      const studentNo = `2098${String(1000 + n)}00${n % 10}`;
      const user = await db.user.upsert({ where: { email }, update: { isDemo: true }, create: { email, firstName, lastName: rest.join(" "), passwordHash, emailVerifiedAt: new Date(), isDemo: true, studentNo } });
      const category = mi === 2 ? ("DESIGNER" as const) : ("PROGRAMMER" as const);
      const storedName = `${randomBytes(18).toString("base64url")}.pdf`;
      const pdf = Buffer.from(`%PDF-1.4\n% Demo transkript (sentetik veri) - ${studentNo}\n%%EOF\n`);
      await writeFile(path.join(storage, storedName), pdf);
      const file = await db.storedFile.create({ data: { ownerId: user.id, kind: "transcript", originalName: "transkript.pdf", storedName, mimeType: "application/pdf", size: pdf.length, sha256: "demo" } });
      await db.application.create({
        data: {
          eventId, userId: user.id, fullName, studentNo, phone: `0555111${String(1000 + n)}`, email, facultyId: faculty.id,
          departmentId: faculty.departments[n % faculty.departments.length].id, classYear: 2 + (n % 3), gpa: new Prisma.Decimal((2.5 + (n % 14) / 10).toFixed(2)),
          category, transcriptFileId: file.id, status: "CONFIRMED", studentVerified: true, totalScore: new Prisma.Decimal(70 + (n % 25)),
          decidedById: organizerId, decidedAt: at(-395, 12), respondedAt: at(-393, 20), createdAt: at(-410, 10),
        },
      });
      await db.eventMember.create({ data: { eventId, userId: user.id, role: "PARTICIPANT", isPublic: false } });
      memberIds.push(user.id);
    }
    const team = await db.team.create({
      data: {
        eventId, name: t.name, description: `${cfg.label} takımı.`, repoUrl: `https://github.com/demo-${slug(t.name).replace(/\./g, "-")}/${cfg.repoSuffix}`, createdAt: at(-372, 10),
        members: { create: memberIds.map((userId, i) => ({ eventId, userId, category: i === 2 ? "DESIGNER" : "PROGRAMMER", joinedAt: at(-372, 10) })) },
        tasks: { create: ["Prototip", "Ana mekanik", "Görseller", "Ses ve cila"].map((title, i) => ({ title, status: "DONE" as const, assigneeId: memberIds[i % 3], createdById: memberIds[0], createdAt: at(-370, 19) })) },
        devlogs: {
          create: [
            { authorId: memberIds[0], title: "1. gün: fikir avı", body: `Tema açıklandı: ${cfg.theme}. İlk iki saatte üç fikir denedik, en eğlencelisini seçtik.`, createdAt: at(-370, 23) },
            { authorId: memberIds[1], title: "2. gün: oynanabilir sürüm", body: "Ana döngü tamam. Zorluk eğrisini ayarlıyoruz, görseller yerine oturdu.", createdAt: at(-369, 22) },
          ],
        },
      },
    });
    const game = await db.game.create({
      data: {
        eventId, teamId: team.id, slug: slug(t.game.title).replace(/\./g, "-"), ...t.game, sourceUrl: team.repoUrl, createdAt: at(-370, 19),
        ...(cfg.unpublished.includes(ti) ? { status: "SUBMITTED" as const } : { status: "PUBLISHED" as const, publishedAt: at(-368, 20), publishedById: organizerId }),
        credits: { create: memberIds.map((userId, i) => ({ userId, role: i === 0 ? "Oynanış programlama" : i === 1 ? "Sistem ve arayüz programlama" : "Görsel tasarım ve animasyon" })) },
        submissions: {
          create: [
            { version: 1, submittedById: memberIds[0], notes: "İlk oynanabilir sürüm", downloadUrl: "https://example.com/oyun-v1.zip", createdAt: new Date(jamEnd.getTime() - 20 * 3_600_000) },
            { version: 2, submittedById: memberIds[1], notes: "Hata düzeltmeleri ve ses", downloadUrl: "https://example.com/oyun-v2.zip", createdAt: new Date(jamEnd.getTime() - (2 + ti) * 3_600_000) },
          ],
        },
      },
      include: { submissions: true },
    });
    await db.game.update({ where: { id: game.id }, data: { finalSubmissionId: game.submissions.find((x) => x.version === 2)!.id } });
  }
  await db.event.update({ where: { id: eventId }, data: { teamCount: cfg.teams.length, teamProgrammers: 2, teamDesigners: 1, teamsPublishedAt: at(-372, 10) } });
  return true;
}
