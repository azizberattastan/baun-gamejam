# Mimari

BAÜN Game Jam Yönetim Platformu tek bir Next.js uygulamasıdır: arayüz, iş mantığı ve veri erişimi aynı
depoda ama **ayrı katmanlarda** durur. Bu belge katmanları, bir isteğin izlediği yolu ve teknoloji
seçimlerinin gerekçelerini anlatır. Veri modeli için [er-diyagrami.md](er-diyagrami.md), yetkiler için
[yetki-matrisi.md](yetki-matrisi.md), uç noktalar için [api.md](api.md) dosyasına bakın.

## 1. Katmanlar

| Katman | Nerede | Sorumluluk | Neyi YAPMAZ |
| --- | --- | --- | --- |
| Arayüz | `src/app/**/page.tsx`, `src/components/**` | Sayfaları çizer, formları gösterir, servisten gelen veriyi sunar | İş kuralı ve yetki kararı içermez (buton gizlemek güvenlik sayılmaz) |
| İstek katmanı | `src/server/actions/*.ts` (Server Action), `src/app/api/**/route.ts`, `src/app/play/**/route.ts` | Oturumu okur, girdiyi (Zod) doğrular, hız sınırını uygular, servisi çağırır, sonucu `ActionState` ya da HTTP yanıtına çevirir | Veritabanına iş kuralı yazmaz |
| İş mantığı — saf kurallar | `src/lib/*-rules.ts`, `src/lib/scoring.ts`, `src/lib/event-phase.ts`, `src/lib/event-layout.ts`, `src/lib/tabular.ts` | Hesap ve doğrulama: puanlama, takım dağıtımı, devam oranı, teslim penceresi, jüri puanı, belge koşulu, bütçe özeti, dosya imzası… | Veritabanına, diske, saate (parametre olarak alır) dokunmaz; bu yüzden birim testleri çok hızlıdır |
| İş mantığı — servisler | `src/server/services/*.ts` | Yetki kontrolü, transaction, kilit, kuralların veriye uygulanması, denetim kaydı, bildirim | HTTP, çerez, form bilgisi bilmez (test içinden doğrudan çağrılabilir) |
| Veri erişimi | `src/lib/db.ts` (Prisma istemcisi), `prisma/schema.prisma`, `prisma/migrations/` | İlişkisel model, kısıtlar, migrasyonlar | — |
| Altyapı | `src/lib/auth/*`, `src/lib/files.ts`, `src/lib/email.ts`, `src/lib/audit.ts`, `src/lib/rate-limit.ts`, `src/lib/http.ts`, `src/lib/env.ts` | Oturum, parola özeti, dosya saklama, e-posta kuyruğu, denetim kaydı, hız sınırı, ortam değişkenleri | — |

Servis katmanının HTTP'den habersiz olması bilinçli bir karardır: entegrasyon testleri
(`tests/integration/*.test.ts`) servis fonksiyonlarını gerçek PostgreSQL'e karşı doğrudan çağırır;
tarayıcı ya da sunucu ayağa kaldırmak gerekmez.

### Servis modülleri

| Dosya | Kapsam |
| --- | --- |
| `events.ts` | Genel (ziyaretçiye açık) etkinlik sorguları, arşiv kaydı ve arşiv araması, ana sayfa vitrini |
| `event-admin.ts` | Etkinlik oluşturma/kopyalama, genel bilgiler, takvim, sürümlü tema (logo, kapak, sayfa düzeni), başvuru alanları, kriterler, ekip |
| `event-content.ts` | Sponsorlar, SSS, öğrenci durumunun doğrulanması |
| `applications.ts`, `selection.ts` | Başvuru, puanlama, sıralama, kabul/ret, davet ve yedekler |
| `training.ts` | Eğitimler, materyal, soru-cevap, süre onayı, hakediş, yoklama (manuel + QR), devamsızlık uyarıları |
| `teams.ts`, `jam.ts` | Yaratıcı girdiler, takım oluşturma, takım alanı, görevler, devlog, destek, oyun kaydı, teslim, yayın |
| `jury.ts` | Jüri kriterleri, değerlendirme, sonuçların kesinleştirilmesi, ödüller, halk oylaması |
| `announcements.ts`, `notifications.ts`, `reminders.ts`, `mailer.ts` | Duyuru, uygulama içi bildirim, hatırlatma, e-posta şablonları ve gönderim durumu |
| `media.ts` | Fotoğraf/video, beğeni, yorum, etiket, şikâyet ve moderasyon, canlı duvar |
| `certificates.ts` | Belge şablonları, koşullu/otomatik verme, iptal, doğrulama, PDF |
| `budget.ts` | Bütçe kategorileri ve kalemleri, envanter ve tahsis, ikram planı, organizatör görevleri, maliyet raporu |
| `reports.ts` | Etkinlik raporu, yıllar arası karşılaştırma, dışa aktarım tabloları |
| `account.ts`, `system.ts` | Profil, oturumlar, hesap silme (anonimleştirme), kullanıcı yönetimi; fakülte/bölüm listeleri, veri saklama, denetim kaydı listesi |
| `credentials.ts`, `file-access.ts` | Tek kullanımlık bağlantılar (doğrulama/sıfırlama/aktivasyon); özel dosyaya (transkript) erişim kuralı |
| `dashboard.ts` | Panel ana sayfası: görev günlüğü ve role göre bekleyen işler |
| `github.ts` | GitHub profil özeti (harici servis) |

