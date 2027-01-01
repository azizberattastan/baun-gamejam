/**
 * Sentetik demo verisi. GERÇEK ÖĞRENCİ VERİSİ KULLANILMAZ.
 * Demo hesapların şifresi SEED_DEMO_PASSWORD ortam değişkeninden okunur (README'ye bakın).
 */
import { PrismaClient, type EventStatus } from "@prisma/client";
import bcrypt from "bcryptjs";
import { JUDGING_CONFIG, seedArchiveDemo, seedCampDemo } from "./seed-demo";
import { seedGameAssets } from "./seed-games";
import { seedEvaluations, seedFinalResults, seedJurySetup, seedVotes } from "./seed-jury";
import { seedAnnouncements } from "./seed-notify";
import { seedMedia } from "./seed-media";
import { seedArchiveCertificates, seedCertificateTemplates } from "./seed-certificates";
import { seedBudgetDemo, seedOpenApplications, seedPastTrainings } from "./seed-budget";

const db = new PrismaClient();
const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();
const d = (days: number, hour = 10) => {
  const x = new Date(now + days * DAY);
  x.setHours(hour, 0, 0, 0);
  return x;
};

const FACULTIES: Record<string, string[]> = {
  "Mühendislik Fakültesi": ["Bilgisayar Mühendisliği", "Elektrik-Elektronik Mühendisliği", "Endüstri Mühendisliği", "Makine Mühendisliği"],
  "Güzel Sanatlar Fakültesi": ["Grafik Tasarımı", "Resim", "Müzik"],
  "Fen-Edebiyat Fakültesi": ["Matematik", "Fizik", "Türk Dili ve Edebiyatı"],
  "Mimarlık Fakültesi": ["Mimarlık", "İç Mimarlık"],
  "İktisadi ve İdari Bilimler Fakültesi": ["Yönetim Bilişim Sistemleri", "İşletme"],
  "Necatibey Eğitim Fakültesi": ["Bilgisayar ve Öğretim Teknolojileri Eğitimi"],
  "Balıkesir Meslek Yüksekokulu": ["Bilgisayar Programcılığı", "Grafik Tasarımı (Önlisans)"],
};

const DEFAULT_FIELDS = [
  { key: "github", label: "GitHub profili", visible: true, required: false },
  { key: "portfolio", label: "Portfolyo bağlantısı", visible: true, required: false },
  { key: "experience", label: "Önceki oyun geliştirme deneyimi", visible: true, required: false },
  { key: "technologies", label: "Bildiğin teknoloji ve araçlar", visible: true, required: false },
  { key: "motivation", label: "Katılım motivasyonu", visible: true, required: false },
];

const DEFAULT_CRITERIA = [
  { name: "Not ortalaması", weight: 20 },
  { name: "Teknik yetkinlik / portfolyo", weight: 35 },
  { name: "Oyun geliştirme deneyimi", weight: 25 },
  { name: "Motivasyon", weight: 20 },
];

const FAQS = [
  ["Kimler başvurabilir?", "Balıkesir Üniversitesi'nde kayıtlı tüm önlisans ve lisans öğrencileri başvurabilir. Başvuru üniversite e-postanla yapılır."],
  ["Hiç oyun geliştirmedim, başvurabilir miyim?", "Evet! Eğitim kampı tam da bunun için var. Motivasyonunu anlatman yeterli."],
  ["Takımları kim oluşturuyor?", "Takımlar, programcı/tasarımcı dengesi gözetilerek sistem tarafından rastgele oluşturulur."],
  ["Katılım ücretli mi?", "Hayır. Kamp ve Game Jam tamamen ücretsizdir."],
];

async function upsertUser(email: string, firstName: string, lastName: string, hash: string, extra: object = {}) {
  return db.user.upsert({
    where: { email },
    update: { isDemo: true },
    create: { email, firstName, lastName, passwordHash: hash, emailVerifiedAt: new Date(), isDemo: true, ...extra },
  });
}

