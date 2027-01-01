/**
 * Demo: bütçe, sponsor destekleri, envanter, ikram planı, organizasyon görevleri ve
 * (tamamlanmış etkinlikler için) geçmiş eğitim programı. Tamamı sentetik veridir.
 * Her fonksiyon yalnızca ilgili kayıt hiç yoksa çalışır; tekrar çalıştırmak güvenlidir.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { DEFAULT_CATEGORIES } from "../src/lib/budget-rules";

const DAY = 86_400_000;

type BudgetDemo = {
  /** Etkinliğin "merkez" günü (harcamalar bunun çevresine dağıtılır) */
  around: Date;
  organizerIds: string[];
  /** 0–1: etkinliğin ne kadarının gerçekleştiği (kalemlerin ve görevlerin ne kadarı tamamlanmış) */
  progress: number;
  scale?: number;
};

export async function seedBudgetDemo(db: PrismaClient, eventId: string, o: BudgetDemo) {
  if ((await db.budgetCategory.count({ where: { eventId } })) > 0) return false;
  const k = o.scale ?? 1;
  const at = (days: number) => new Date(o.around.getTime() + days * DAY);
  const [org, org2 = o.organizerIds[0]] = o.organizerIds;

  // Sponsor destekleri: mevcut sponsor kayıtlarına nakdi/ayni tutarlar işlenir.
  const sponsors = await db.sponsor.findMany({ where: { eventId }, orderBy: { sortOrder: "asc" } });
  const support = [
    { cashAmount: 20000 * k, url: "https://example.com/pixel-forge" },
    { cashAmount: 7500 * k, inKindNote: "Takımlar için bulut sunucu kredisi", inKindValue: 5000 * k },
    { inKindNote: "Jam gecesi kahve ve atıştırmalık ikramı", inKindValue: 3500 * k },
  ];
  for (const [i, s] of sponsors.entries()) if (support[i]) await db.sponsor.update({ where: { id: s.id }, data: support[i] });

  const planned: Record<string, number> = {
    "Üniversite / kulüp desteği": 12000 * k, "Diğer gelirler": 1500 * k, "Ödüller": 9000 * k, "Mekân ve teknik altyapı": 4000 * k,
    "Baskı ve tanıtım": 3500 * k, "Ulaşım ve konaklama": 3000 * k, "Diğer giderler": 1500 * k,
  };
  await db.budgetCategory.createMany({ data: DEFAULT_CATEGORIES.map((c, i) => ({ eventId, kind: c.kind, name: c.name, sortOrder: i, planned: planned[c.name] ?? 0 })) });
  const cat = new Map((await db.budgetCategory.findMany({ where: { eventId } })).map((c) => [c.name, c.id]));
  const entries: [string, string, number, number, string?][] = [
    ["Üniversite / kulüp desteği", "Oyun Geliştirme Kulübü bütçesi", 12000 * k, -30, "Kulüp yönetim kurulu kararı"],
    ["Baskı ve tanıtım", "Afiş ve yaka kartı baskısı", 1850 * k, -20],
    ["Baskı ve tanıtım", "Etkinlik tişörtleri (30 adet)", 2400 * k, -10, "Baskı dahil"],
    ["Mekân ve teknik altyapı", "Uzatma kablosu ve çoklu priz", 980 * k, -6],
    ["Mekân ve teknik altyapı", "Projeksiyon ve ses sistemi kirası", 2200 * k, -2],
    ["Ödüller", "Kupa ve madalyalar", 2750 * k, 1],
    ["Ödüller", "Birincilik ödülü (oyun kolu seti)", 4200 * k, 2],
    ["Ulaşım ve konaklama", "Jüri ulaşım giderleri", 1650 * k, 2],
    ["Diğer gelirler", "Tişört satışı", 900 * k, 3],
    ["Diğer giderler", "Kırtasiye ve sarf malzemesi", 640 * k, 3],
  ];
  const done = Math.round(entries.length * o.progress);
  await db.budgetEntry.createMany({
    data: entries.slice(0, done).map(([c, title, amount, day, note]) => ({ eventId, categoryId: cat.get(c)!, title, amount, occurredAt: at(day), note: note ?? null, createdById: org })),
  });

  // Envanter ve takımlara tahsis
  const teams = await db.team.findMany({ where: { eventId }, orderBy: { name: "asc" }, select: { id: true } });
  const items = [
    { kind: "COMPUTER" as const, name: "Laboratuvar bilgisayarı", code: "MF-LAB-204", quantity: Math.max(teams.length * 2, 8), note: "Unity ve Godot kurulu", per: 2 },
    { kind: "EQUIPMENT" as const, name: "Çizim tableti", code: "TBL", quantity: Math.max(teams.length, 4), note: "Tasarımcılar için", per: 1 },
    { kind: "EQUIPMENT" as const, name: "Oyun kolu", code: null, quantity: 4, note: "Test için ortak kullanım", per: 0 },
    { kind: "WORKSPACE" as const, name: "Derslik 204 (masa)", code: "MF-204", quantity: Math.max(teams.length, 4), note: "Takım başına bir masa adası", per: 1 },
  ];
  for (const { per, ...data } of items) {
    const item = await db.inventoryItem.create({ data: { ...data, eventId } });
    if (per > 0 && teams.length) await db.resourceAllocation.createMany({ data: teams.map((t) => ({ itemId: item.id, teamId: t.id, quantity: per })) });
  }

  // Yemek / ikram planı
  const people = Math.max(await db.eventMember.count({ where: { eventId } }), 12);
  const meals: [string, number, number, string, number][] = [
    ["Açılış kahvaltısı", -1, 65, "Simit, peynir, çay", 0.2],
    ["Cumartesi öğle yemeği", 0, 110, "Pide, ayran", 0.5],
    ["Gece atıştırmalığı", 0.6, 45, "Sandviç, meyve, kahve", 0.6],
    ["Ödül töreni ikramı", 2, 55, "Kurabiye, limonata", 0.9],
  ];
  await db.cateringPlan.createMany({
    data: meals.map(([title, day, unit, menu, threshold]) => ({ eventId, title, servedAt: at(day), headcount: people, unitCost: unit * k, menu, note: "Vejetaryen seçenek ayrılacak", status: o.progress >= threshold ? ("DONE" as const) : ("PLANNED" as const) })),
  });

  // Organizatörler arası görev dağılımı
  const tasks: [string, string, number, string, number][] = [
    ["Derslik ve laboratuvar rezervasyonu", "Dekanlık yazısı ve anahtar teslimi", -25, org, 0.1],
    ["Sponsor görüşmeleri ve sözleşmeler", "Logo ve bağlantıların siteye eklenmesi", -20, org2, 0.2],
    ["Afiş ve sosyal medya duyuruları", "Başvuru açılış duyurusu dahil", -18, org2, 0.3],
    ["Eğitmenlerle program onayı", "Eğitim saatleri ve materyaller", -12, org, 0.4],
    ["Ödüllerin siparişi", "Kupa, madalya ve birincilik ödülü", -5, org2, 0.6],
    ["Jüri değerlendirme takibi", "Eksik değerlendirmeler için hatırlatma", 1, org, 0.85],
    ["Sertifikaların verilmesi", "Katılım ve ödül belgeleri", 3, org, 0.95],
    ["Etkinlik sonrası rapor ve arşiv", "Maliyet raporu ve fotoğraf seçimi", 7, org2, 1],
  ];
  await db.orgTask.createMany({
    data: tasks.map(([title, description, day, assigneeId, threshold]) => {
      const status = o.progress >= threshold ? ("DONE" as const) : o.progress >= threshold - 0.2 ? ("IN_PROGRESS" as const) : ("TODO" as const);
      return { eventId, title, description, assigneeId, dueAt: at(day), status, completedAt: status === "DONE" ? at(day - 1) : null, createdById: org };
    }),
  });
  return true;
}