## 2. Bir isteğin yolu

### 2.1 Server Action (form gönderimi)

Örnek: organizatörün bir adayı kabul etmesi (`decideAction` → `decide`).

```mermaid
sequenceDiagram
    actor U as Organizatör (tarayıcı)
    participant F as ActionForm (istemci bileşeni)
    participant A as Server Action<br/>src/server/actions/selection.ts
    participant S as Servis<br/>src/server/services/selection.ts
    participant DB as PostgreSQL (Prisma)
    participant Q as E-posta kuyruğu<br/>EmailOutbox

    U->>F: "Kabul et" (gerekirse onay sorusu)
    F->>A: POST (Next.js Origin/Host denetimi + SameSite=Lax çerez)
    A->>A: getCurrentUser() — oturum çerezi → Session satırı
    A->>A: Zod ile girdi doğrulama
    A->>S: decide(user, applicationId, …, ip)
    S->>DB: başvuruyu oku (yoksa NotFoundError)
    S->>S: assertEventRole(user, eventId, ["ORGANIZER"])
    S->>DB: BEGIN, ardından Event satırını FOR UPDATE ile kilitle
    S->>DB: kontenjanı kilit altında say
    S->>DB: UPDATE Application + AuditLog, COMMIT
    S->>Q: kabul e-postası kuyruğa (transaction DIŞINDA)
    S-->>A: sonuç
    A->>A: revalidatePath(…)
    A-->>F: ActionState { ok, message }
    F-->>U: başarı / hata mesajı (yazılanlar silinmez)
```

Her Server Action aynı kalıbı izler:

1. `getCurrentUser()` ile oturum okunur; oturum yoksa ya da geçici şifre değiştirilmemişse işlem yapılmaz.
2. Girdi sunucuda yeniden doğrulanır (istemcideki doğrulama yalnızca kullanım kolaylığıdır).
3. Gerekliyse hız sınırı uygulanır (`enforceRateLimit`).
4. Servis çağrılır; **yetki kararı serviste** verilir.
5. `runAction` (`src/lib/errors.ts`) beklenen hatayı kullanıcı mesajına çevirir, beklenmeyeni gizler.

### 2.2 Route handler (dosya indirme / yükleme / dışa aktarım)

Örnek: transkript indirme (`GET /api/files/[id]`).

```mermaid
flowchart TD
    A[GET /api/files/:id] --> B{Oturum var mı?}
    B -- hayır --> N[404 Not found]
    B -- evet --> C{Hız sınırı<br/>apiRateLimit file 60/dk}
    C -- aşıldı --> L[429 + Retry-After]
    C -- uygun --> D[privateFileFor user, id<br/>src/server/services/file-access.ts]
    D --> E{Sahibi mi?<br/>Etkinliğin organizatörü mü?<br/>Sistem yöneticisi mi?}
    E -- hiçbiri --> N
    E -- evet --> F{İçerik silinmiş mi?<br/>purgedAt}
    F -- evet --> N
    F -- hayır --> G[Dosyayı storage/private altından oku]
    G --> H{Başkasının dosyası mı?}
    H -- evet --> I[AuditLog: file.read]
    H -- hayır --> J
    I --> J[200 application/pdf<br/>Cache-Control: private, no-store<br/>nosniff + CSP sandbox]
```