async function createEvent(input: {
  slug: string; name: string; year: number; tagline: string; description: string; status: EventStatus;
  dates: { applicationStart: Date; applicationEnd: Date; trainingStart: Date; trainingEnd: Date; jamStart: Date; jamEnd: Date; resultsAt: Date };
  jamTheme: string; themeRevealAt: Date;
  theme: { primaryColor: string; accentColor: string; backgroundStyle: string; fontFamily: string };
  quotaProgrammer?: number; quotaDesigner?: number;
}) {
  const existing = await db.event.findUnique({ where: { slug: input.slug } });
  // Demo etkinlikleri her seed çalıştırmasında bugüne göre yeniden tarihlenir; böylece
  // "başvurusu açık / eğitim aşamasında / arşiv" örnekleri zaman geçse de doğru aşamada kalır.
  if (existing) return db.event.update({ where: { id: existing.id }, data: { ...input.dates, themeRevealAt: input.themeRevealAt, description: input.description } });

  const event = await db.event.create({
    data: {
      slug: input.slug, name: input.name, year: input.year, tagline: input.tagline, description: input.description,
      status: input.status, location: "Balıkesir Üniversitesi Çağış Yerleşkesi, Mühendislik Fakültesi",
      contactEmail: "gamejam@example.com",
      rules: "Oyunlar yarışma süresi içinde, takım üyeleri tarafından geliştirilmelidir.\nHazır varlık (asset) kullanımı lisansına uygun olmalı ve belirtilmelidir.\nTema, yarışma başlangıcında açıklanır.\nTeslim edilen oyun tarayıcıda veya indirilebilir biçimde oynanabilir olmalıdır.",
      quotaProgrammer: input.quotaProgrammer ?? 16, quotaDesigner: input.quotaDesigner ?? 8,
      ...input.dates, jamTheme: input.jamTheme, themeRevealAt: input.themeRevealAt,
      applicationFields: { create: DEFAULT_FIELDS.map((f, i) => ({ ...f, sortOrder: i })) },
      creativeFields: {
        create: ([["1. kavram", "CONCEPT"], ["2. kavram", "CONCEPT"], ["1. renk", "COLOR"], ["2. renk", "COLOR"], ["Bir cümle", "SENTENCE"]] as const).map(
          ([label, type], i) => ({ label, type, sortOrder: i }),
        ),
      },
      criteria: { create: DEFAULT_CRITERIA.map((c, i) => ({ ...c, sortOrder: i })) },
      faqs: { create: FAQS.map(([question, answer], i) => ({ question, answer, sortOrder: i })) },
      sponsors: {
        create: [
          { name: "Pixel Forge Studio", tier: "Ana Sponsor", sortOrder: 0 },
          { name: "Kuzey Yazılım", tier: "Destekçi", sortOrder: 1 },
          { name: "Bit & Byte Kafe", tier: "İkram Destekçisi", sortOrder: 2 },
        ],
      },
    },
  });
  const theme = await db.eventTheme.create({ data: { eventId: event.id, version: 1, ...input.theme } });
  return db.event.update({ where: { id: event.id }, data: { activeThemeId: theme.id } });
}