/**
 * Tamamlanmış etkinliğe geçmiş eğitim programı ekler: eğitimler, eğitmen atamaları, onaylanmış süreler,
 * ödenmiş hakedişler ve yoklama. Arşiv sayfasındaki "eğitim programı" ve yıllar arası raporlar bu veriyi kullanır.
 */
export async function seedPastTrainings(db: PrismaClient, eventId: string, o: { start: Date; instructorId: string; assistantId: string; organizerId: string; paid: boolean }) {
  if ((await db.training.count({ where: { eventId } })) > 0) return 0;
  const participants = await db.eventMember.findMany({ where: { eventId, role: "PARTICIPANT" }, select: { userId: true }, orderBy: { createdAt: "asc" } });
  const plan: [string, string, number, number, boolean][] = [
    ["Oyun Tasarımına Giriş", "Çekirdek döngü, oyuncu hedefi ve kapsam belirleme.", 0, 120, false],
    ["Unity ile 2B Oyun", "Sahne, sprite, çarpışma ve girdi sistemi.", 1, 180, true],
    ["Pixel Art Atölyesi", "Palet seçimi, karakter ve karo seti çizimi.", 2, 120, true],
    ["Ses ve Oyun Hissi", "Efektler, ekran sarsıntısı ve geri bildirim.", 3, 90, false],
    ["Jam'e Hazırlık: Git ve Takım Çalışması", "Dal yönetimi, görev paylaşımı ve teslim süreci.", 4, 90, true],
  ];
  for (const [i, [title, description, day, minutes, withAssistant]] of plan.entries()) {
    const startsAt = new Date(o.start.getTime() + day * DAY + 10 * 3_600_000);
    const actual = minutes + (i % 2 === 0 ? 0 : 15);
    const t = await db.training.create({
      data: {
        eventId, title, description, location: i % 2 ? "Bilgisayar Lab. 204" : "Konferans Salonu B", startsAt, plannedMinutes: minutes, actualMinutes: actual,
        durationApprovedAt: new Date(startsAt.getTime() + DAY), durationApprovedById: o.organizerId, qrSecret: randomBytes(24).toString("base64url"),
        instructors: { create: [{ userId: o.instructorId, role: "INSTRUCTOR" }, ...(withAssistant ? [{ userId: o.assistantId, role: "ASSISTANT_INSTRUCTOR" as const }] : [])] },
      },
    });
    const earning = (userId: string, role: "INSTRUCTOR" | "ASSISTANT_INSTRUCTOR", rate: number) => ({
      trainingId: t.id, userId, role, minutes: actual, hourlyRate: rate, amount: Math.round((actual / 60) * rate * 100) / 100,
      status: o.paid ? ("PAID" as const) : ("APPROVED" as const), approvedAt: new Date(startsAt.getTime() + DAY), paidAt: o.paid ? new Date(startsAt.getTime() + 20 * DAY) : null,
      paymentNote: o.paid ? "Banka havalesi" : null,
    });
    await db.earning.createMany({ data: [earning(o.instructorId, "INSTRUCTOR", 600), ...(withAssistant ? [earning(o.assistantId, "ASSISTANT_INSTRUCTOR", 350)] : [])] });
    // Yoklama: çoğunluk katıldı; birkaç geç kalma, mazeret ve devamsızlık (tekrarlanabilir desen)
    await db.attendanceRecord.createMany({
      data: participants.flatMap((p, n) => {
        const roll = (n * 7 + i * 3) % 11;
        if (roll === 0) return []; // kayıt yok = devamsız
        return [{ trainingId: t.id, userId: p.userId, status: roll === 1 ? ("LATE" as const) : roll === 2 && i === 3 ? ("EXCUSED" as const) : ("PRESENT" as const), method: n % 3 === 0 ? "qr" : "manual", markedById: o.organizerId }];
      }),
    });
  }
  return plan.length;
}