Route handler yalnızca Server Action'ın uygun olmadığı yerlerde kullanılır: ikili yanıt (PDF, CSV, XLSX,
görsel, video), ilerleme çubuklu büyük yükleme, dış zamanlayıcı ucu ve yalıtılmış oyun dosyaları.

## 3. Klasör düzeni

```
prisma/
  schema.prisma          veri modeli (tek doğruluk kaynağı)
  migrations/            sıralı SQL migrasyonları
  seed*.ts               sentetik demo verisi
src/
  app/                   sayfalar (App Router) ve route handler'lar
    (auth)/              giriş, kayıt, doğrulama, şifre sıfırlama
    etkinlikler/ oyunlar/ medya/ arsiv/ belge/ kvkk/ yoklama/   genel sayfalar
    panel/               oturum gerektiren sayfalar (rol bazlı menü)
    api/                 dosya, dışa aktarım, yükleme, bildirim, zamanlayıcı uçları
    play/                yalıtılmış HTML5 oyun dosyaları
  components/            tekrar kullanılabilir arayüz bileşenleri (ui/, charts/, events/, …)
  lib/                   saf kurallar (*-rules.ts) ve altyapı (auth/, db, files, email, audit, rate-limit)
  server/
    actions/             Server Action'lar ("use server")
    services/            iş mantığı
    jobs.ts              zamanlanmış işler
  instrumentation.ts     sunucu açılışında zamanlayıcıyı başlatır
tests/
  *.test.ts              birim testleri (saf kurallar)
  integration/           entegrasyon testleri (servisler, gerçek veritabanı)
  support/               test veri üreticisi (factory)
assets/fonts/            PDF'lere gömülen yazı tipleri
storage/                 yüklenen dosyalar (private/, media/, games/) — depoya girmez
docs/                    bu belgeler
```

Adlandırma tutarlıdır: bir modülün kuralı `src/lib/<modül>-rules.ts`, servisi
`src/server/services/<modül>.ts`, işlemleri `src/server/actions/<modül>.ts`, birim testi
`tests/<modül>-rules.test.ts`, entegrasyon testi `tests/integration/<modül>.test.ts` dosyasındadır.

## 4. Teknoloji seçimleri ve gerekçeleri

| Seçim | Gerekçe | Bedeli / alternatif |
| --- | --- | --- |
| **Next.js 15 (App Router)** | Arayüz ve sunucu tek projede, tek dilde. Sayfalar sunucuda çizilir: veri sorguları tarayıcıya gitmez, gizli alanlar istemci paketine sızmaz. Server Action'lar ayrı bir REST katmanı yazmadan tip güvenli form işlemi sağlar ve Origin denetimini kendisi yapar. | Ayrı bir API sunucusu yok; mobil uygulama gibi başka istemciler için REST katmanı eklenmesi gerekir. |
| **TypeScript (strict)** | Derleme zamanında tip güvenliği; Prisma'nın ürettiği türler sayesinde sorgu sonucu ile arayüz arasında tip kopukluğu olmaz. `tsc --noEmit` her değişiklikte çalıştırılır. | — |
| **PostgreSQL + Prisma** | İster ilişkisel veritabanı, normalizasyon, kısıt ve transaction gerektiriyor. PostgreSQL satır kilidini (`SELECT … FOR UPDATE`), `ON CONFLICT`'i ve kısmi tekilliği destekler. Prisma sorguları parametreli üretir (SQL injection'a karşı), migrasyonları sürümler. | Kilit gerektiren yerlerde ham SQL (`$queryRaw`, etiketli şablon — yine parametreli) yazılır. |
| **Tailwind CSS v4 + CSS değişkenleri** | Tasarım belirteçleri (renk, yazı tipi) CSS değişkenidir; açık/koyu tema ve **etkinliğe özel tema** aynı bileşenleri değiştirmeden çalışır (`EventScope`, `--ev-primary`). | — |
| **Sunucu tarafı oturum** (`src/lib/auth/session.ts`) | Oturum veritabanında satırdır: **iptal edilebilir** (şifre değişince, hesap pasifleşince, kullanıcı "oturumu kapat" deyince anında düşer). Çerezde yalnızca rastgele anahtar durur; veritabanında onun SHA-256 özeti saklanır. JWT'de iptal için ayrıca kara liste gerekirdi. | Her istekte bir oturum sorgusu (React `cache` ile istek başına bir kez). |
| **bcrypt (cost 12)** | Yavaş ve tuzlu parola özeti (`src/lib/auth/password.ts`). | — |
| **Zod** | Girdi doğrulama şemaları (`src/lib/validation.ts`, `src/lib/account-rules.ts`); sunucu her zaman yeniden doğrular. | — |
| **Zamanlanmış işler süreç içinde** (`src/server/jobs.ts`) | Planlı duyuru, hatırlatma, sonuç duyurusu, otomatik belge, süresi dolan davet, e-posta yeniden deneme, devamsızlık uyarısı ve veri saklama temizliği dakikada bir çalışır. Ayrı bir kuyruk servisi (Redis vb.) kurmadan yeterli. Her adım tekrar çalıştırılabilir olduğundan iki yerde aynı anda çalışsa da mükerrer üretmez. | Uzun ömürlü Node süreci ister; sunucusuz ortamda `/api/cron/tick` ucu dışarıdan çağrılır. |
| **pdfkit, sharp, fflate, qrcode** | PDF (belge, rapor), görsel yeniden kodlama (EXIF silme, WebP), zip okuma/XLSX üretme, QR kod. Hepsi sunucuda çalışır. | — |
| **Vitest** | Birim ve entegrasyon testleri aynı araçla. | Tarayıcı uçtan uca testleri ayrı tutulur (bkz. test raporu). |