async function main() {
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!demoPassword || demoPassword.length < 10) {
    throw new Error("SEED_DEMO_PASSWORD ortam değişkenini en az 10 karakterle ayarlayın (.env).");
  }
  const hash = await bcrypt.hash(demoPassword, 12);

  for (const [faculty, depts] of Object.entries(FACULTIES)) {
    await db.faculty.upsert({
      where: { name: faculty },
      update: {},
      create: { name: faculty, departments: { create: depts.map((name) => ({ name })) } },
    });
  }

  const admin = await upsertUser("admin@balikesir.edu.tr", "Sistem", "Yöneticisi", hash, { isSystemAdmin: true });
  const organizer = await upsertUser("organizator@balikesir.edu.tr", "Deniz", "Organizatör", hash);
  const organizer2 = await upsertUser("organizator2@balikesir.edu.tr", "Ece", "Koordinatör", hash);
  const instructor = await upsertUser("egitmen@balikesir.edu.tr", "Mert", "Eğitmen", hash);
  const assistant = await upsertUser("yardimci@balikesir.edu.tr", "Selin", "Yardımcı", hash);
  const jury = await upsertUser("juri@balikesir.edu.tr", "Kaan", "Jüri", hash);
  const jury2 = await upsertUser("juri2@balikesir.edu.tr", "Elif", "Tasarım Jürisi", hash);
  await upsertUser("ogrenci@ogr.balikesir.edu.tr", "Ada", "Öğrenci", hash);

  const open = await createEvent({
    slug: "baun-game-jam-2027", name: "BAÜN Game Jam 2027", year: 2027, status: "PUBLISHED",
    tagline: "48 saat. 1 tema. Sınırsız fikir.",
    description:
      "Balıkesir Üniversitesi'nin oyun geliştirme kampı ve Game Jam etkinliği geri dönüyor! Önce iki haftalık eğitim kampında Unity, Godot, pixel art ve oyun tasarımı öğren; ardından takımınla 48 saatte sıfırdan bir oyun geliştir.",
    dates: {
      applicationStart: d(-5), applicationEnd: d(20, 23), trainingStart: d(30), trainingEnd: d(44),
      jamStart: d(50, 18), jamEnd: d(52, 18), resultsAt: d(55, 14),
    },
    jamTheme: "Gizli tema 2027", themeRevealAt: d(50, 18),
    theme: { primaryColor: "#8b5cf6", accentColor: "#22d3ee", backgroundStyle: "grid", fontFamily: "chakra" },
  });

  const ongoing = await createEvent({
    slug: "kis-kampi-2026", name: "Kış Oyun Kampı 2026", year: 2026, status: "PUBLISHED",
    tagline: "Soğuk hava, sıcak kod.",
    description: "Dönem arası yoğun oyun geliştirme kampı. Eğitimler tamamlandı; takımlar şu an Game Jam'de oyunlarını geliştiriyor.",
    // Yarışma aşamasındaki demo: tema açıklanmış, teslim süresi işliyor.
    dates: {
      applicationStart: d(-40), applicationEnd: d(-25, 23), trainingStart: d(-14), trainingEnd: d(-2),
      jamStart: d(-1, 10), jamEnd: d(1, 18), resultsAt: d(4, 14),
    },
    jamTheme: "Donmuş Zaman", themeRevealAt: d(-1, 10),
    quotaProgrammer: 12, quotaDesigner: 6,
    theme: { primaryColor: "#f97316", accentColor: "#ec4899", backgroundStyle: "stars", fontFamily: "grotesk" },
  });

  const judging = await createEvent({
    slug: "guz-mini-jam-2026", name: "Güz Mini Jam 2026", year: 2026, status: "PUBLISHED",
    tagline: "Kısa jam, uzun yankı.",
    description: "Dört takımın 48 saatte geliştirdiği oyunlarla tamamlanan mini jam. Teslim süresi doldu; jüri değerlendirmesi ve halk oylaması sürüyor.",
    // Jüri değerlendirmesi aşamasındaki demo: oyunlar teslim edildi, sonuçlar henüz açıklanmadı.
    dates: {
      applicationStart: d(-55), applicationEnd: d(-35, 23), trainingStart: d(-23), trainingEnd: d(-9),
      jamStart: d(-3, 18), jamEnd: d(-1, 18), resultsAt: d(3, 14),
    },
    jamTheme: "Yankı", themeRevealAt: d(-3, 18),
    quotaProgrammer: 8, quotaDesigner: 4,
    theme: { primaryColor: "#0ea5e9", accentColor: "#a3e635", backgroundStyle: "stars", fontFamily: "chakra" },
  });

  const archived = await createEvent({
    slug: "baun-game-jam-2025", name: "BAÜN Game Jam 2025", year: 2025, status: "ARCHIVED",
    tagline: "İlk jam, ilk oyunlar.",
    description: "Platformun ilk Game Jam'i. 12 katılımcı dört takım kurdu ve 48 saatte dört oyun çıkardı. Tema: Tek Tuş.",
    dates: {
      applicationStart: d(-420), applicationEnd: d(-400), trainingStart: d(-390), trainingEnd: d(-376),
      jamStart: d(-370, 18), jamEnd: d(-368, 18), resultsAt: d(-365, 14),
    },
    jamTheme: "Tek Tuş", themeRevealAt: d(-370, 18),
    theme: { primaryColor: "#22c55e", accentColor: "#facc15", backgroundStyle: "grid", fontFamily: "pixel" },
  });

  const roles = [
    [organizer.id, "ORGANIZER", "Etkinlik Koordinatörü"],
    [organizer2.id, "ORGANIZER", "Lojistik"],
    [instructor.id, "INSTRUCTOR", "Unity & C# Eğitmeni"],
    [assistant.id, "ASSISTANT_INSTRUCTOR", "Pixel Art Asistanı"],
    [jury.id, "JURY", "Sektör Jürisi"],
  ] as const;
  for (const ev of [open, ongoing, judging, archived]) {
    for (const [userId, role, title] of roles) {
      await db.eventMember.upsert({
        where: { eventId_userId_role: { eventId: ev.id, userId, role } },
        update: {},
        create: { eventId: ev.id, userId, role, title },
      });
    }
  }

  const demo = await seedCampDemo(db, ongoing.id, { organizerId: organizer.id, instructorId: instructor.id, assistantId: assistant.id }, hash);
  if (demo) console.log("Kış Oyun Kampı için demo katılımcıları, eğitimler ve yoklama verisi eklendi.");

  if (await seedArchiveDemo(db, archived.id, organizer.id, hash)) console.log("BAÜN Game Jam 2025 arşivi için takımlar ve yayınlanmış oyunlar eklendi.");

  const playable = await seedGameAssets(db, archived.id);
  if (playable) console.log(`${playable} arşiv oyununa oynanabilir HTML5 derlemesi ve kapak eklendi.`);

  // Aynı kişide birden fazla rol örneği: eğitmen aynı zamanda jüri.
  await db.eventMember.upsert({
    where: { eventId_userId_role: { eventId: archived.id, userId: instructor.id, role: "JURY" } },
    update: {},
    create: { eventId: archived.id, userId: instructor.id, role: "JURY", title: "Teknik Jüri" },
  });

  // ───────── Jüri, halk oylaması ve sonuçlar ─────────
  // Jüri kadrosu: sektör jürisi (demo jüri hesabı), teknik jüri (eğitmen: aynı kişide iki rol) ve tasarım jürisi.
  for (const ev of [judging, archived, ongoing]) {
    for (const [userId, title] of [[instructor.id, "Teknik Jüri"], [jury2.id, "Tasarım Jürisi"]] as const) {
      if (ev.id === ongoing.id && userId === instructor.id) continue;
      await db.eventMember.upsert({
        where: { eventId_userId_role: { eventId: ev.id, userId, role: "JURY" } },
        update: {},
        create: { eventId: ev.id, userId, role: "JURY", title },
      });
    }
    await seedJurySetup(db, ev.id);
  }
  await seedJurySetup(db, open.id);
  const jurors = [jury.id, instructor.id, jury2.id];

  // Arşiv: tüm değerlendirmeler onaylı, oylama bitmiş, sonuçlar kesinleşmiş ve açıklanmış.
  await db.event.update({ where: { id: archived.id }, data: { voteStartsAt: d(-368, 18), voteEndsAt: d(-366, 12) } });
  await seedEvaluations(db, archived.id, jurors, () => "SUBMITTED", d(-367, 10));
  await seedVotes(db, archived.id, [5, 9, 4, 6], d(-368, 19));
  if (await seedFinalResults(db, archived.id, organizer.id, d(-366, 16), { gameIndex: 3, note: "Tek tuşu bir bulmacaya dönüştüren sakin ve farklı yaklaşımı için." })) {
    console.log("BAÜN Game Jam 2025 için jüri değerlendirmeleri, halk oyları ve açıklanmış sonuçlar eklendi.");
  }

  // Değerlendirme aşamasındaki etkinlik: takımlar ve oyunlar, yarım kalmış jüri değerlendirmeleri, açık oylama.
  if (await seedArchiveDemo(db, judging.id, organizer.id, hash, JUDGING_CONFIG)) console.log("Güz Mini Jam 2026 için takımlar ve teslim edilmiş oyunlar eklendi.");
  await seedGameAssets(db, judging.id);
  await db.event.update({ where: { id: judging.id }, data: { voteStartsAt: d(-1, 18), voteEndsAt: d(2, 18) } });
  // Demo jüri hesabı (ilk sıra): bir oyunu onayladı, birinde taslağı var, ikisi bekliyor. Teknik jüri hepsini, tasarım jürisi ikisini bitirdi.
  await seedEvaluations(db, judging.id, jurors, (j, g) => (j === 1 ? "SUBMITTED" : j === 0 ? (g === 0 ? "SUBMITTED" : g === 1 ? "DRAFT" : null) : g < 2 ? "SUBMITTED" : null), d(-1, 21));
  await seedVotes(db, judging.id, [4, 6, 3], d(-1, 19));

  // Game Jam aşamasındaki etkinlik: oylama, teslim bitince açılacak şekilde planlı.
  await db.event.update({ where: { id: ongoing.id }, data: { voteStartsAt: d(1, 18), voteEndsAt: d(3, 18) } });

  // ───────── Duyurular ve bildirimler ─────────
  // Arşivin sonuçları çoktan duyuruldu sayılır (yeniden bildirim gönderilmez).
  await db.event.updateMany({ where: { id: archived.id, resultsNotifiedAt: null }, data: { resultsNotifiedAt: d(-366, 16) } });
  await seedAnnouncements(db, open.id, organizer.id, [
    { title: "Başvurular açıldı", body: "BAÜN Game Jam 2027 başvuruları açıldı. Programcı ve tasarımcı kontenjanları sınırlı; transkriptini hazırlayıp başvurunu son güne bırakma.", audience: [], isPublic: true, pinned: true, publishAt: d(-5, 12) },
    { title: "Sık sorulanlar güncellendi", body: "Takım kurma, ekipman ve konaklama ile ilgili yeni sorular SSS bölümüne eklendi.", audience: ["APPLICANT"], isPublic: true, publishAt: d(-2, 15) },
  ]);
  await seedAnnouncements(db, ongoing.id, organizer.id, [
    { title: "Game Jam başladı — tema: Donmuş Zaman", body: "48 saat başladı! Tema: Donmuş Zaman. Takım sayfanızdan görevlerinizi planlayın; takıldığınız yerde eğitmenlerden destek isteyin. İyi oyunlar!", audience: ["PARTICIPANT"], isPublic: true, pinned: true, sendEmail: true, publishAt: d(-1, 10) },
    { title: "Yemek ve ikram saatleri", body: "Akşam yemeği 19:00'da B Blok kantininde. Gece 01:00'de çay, kahve ve atıştırmalık A Blok girişinde olacak.", audience: ["PARTICIPANT", "INSTRUCTOR", "ASSISTANT_INSTRUCTOR"], publishAt: d(-1, 14) },
    { title: "Jüri bilgilendirmesi", body: "Değerlendirme, teslim süresi dolunca açılacak. Kriterleri ve puan aralıklarını panelinizdeki Jüri değerlendirmesi sayfasından inceleyebilirsiniz.", audience: ["JURY"], publishAt: d(-1, 16) },
    { title: "Teslim öncesi kontrol listesi", body: "1) Oyunun tarayıcıda açıldığını deneyin. 2) Kapak görseli ve en az bir ekran görüntüsü ekleyin. 3) Oynanış talimatlarını yazın. 4) Jüriye sunulacak sürümü işaretleyin. Süre dolunca değişiklik yapılamaz.", audience: ["PARTICIPANT"], sendEmail: true, publishAt: d(0, 8) },
    { title: "Kapanış töreni", body: "Kapanış töreni ve oyun gösterimleri teslimden sonraki gün 15:00'te konferans salonunda. Herkes davetlidir.", audience: [], isPublic: true, publishAt: d(1, 19) },
    { title: "Teşekkür mesajı (taslak)", body: "Etkinliğe emek veren herkese teşekkürler. Geri bildirim formu bağlantısı eklenecek.", audience: [], publishAt: null },
  ]);
  await seedAnnouncements(db, judging.id, organizer.id, [
    { title: "Halk oylaması başladı", body: "Oyunları tarayıcıda oynayıp favorinize oy verebilirsiniz. Her hesabın tek oy hakkı var; oylama bitene kadar oyunuzu değiştirebilirsiniz.", audience: [], isPublic: true, pinned: true, publishAt: d(-1, 18) },
    { title: "Jüri değerlendirme takvimi", body: "Değerlendirmelerinizi sonuç açıklama tarihinden bir gün öncesine kadar onaylamanızı rica ederiz. Onaylanan değerlendirme kilitlenir.", audience: ["JURY"], publishAt: d(-1, 19) },
  ]);

  // ───────── Galeri (medya ve sosyal paylaşım) ─────────
  const archiveMedia = await seedMedia(db, archived.id, organizer.id, ["Açılış", "Jam gecesi", "Ödül töreni"], [
    { caption: "Tema açıklandı: Tek Tuş! Salon bir anda sessizleşti.", album: "Açılış", likes: 9, comments: ["O anı unutmam, herkes birbirine baktı.", "İlk beş dakikada üç fikir çıktı."] },
    { caption: "Takımlar masalarına yerleşti, ilk prototipler geliyor.", album: "Açılış", likes: 6, tagTeam: true },
    { caption: "Gece 02:00 — kahve, pizza ve çarpışma hataları.", album: "Jam gecesi", portrait: true, likes: 11, comments: ["Bu hata bizi iki saat uğraştırdı."] },
    { caption: "Pixel art masası: herkes kendi karakterini çiziyor.", album: "Jam gecesi", likes: 7, tagTeam: true },
    { caption: "Organizasyon ekibinden herkese günaydın çayı.", album: "Jam gecesi", likes: 5 },
    { caption: "Son yarım saat. Derleme alınıyor, eller titriyor.", album: "Jam gecesi", likes: 8, comments: ["Teslime 40 saniye kala yükledik!"] },
    { caption: "Oyun gösterimleri başladı.", album: "Ödül töreni", portrait: true, likes: 10 },
    { caption: "Birinci olan takım sahnede. Tebrikler!", album: "Ödül töreni", likes: 12, tagTeam: true, comments: ["Hak ettiniz!", "Seneye yine buradayız."] },
    { caption: "Kapanış: 48 saatin sonunda aynı salon.", album: "Ödül töreni", likes: 4 },
  ], d(-370, 19), 100);
  const judgingMedia = await seedMedia(db, judging.id, organizer.id, ["Jam gecesi"], [
    { caption: "Tema: Yankı. İlk fikirler tahtada.", album: "Jam gecesi", likes: 5, comments: ["Tahtadaki üçüncü fikir bizimdi."] },
    { caption: "Ses kaydı için koridorda yankı arıyoruz.", album: "Jam gecesi", portrait: true, likes: 7, tagTeam: true },
    { caption: "Takım içi: yarınki görev listesi (yalnızca ekip).", visibility: "EVENT", likes: 2 },
    { caption: "Gece vardiyası — ekranlar hâlâ açık.", album: "Jam gecesi", likes: 6, report: "Arka planda ben görünüyorum, iznim yoktu." },
    { caption: "Teslimden hemen önce son oynanış testi.", likes: 4, tagTeam: true },
    { caption: "Sahne arkası: jüri masası hazırlanıyor.", visibility: "EVENT", likes: 1 },
  ], d(-3, 19), 200);
  const ongoingMedia = await seedMedia(db, ongoing.id, organizer.id, ["Eğitim kampı", "Game Jam"], [
    { caption: "Eğitim kampından: Unity atölyesi.", album: "Eğitim kampı", likes: 8, comments: ["En verimli gündü."] },
    { caption: "Pixel art ve animasyon dersi.", album: "Eğitim kampı", portrait: true, likes: 6 },
    { caption: "Game Jam başladı! Tema: Donmuş Zaman.", album: "Game Jam", likes: 10, tagTeam: true, comments: ["Hadi bakalım!", "Bol şans herkese."] },
    { caption: "Takım toplantısı notları (yalnızca etkinlik üyeleri).", visibility: "EVENT", album: "Game Jam", likes: 3 },
    { caption: "İlk gece: masalar dolu, fikirler uçuşuyor.", album: "Game Jam", likes: 7 },
    { caption: "Destek masasında eğitmenlerle hata avı.", album: "Game Jam", likes: 5, tagTeam: true },
  ], d(-1, 11), 300);
  if (archiveMedia + judgingMedia + ongoingMedia > 0) console.log(`Galeri için ${archiveMedia + judgingMedia + ongoingMedia} demo paylaşım eklendi.`);

  // ───────── Belgeler ─────────
  // Arşivde yoklama verisi olmadığından katılım metninde devam oranı kullanılmaz.
  await seedCertificateTemplates(db, archived.id, { PARTICIPANT: { body: "{{tarihler}} tarihleri arasında düzenlenen {{etkinlik}} etkinliğine {{takim}} takımıyla katılmış, 48 saatlik yarışmayı başarıyla tamamlamıştır." } });
  const certificates = await seedArchiveCertificates(db, archived.id, organizer.id, d(-364, 11));
  if (certificates) console.log(`BAÜN Game Jam 2025 için ${certificates} belge eklendi.`);
  // Kış Kampı: eğitimler bitti (eğitmen belgeleri verilmeyi bekliyor); katılım belgesi jam bitince kendiliğinden verilir.
  await seedCertificateTemplates(db, ongoing.id, { PARTICIPANT: { autoIssue: true, requireSubmission: true }, INSTRUCTOR: { design: "classic" } });

  const openApps = await seedOpenApplications(db, open.id, hash);
  if (openApps) console.log(`${open.name} için ${openApps} sentetik başvuru eklendi.`);

  // ───────── Geçmiş eğitim programı, bütçe, envanter, ikram ve görevler ─────────
  for (const [ev, paid] of [[archived, true], [judging, false]] as const) {
    const n = await seedPastTrainings(db, ev.id, { start: ev.trainingStart!, instructorId: instructor.id, assistantId: assistant.id, organizerId: organizer.id, paid });
    if (n) console.log(`${ev.name} için ${n} eğitim, yoklama ve hakediş eklendi.`);
  }
  const orgIds = [organizer.id, organizer2.id];
  const budgets = [
    await seedBudgetDemo(db, archived.id, { around: archived.jamStart!, organizerIds: orgIds, progress: 1 }),
    await seedBudgetDemo(db, judging.id, { around: judging.jamStart!, organizerIds: orgIds, progress: 0.8, scale: 0.6 }),
    await seedBudgetDemo(db, ongoing.id, { around: ongoing.jamStart!, organizerIds: orgIds, progress: 0.55 }),
    await seedBudgetDemo(db, open.id, { around: open.jamStart!, organizerIds: orgIds, progress: 0.15, scale: 1.2 }),
  ].filter(Boolean).length;
  if (budgets) console.log(`${budgets} etkinlik için bütçe, envanter, ikram planı ve görevler eklendi.`);

  // Demo işareti eklenmeden önce kurulmuş veritabanları: örnek başvuru sahipleri yeniden oluşturulmadığı
  // için işaretsiz kalır. Demo şifresini taşıyan hesap örnek hesaptır; gerçek e-posta almaması için işaretlenir.
  const unmarked = await db.user.findMany({ where: { isDemo: false, anonymizedAt: null }, select: { id: true, passwordHash: true } });
  const demoIds: string[] = [];
  for (const u of unmarked) if (await bcrypt.compare(demoPassword, u.passwordHash)) demoIds.push(u.id);
  if (demoIds.length) {
    await db.user.updateMany({ where: { id: { in: demoIds } }, data: { isDemo: true } });
    console.log(`${demoIds.length} eski örnek hesap demo olarak işaretlendi.`);
  }

  console.log(`Seed tamam: admin=${admin.email}, 4 etkinlik, ${Object.keys(FACULTIES).length} fakülte.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