/**
 * Başvurusu açık etkinliğe, aday seçimi ve raporlar anlamlı görünsün diye sentetik başvurular ekler.
 * Bir kısmı, başka etkinlikte reddedilmiş ya da yedekte kalmış demo öğrencilerin YENİDEN başvurusudur
 * ("önceki yıllarda reddedilenlerin tespiti" bu kayıtlarla gösterilebilir).
 */
export async function seedOpenApplications(db: PrismaClient, eventId: string, passwordHash: string) {
  if ((await db.application.count({ where: { eventId } })) >= 5) return 0;
  const { mkdir, writeFile } = await import("node:fs/promises");
  const path = await import("node:path");
  const storage = path.join(process.cwd(), "storage", "private");
  await mkdir(storage, { recursive: true });
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: { applicationStart: true } });
  const faculties = await db.faculty.findMany({ where: { isActive: true }, include: { departments: { where: { isActive: true } } }, orderBy: { name: "asc" } });
  const usable = faculties.filter((f) => f.departments.length > 0);
  const eng = usable.find((f) => f.name === "Mühendislik Fakültesi") ?? usable[0];
  const arts = usable.find((f) => f.name === "Güzel Sanatlar Fakültesi") ?? usable[0];
  const span = Math.max(1, Math.floor((Date.now() - event.applicationStart.getTime()) / DAY));
  const tr = (s: string) => s.toLocaleLowerCase("tr").replace(/[çğıöşü]/g, (c) => ({ ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" })[c]!).replace(/[^a-z]+/g, ".");
  let made = 0;

  async function apply(user: { id: string; email: string; firstName: string; lastName: string; studentNo: string | null; phone: string | null }, n: number, category: "PROGRAMMER" | "DESIGNER") {
    if (await db.application.findUnique({ where: { eventId_userId: { eventId, userId: user.id } } })) return;
    const studentNo = user.studentNo ?? `2100${String(2000 + n)}0${n % 10}`;
    const storedName = `${randomBytes(18).toString("base64url")}.pdf`;
    const pdf = Buffer.from(`%PDF-1.4\n% Demo transkript (sentetik veri) - ${studentNo}\n%%EOF\n`);
    await writeFile(path.join(storage, storedName), pdf);
    const file = await db.storedFile.create({ data: { ownerId: user.id, kind: "transcript", originalName: "transkript.pdf", storedName, mimeType: "application/pdf", size: pdf.length, sha256: "demo" } });
    // Başvurular döneme yayılır; son günlere doğru yoğunlaşır.
    const dayIndex = Math.min(span, Math.floor(span * Math.sqrt(((n * 37) % 100) / 100)));
    const fac = category === "DESIGNER" ? (n % 3 === 0 ? usable[n % usable.length] : arts) : n % 4 === 0 ? usable[(n + 1) % usable.length] : eng;
    await db.application.create({
      data: {
        eventId, userId: user.id, fullName: `${user.firstName} ${user.lastName}`, studentNo, phone: user.phone ?? `0555010${String(1000 + n)}`, email: user.email,
        facultyId: fac.id, departmentId: fac.departments[n % fac.departments.length].id, classYear: 1 + ((n * 3) % 4),
        gpa: (2.1 + ((n * 11) % 18) / 10).toFixed(2), category, transcriptFileId: file.id, status: n % 5 === 0 ? "UNDER_REVIEW" : "SUBMITTED", studentVerified: n % 3 !== 0,
        github: category === "PROGRAMMER" ? `https://github.com/demo-${tr(user.firstName)}` : null,
        portfolio: category === "DESIGNER" ? `https://example.com/portfolyo/${tr(user.firstName)}` : null,
        technologies: category === "PROGRAMMER" ? ["Unity, C#", "Godot, GDScript", "JavaScript, Phaser", "Python, Pygame"][n % 4] : ["Aseprite, Krita", "Figma, Blender", "Photoshop, Illustrator"][n % 3],
        experience: n % 2 === 0 ? "Daha önce küçük bir platform oyunu denedim." : null,
        motivation: ["Takımla oyun bitirmeyi deneyimlemek istiyorum.", "Eğitim kampında oyun motoru öğrenip jam'e katılmak istiyorum.", "Çizimlerimi gerçek bir oyunda görmek istiyorum.", "Geçen yıl giremedim, bu yıl hazırlıklıyım."][n % 4],
        createdAt: new Date(event.applicationStart.getTime() + dayIndex * DAY + ((n * 53) % 600) * 60_000),
      },
    });
    made++;
  }

  // 1) Yeniden başvuranlar: başka etkinlikte reddedilmiş ya da yedekte kalmış demo öğrenciler
  const again = await db.application.findMany({
    where: { eventId: { not: eventId }, status: { in: ["REJECTED", "WAITLISTED"] }, user: { isActive: true, anonymizedAt: null, email: { endsWith: "@ogr.balikesir.edu.tr" } } },
    select: { category: true, user: { select: { id: true, email: true, firstName: true, lastName: true, studentNo: true, phone: true } } }, take: 5, orderBy: { createdAt: "asc" },
  });
  for (const [i, a] of again.entries()) await apply(a.user, 40 + i, a.category);

  // 2) Yeni adaylar
  const fresh: [string, "PROGRAMMER" | "DESIGNER"][] = [
    ["Baran Aksoy", "PROGRAMMER"], ["Ceren Yavuz", "DESIGNER"], ["Emir Tuna", "PROGRAMMER"], ["Nehir Aslan", "DESIGNER"], ["Kerem Polat", "PROGRAMMER"],
    ["İdil Sönmez", "DESIGNER"], ["Tuna Erdem", "PROGRAMMER"], ["Zeynep Kara", "PROGRAMMER"], ["Onur Bulut", "PROGRAMMER"], ["Defne Uçar", "DESIGNER"],
    ["Yiğit Özkan", "PROGRAMMER"], ["Melis Doğan", "PROGRAMMER"], ["Alp Güneş", "PROGRAMMER"], ["Sude Arı", "DESIGNER"],
  ];
  for (const [i, [name, category]] of fresh.entries()) {
    const [firstName, ...rest] = name.split(" ");
    const email = `${tr(name)}@ogr.balikesir.edu.tr`;
    const user = await db.user.upsert({
      where: { email }, update: { isDemo: true },
      create: { email, firstName, lastName: rest.join(" "), passwordHash, emailVerifiedAt: new Date(), isDemo: true, studentNo: `2100${String(3000 + i)}0${i % 10}`, phone: `0555020${String(1000 + i)}` },
    });
    await apply(user, i + 1, category);
  }
  return made;
}