## 5. Merkezi hata yönetimi

`src/lib/errors.ts`:

- `AppError(publicMessage, status)` — kullanıcıya gösterilebilir, beklenen hata. Alt türleri:
  `ForbiddenError` (403) ve `NotFoundError` (404).
- `runAction(fn)` — Server Action gövdesini sarar: `AppError` ise mesajı `ActionState` olarak döndürür;
  **beklenmeyen** hatada ayrıntıyı yalnızca sunucu günlüğüne yazar ve kullanıcıya genel bir mesaj gösterir
  (yığın izi, SQL hatası, dosya yolu dışarı çıkmaz). Next.js'in `redirect()`/`notFound()` sinyallerini yutmaz.
- Route handler'lar aynı ayrımı elle yapar (`AppError` → durum kodu; diğerleri → 500 ve genel mesaj).
- Sayfa düzeyinde `src/app/error.tsx` (yalnızca olay kodu gösterir) ve `src/app/not-found.tsx` vardır.
  Yönlendirme ve "bulunamadı" yanıtları gerçek HTTP durum koduyla (307 / 404) döner.
- Yetkisiz erişimde çoğu yerde bilinçli olarak **"bulunamadı"** dönülür (kaydın varlığı da sızmasın).

## 6. Ortamların ayrılması

| Ortam | Veritabanı | E-posta | Zamanlayıcı | Not |
| --- | --- | --- | --- | --- |
| Geliştirme | Yerel PostgreSQL ya da `npx prisma dev` (gömülü) | SMTP boşsa kuyruğa yazılır ve sunucu konsoluna basılır (yalnızca geliştirmede) | Süreç içinde, dakikada bir | `NODE_ENV=development`; CSP'ye `'unsafe-eval'` eklenir, HSTS gönderilmez |
| Test | Aynı şema, her test dosyası kendi önekli sentetik verisini oluşturup siler (`tests/support/factory.ts`) | Konsola da basılmaz; yalnızca `EmailOutbox` satırı oluşur | Başlatılmaz (`NODE_ENV=test`) | Birim testleri veritabanı kullanmaz |
| Üretim | Bulut PostgreSQL (Neon) | Gerçek SMTP (ayarlı değilse gönderim başarısız sayılır; içerik loglanmaz) | Süreç içinde ya da `/api/cron/tick` | `NODE_ENV=production`; çerez `Secure`, HSTS açık |

Ortama özgü her değer ortam değişkenidir ve açılışta `src/lib/env.ts` içinde Zod ile doğrulanır; eksik ya da
hatalı değişkende uygulama anlaşılır bir hatayla durur. Gizli değerler depoya girmez (`.gitignore`: `.env*`,
yalnızca `.env.example` izlenir).

## 7. Uzun işlemler istekleri bekletmez

- **E-posta:** `enqueueEmail` önce `EmailOutbox` satırını yazar, gönderimi beklemeden döner
  (`void deliver(id)`). SMTP yavaş ya da kapalı olsa da kullanıcının işlemi tamamlanır; gönderim başarısızsa
  satır `FAILED` kalır ve en çok 5 kez yeniden denenir (`src/lib/email.ts`).
- **Toplu işler:** duyuru dağıtımı, hatırlatmalar, otomatik belge verme, devamsızlık uyarıları ve veri
  saklama temizliği istek sırasında değil, zamanlayıcıda çalışır (`runDueJobs`). Bir adımın hatası diğer
  adımları durdurmaz; önceki tur bitmeden yenisi başlamaz.
- **Büyük yükleme:** oyun derlemesi ve medya, ilerleme çubuklu ayrı route handler'lardan yüklenir; boyut
  gövde okunmadan önce `Content-Length` ile denetlenir.
- **Sayfa geçişleri:** gezinme sırasında üstte bir ilerleme çubuğu gösterilir (`src/components/layout/nav-progress.tsx`,
  yalnızca istemcide çalışır). Bilinçli olarak `loading.tsx` (Suspense sınırı) kullanılmaz: kök düzeyde böyle bir sınır
  varken, kök düzeni yenileyen sunucu işlemleri **üretim derlemesinde** askıda kalıyordu (form "kaydediliyor"da
  takılıyor, veri kaydedilse de arayüz dönmüyordu) ve akış başladıktan sonra yönlendirme / 404 gerçek durum koduyla
  dönemiyordu. Sorun uçtan uca testlerle üretim derlemesinde yakalandı; ilgili test: `tests/e2e/site.e2e.ts` ›
  "etkinlik ayarı kaydedilir, başarı mesajı görünür…".

## 7a. Önbellek ve performans

- **Herkese açık veri önbelleği** (`src/server/public-data.ts`): ana sayfa, etkinlik sayfası, oyun kitaplığı, arşiv,
  sonuçlar ve galerinin ziyaretçi görünümü her ziyaretçiye aynı veriyi gösterir. Bu sorgular Next.js veri önbelleğinde
  30–60 saniye tutulur (`unstable_cache`); sayfa yine her istekte işlenir (oturum başlığı kişiye özeldir).
- **Ne önbelleklenmez:** oturuma, role ya da kişiye bağlı hiçbir veri (panel sayfaları, oy kutusu, üyeye özel galeri).
  Dosyaların erişim denetimi her istekte yeniden yapılır.
- **Zamana bağlı görünürlük:** yarışma teması ve sonuçlar için "açıklandı mı" bilgisi önbellek anahtarının parçasıdır;
  açıklanma anı geçtiği ilk istekte veri yeniden okunur. Açıklanmamış tema/sonuç önbelleğe hiç girmez.
- **Geçersiz kılma:** yönetim işlemleri `revalidatePath("/", "layout")` ya da `revalidateTag("public")` çağırır;
  değişiklik bir sonraki istekte görünür (uçtan uca testle doğrulanır). Diğer değişiklikler en geç süre dolunca yansır.
- **Tür güvenliği:** önbellek JSON saklar; tarih ve ondalıklar `src/lib/cache-codec.ts` ile işaretlenip geri kurulur.
- **Ara katman** (`src/middleware.ts`): oturum çerezi olmayan istek panel yollarında sayfa işlenmeden 307 ile girişe
  yönlendirilir (yalnızca kısa yol; yetki denetimi her sayfada ve serviste ayrıca yapılır).
- Ölçüm sonuçları (önce / sonra): `docs/test-raporu.md` §5.

## 8. Harici servis kesintileri

| Servis | Kullanım | Kesintide davranış |
| --- | --- | --- |
| GitHub API (`src/server/services/github.ts`) | Aday değerlendirmede profil özeti | 4 saniye zaman aşımı; bağlantı hatası, 5xx, hız sınırı ya da bozuk yanıtta `null` döner, sayfa özet olmadan çalışır. Yalnızca `https://github.com/<kullanıcı>` biçimindeki adres için istek atılır (SSRF engeli). Yanıt bir saat önbelleklenir. |
| SMTP | Tüm e-postalar | İşlem geri alınmaz; e-posta kuyrukta kalır, yeniden denenir, organizatör gönderim durumunu panelden görür. |

Uygulamanın çalışması için başka hiçbir dış servise istek atılmaz (yazı tipleri de projeye gömülüdür).
