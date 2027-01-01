# Tehdit analizi

Bu belge platformun korunması gereken varlıklarını, güven sınırlarını, STRIDE sınıflarına göre tehditleri ve
her tehdit için **kodda uygulanan** önlemi listeler. Sonunda OWASP ASVS ve OWASP Top 10 eşlemesi ile
**kalan riskler** dürüstçe verilmiştir. Referans: OWASP ASVS 4.0 ve OWASP Cheat Sheet Series.

## 1. Kapsam ve varlıklar

| Varlık | Neden değerli | Nerede |
| --- | --- | --- |
| Kimlik bilgileri (parola özeti, oturum, tek kullanımlık bağlantılar) | Hesap ele geçirme | `User.passwordHash`, `Session`, `AuthToken` |
| Öğrenci kişisel verisi (ad, öğrenci no, telefon, e-posta, GNO, transkript, başvuru metinleri) | KVKK; mahremiyet | `User`, `Application`, `storage/private/` |
| Ücret ve bütçe verisi (hakediş, tarife, sponsor tutarları) | Gizli finansal bilgi | `Earning`, `FeeRate`, `Sponsor.cashAmount`, bütçe tabloları |
| Değerlendirme verisi (aday puanları, özel notlar, jüri puanları, açıklanmamış sonuçlar) | Sürecin adaleti | `ApplicationScore`, `ApplicationNote`, `JuryEvaluation`, `GameResult` |
| Zamanla açılan sırlar (yarışma teması, planlı duyuru, sonuçlar) | Erken sızarsa yarışma bozulur | `Event.jamTheme`, `Announcement`, `GameResult` |
| Yüklenen dosyalar (oyun derlemeleri, medya) | Zararlı içerik taşıyabilir; depolama tüketir | `storage/games/`, `storage/media/` |
| Belgeler | Sahte ya da iptal edilmiş belgenin geçerli sayılması | `Certificate` |
| Bütünlük kayıtları (denetim kaydı, yoklama ve hakediş geçmişi) | İnkâr edilemezlik | `AuditLog`, `AttendanceChange`, `EarningAdjustment` |
| Sunucu gizli anahtarları | Tüm sistemin ele geçirilmesi | Ortam değişkenleri (`DATABASE_URL`, `SMTP_PASS`, `CRON_SECRET`) |

### Aktörler

Kimliği doğrulanmamış ziyaretçi · kayıtlı öğrenci · bir etkinliğin katılımcısı · eğitmen / jüri (kısmi yetki) ·
**başka etkinliğin** organizatörü (yetkili ama yanlış kapsamda — en önemli iç tehdit) · oyun yükleyen takım
(yüklenen kod güvenilmezdir) · otomatik araçlar (tarama, kaba kuvvet).

### Güven sınırları

```mermaid
flowchart LR
    subgraph Internet[Güvenilmeyen]
        B[Tarayıcı]
        G[Yüklenen oyun kodu<br/>opak kökenli sandbox]
        X[Dış zamanlayıcı]
    end
    subgraph App[Uygulama sunucusu]
        RH[Route handler / Server Action<br/>oturum + girdi doğrulama + hız sınırı]
        SV[Servis katmanı<br/>yetki + iş kuralı + denetim kaydı]
        JB[Zamanlanmış işler]
    end
    subgraph Data[Veri]
        DB[(PostgreSQL)]
        FS[(storage/ diski)]
    end
    subgraph Ext[Dış servisler]
        GH[GitHub API]
        SM[SMTP]
    end
    B -- HTTPS, çerez --> RH
    G -- yalnızca kendi dosyaları, çerezsiz --> RH
    X -- Bearer CRON_SECRET --> RH
    RH --> SV
    JB --> SV
    SV --> DB
    SV --> FS
    SV -- zaman aşımlı, yalnızca github.com --> GH
    SV -- kuyruk üzerinden --> SM
```

Sınır kuralları: tarayıcıdan gelen her şey güvenilmezdir (form alanı, dosya adı, MIME türü, gizli alan, URL
parametresi); yüklenen oyun kodu sitenin kendi kökeninde **çalışmaz**; dış servis yanıtı doğrulanmadan
kullanılmaz ve kesintisi sistemi durdurmaz.

## 2. STRIDE tehditleri ve önlemler

### 2.1 Spoofing — kimlik taklidi

| Tehdit | Önlem | Kod |
| --- | --- | --- |
| Parola tahmini / kaba kuvvet | Başarısız girişte hız sınırı: e-posta başına 5, IP başına 20 deneme / 15 dk; veritabanında sayıldığı için birden çok sunucuda tutarlı | `isLoginBlocked` — `src/lib/rate-limit.ts`; `loginAction` — `src/server/actions/auth.ts` |
| Kullanıcı adı tespiti | Hesap var/yok ayrımı yapılmaz: giriş, kayıt ve sıfırlama isteği aynı mesajı döndürür; hesap yokken de aynı sürede parola karşılaştırması yapılır | `fakeVerify` — `src/lib/auth/password.ts` |
| Zayıf parola / özetin kırılması | En az 10 karakter, büyük + küçük harf + rakam; bcrypt (cost 12) | `passwordSchema` — `src/lib/validation.ts`; `password.ts` |
| Oturum çalma (XSS ile çerez okuma) | Çerez `httpOnly`; üretimde `Secure`; `SameSite=Lax` | `createSession` — `src/lib/auth/session.ts` |
| Veritabanı sızarsa oturum / bağlantı kullanımı | Oturum anahtarı ve tek kullanımlık bağlantılar veritabanında yalnızca SHA-256 özeti olarak saklanır | `session.ts`, `src/server/services/credentials.ts`, `src/lib/crypto.ts` |
| Ele geçirilmiş oturumun sürmesi | Oturum iptal edilebilir: şifre değişince diğer oturumlar, sıfırlamada/pasifleştirmede tümü kapanır; kullanıcı açık oturumlarını görüp kapatabilir; 7 gün sonra kendiliğinden biter | `revokeAllSessions`; `listSessions`, `revokeSession` — `account.ts` |
| Geçici kimlik bilgisinin yeniden kullanılması | Doğrulama / sıfırlama / aktivasyon bağlantıları tek kullanımlık ve sürelidir (24 saat / 30 dk / 72 saat); koşullu güncelleme eş zamanlı iki kullanımda da tek başarı verir; yeni bağlantı eskisini geçersiz kılar. Geçici şifre e-postayla dolaşmaz | `consumeToken`, `issueToken`, `setPasswordWithToken` — `credentials.ts` (kabul testi 05) |
| Üniversite dışından kayıt | Yalnızca izinli alan adları (`ALLOWED_EMAIL_DOMAINS`); başvuru için e-posta doğrulaması şart. Öğrencilik durumu OBS varmış gibi varsayılmaz: organizatör transkripti inceleyip işaretler | `registerAction`; `submitApplication`; `setStudentVerified` |
| Zamanlayıcı ucunun dışarıdan tetiklenmesi | `CRON_SECRET` yoksa uç 404 döner; varsa sabit zamanlı karşılaştırmayla `Bearer` anahtarı istenir | `src/app/api/cron/tick/route.ts` |
| Sahte belge | Belge numarası 55 bit rastgele + denetim simgesi; doğrulama sayfası kaydı veritabanından okur; numara taraması IP başına 20 ıskadan sonra 15 dk engellenir | `verifyCertificate` — `certificates.ts`; `src/lib/certificate-rules.ts` |

### 2.2 Tampering — verinin yetkisiz değiştirilmesi

| Tehdit | Önlem | Kod |
| --- | --- | --- |
| SQL injection | Tüm sorgular Prisma ile parametreli; ham SQL yalnızca `$queryRaw` etiketli şablonuyla yazılır (değerler yine parametre olarak gider); uygulama kodunda (`src/`) metin birleştirme ve `$queryRawUnsafe` kullanılmaz. (Yalnızca bakım betiği `scripts/restore.ts`, tablo ve sütun adlarını veritabanı kataloğundan okuyarak `Unsafe` çağrılar yapar; değerler orada da parametredir ve kullanıcı girdisi içermez.) | `src/server/services/*.ts`, `src/lib/rate-limit.ts` |
| CSRF | Server Action'larda Next.js Origin/Host denetimi; elle yazılan POST uçlarında `isSameOrigin`; `SameSite=Lax` çerez; GET uçları durum değiştirmez | `src/lib/http.ts`; [api.md](api.md) |
| Gizli alan / kimlik değiştirerek başkası adına işlem | Kullanıcı kimliği istekten alınmaz, oturumdan gelir; kayıtlar `(id, eventId)` ya da `(id, userId)` ile aranır | [yetki-matrisi.md](yetki-matrisi.md) |
| İstemci doğrulamasının atlanması | Sunucu her girdiyi yeniden doğrular (Zod şemaları, kural modülleri); uzunluk, aralık, biçim, enum | `src/lib/validation.ts`, `src/lib/*-rules.ts`, `src/server/actions/*.ts` |
| Son tarihten sonra teslim / değişiklik | Son tarih transaction içinde, satır kilidi altında denetlenir | `submitVersion` — `jam.ts` (kabul testi 13) |
| Onaylanmış kaydın sonradan değiştirilmesi | Onaylı jüri değerlendirmesi kilitlidir; kesinleşen ve açıklanan sonuç değiştirilemez; onaylı hakediş tarifeden etkilenmez; ödenmiş hakediş düzeltilemez | `jury.ts`, `training.ts` (kabul testleri 14, 16) |
| Yarış durumuyla kuralın delinmesi (kota, tek oy, stok, tek belge) | Satır kilidi, koşullu güncelleme, tekil kısıt + `ON CONFLICT` | [er-diyagrami.md](er-diyagrami.md) §4 (kabul testleri 02, 09, 24) |
| Ağırlık / kural ayarlarının tutarsız kaydı | Ağırlık toplamı 100 değilse reddedilir; puanlanmış kriter silinemez | `validateWeights` — `src/lib/scoring.ts`; `validateCriteria` — `src/lib/jury-rules.ts` (kabul testi 15) |
| Sentetik demo adreslerine gerçek e-posta gitmesi (adresler gerçek alan adında: başkasının kutusuna düşebilir ya da toplu geri dönüş gönderen hesabı engelletir) | Seed hesapları `isDemo` ile işaretlenir; SMTP açıkken bu alıcılara gönderim yapılmaz, ileti `SKIPPED` olur ve yeniden denenmez | `isDemoRecipient`, `deliver` — `src/lib/email.ts`; `tests/integration/email-demo.test.ts` |
| E-posta başlığı enjeksiyonu / şablonla içerik enjeksiyonu | Konu tek satıra indirilir; değişken değerleri yeniden işlenmez; bilinmeyen değişken reddedilir | `cleanSubject`, `renderTemplate`, `validateTemplate` — `src/lib/notify-rules.ts` |
| CSV / Excel formül enjeksiyonu | `=`, `+`, `-`, `@`, sekme, satır başı ile başlayan metnin başına tek tırnak | `neutralize` — `src/lib/tabular.ts`; dışa aktarım route'ları |

### 2.3 Repudiation — inkâr

| Tehdit | Önlem | Kod |
| --- | --- | --- |
| "Ben yapmadım" (karar, ödeme, iptal, silme) | Kritik işlemler `AuditLog`'a yazılır: yapan, işlem, kayıt, zaman, IP, bağlam | `audit` — `src/lib/audit.ts`; servislerde ~her yazma işlemi |
| Yoklama / hakediş / takım kayıtlarının sessizce değişmesi | Değişiklik geçmişi ayrı tablolarda; mevcut kaydı değiştirmek gerekçe ister | `AttendanceChange`, `EarningAdjustment`, `TeamChange`, `DeadlineExtension` |
| Kişisel veriye erişimin izlenememesi | Başkasının transkriptini açma ve her dışa aktarım kayda geçer | `file.read`, `application.export`, `earning.export`, `report.export` |
| Kayıtların incelenememesi | Sistem yöneticisi için süzülebilir denetim kaydı ekranı | `listAudit` — `system.ts`; `/panel/sistem?sekme=denetim` |

### 2.4 Information disclosure — bilgi sızması

| Tehdit | Önlem | Kod |
| --- | --- | --- |
| IDOR / BOLA (kimlik tahminiyle başkasının kaydı) | Her okuma yetki denetiminden geçer; yetkisize "bulunamadı"; kimlikler sıralı değil (`cuid`) | `privateFileFor` (kabul testi 06), `certificatePdf`, `fileForViewer`, `teamScope`, `listEarnings` (18) |
| Yetkisiz etkinliğe erişim | Rol etkinlik bazlıdır; başka etkinliğin organizatörü hiçbir yönetim verisine ulaşamaz | `assertEventRole` (kabul testi 07) |
| Yarışma temasının / sonuçların / planlı duyurunun erken okunması | Genel sorgular bu alanları hiç seçmez; görünürlük her okumada zamanla denetlenir | `revealedJamTheme` — `events.ts` (kabul testi 11); `getPublicResults`; `publicAnnouncements` |
| Genel sayfalarda kişisel veri | Genel sorgular açık `select` listesi kullanır: öğrenci no, e-posta, telefon, GNO, sponsor tutarı, jüri kimliği seçilmez; arşivde ad "Ad S." biçimindedir | `publicEventSelect`, `getEventRecord` — `events.ts`; `publicGameSelect` — `jam.ts` |
| XSS | React çıktıyı kaçırır; `dangerouslySetInnerHTML` yalnızca sabit tema betiği ve sunucuda üretilen QR SVG'si için kullanılır; kullanıcı bağlantıları `https://` ile sınırlıdır; SVG yüklemesi kabul edilmez; CSP | `src/app/layout.tsx`, `qr-screen.tsx`, `live-wall.tsx`; `next.config.ts` |
| Yüklenen dosyanın tarayıcıda betik olarak çalışması | Tür içerik imzasından belirlenir; yanıtlar `nosniff` + `CSP: sandbox` taşır; fotoğraflar yeniden kodlanır | `src/lib/file-rules.ts`, `src/lib/media-rules.ts`, `savePhoto` — `src/lib/files.ts` |
| Fotoğraf üstverisinden konum sızması | EXIF (GPS dahil) yeniden kodlamada silinir | `savePhoto` |
| Oyun kodunun oturuma / veriye erişmesi | `CSP: sandbox allow-scripts`: opak köken; çerez, yerel depo, üst sayfa, form, dış ağ yok | `src/app/play/[token]/[...path]/route.ts` (kabul testi 23) |
| Hata mesajında iç ayrıntı | Beklenmeyen hatada genel mesaj; ayrıntı yalnızca sunucu günlüğünde; hata sayfası yalnızca olay kodu gösterir | `runAction` — `src/lib/errors.ts`; `src/app/error.tsx` |
| Gizli anahtarın istemciye ya da depoya gitmesi | `.env*` depoda izlenmez; `env.ts` ve `db.ts` `server-only`'dir (istemci paketine alınırsa derleme hata verir); `NEXT_PUBLIC_` değişkeni yoktur | `.gitignore`, `src/lib/env.ts` |
| Loglarda gizli bilgi | Denetim kaydına parola, bağlantı anahtarı, transkript, telefon yazılmaz (profil değişikliğinde yalnızca değişen alan adları); e-posta metinleri panelde gösterilmez | `audit` çağrıları; `updateProfile`; `getOutbox` — `mailer.ts` |
| Açık yönlendirme | Giriş sonrası hedef ve bildirim bağlantıları yalnızca site içi yol olabilir | `safeNext` — `auth.ts`; `isInternalPath` — `notify-rules.ts` |
| SSRF | Dış istek yalnızca `api.github.com`'a, doğrulanmış kullanıcı adıyla yapılır | `fetchGithubSummary` — `github.ts` (kabul testi 21) |
| Kişisel verinin gereğinden uzun tutulması | Ayarlanabilir saklama süreleri ve günlük temizlik; kullanıcı hesabını ve verisini silebilir (anonimleştirme) | `runRetention` — `system.ts`; `deleteOwnAccount` — `account.ts`; `/kvkk` |
| İptal edilmiş belgeden bilgi | Doğrulama sayfası iptal edilen belgede ad ve gerekçe göstermez | `verifyCertificate` (kabul testi 22) |

### 2.5 Denial of service — hizmet engelleme

| Tehdit | Önlem | Kod |
| --- | --- | --- |
| İstek seli | Uç nokta ve işlem bazında hız sınırları (yükleme, dışa aktarım, yorum, beğeni, oy, QR, başvuru, profil…) | `rateLimit`, `enforceRateLimit`, `apiRateLimit` — `src/lib/rate-limit.ts`; liste: [api.md](api.md) |
| Dev dosya / zip bombası / piksel bombası | Boyut `Content-Length` ile gövde okunmadan denetlenir; zip'te dosya sayısı, tek dosya ve açılmış toplam sınırı (bildirilen boyuta güvenilmez, açılmış boyut yeniden ölçülür); görselde 40 MP sınırı | `BUILD_LIMITS` — `file-rules.ts`; `extractBuild`, `savePhoto` — `files.ts` |
| Depolamanın doldurulması | Takım başına 300 MB derleme kotası; kişi başına etkinlikte 80 paylaşım; en çok 6 ekran görüntüsü; SSS için 40 soru sınırı | `TEAM_BUILD_QUOTA` — `jam.ts`; `MEDIA_LIMITS` — `media-rules.ts` |
| Yavaş dış servis | GitHub isteğinde 4 sn zaman aşımı; e-posta istek dışında gönderilir | `github.ts`, `src/lib/email.ts` |
| Pahalı sorgular | Listeler sunucuda sayfalanır ve süzülür; süzülen alanlarda indeks | başvuru, kullanıcı, denetim, bildirim, galeri listeleri |
| Zamanlanmış işlerin üst üste binmesi | Önceki tur bitmeden yenisi başlamaz; her adım tekrar çalıştırılabilir | `startScheduler`, `runDueJobs` — `src/server/jobs.ts` |

### 2.6 Elevation of privilege — yetki yükseltme

| Tehdit | Önlem | Kod |
| --- | --- | --- |
| Arayüzü atlayıp yetkisiz işlem çağırma | Yetki serviste denetlenir; arayüz yalnızca gösterim yapar | `assertEventRole`, `hasEventRole` — `src/lib/auth/authz.ts` |
| Bir etkinlikteki rolün başka etkinlikte kullanılması | Roller `(etkinlik, kullanıcı, rol)` üçlüsüdür; her denetim etkinlik kimliğiyle yapılır | `EventMember` |
| Organizatörün jüri puanına müdahalesi | Organizatör ve yönetici puan veremez; yalnızca gerekçeyle yeniden açabilir | `isJuror`, `reopenEvaluation` — `jury.ts` |
| Çıkarılan üyenin eski yetkiyle devam etmesi | Roller her istekte veritabanından okunur; rol/oturum iptali bir sonraki istekte etkilidir | `getCurrentUser` (kabul testi 12) |
| Kendi kendine yönetici olma / son yöneticinin kaybı | Yöneticiliği yalnızca yönetici verir; kendi yetkisini kaldıramaz; en az bir etkin yönetici kalır | `setSystemAdmin`, `setUserActive` — `account.ts` |
| Yüklenen dosyanın sunucuda çalışması | Dosyalar yalnızca statik okunur; depolama `public/` dışındadır; ad ve uzantı sunucuda üretilir; yol dizin dışına çıkamaz | `files.ts`; `safePlayPath` — `file-rules.ts` (kabul testi 19) |
| Geçici şifreli hesabın işlem yapması | `mustChangePassword` olan hesap şifresini değiştirmeden hiçbir action çalıştıramaz | action dosyalarındaki `actor()`; `requireActiveUser` |

## 3. OWASP ASVS eşlemesi

| ASVS bölümü | Durum | Uygulama |
| --- | --- | --- |
| V1 Mimari ve tehdit modelleme | ✔ | Katmanlı mimari ([mimari.md](mimari.md)); bu belge |
| V2 Kimlik doğrulama | ✔ kısmen | Parola politikası, bcrypt, hız sınırı, tek kullanımlık bağlantılar, e-posta doğrulama. Çok etkenli doğrulama ve sızdırılmış parola listesi denetimi yok |
| V3 Oturum yönetimi | ✔ | Sunucu tarafı, iptal edilebilir, özetle saklanan oturum; güvenli çerez öznitelikleri; şifre değişiminde iptal |
| V4 Erişim denetimi | ✔ | Rol + etkinlik + sahiplik; varsayılan ret; IDOR testleri |
| V5 Doğrulama, temizleme, kodlama | ✔ | Zod ve kural modülleri; parametreli sorgu; React çıktı kaçışı; CSV/XLSX formül kaçışı |
| V6 Saklanan kriptografi | ✔ | Parola için bcrypt; anahtarlar için `crypto.randomBytes` (256 bit) ve SHA-256; QR için HMAC-SHA256 |
| V7 Hata yönetimi ve günlükleme | ✔ kısmen | Merkezi hata yönetimi, denetim kaydı. Günlükler süreç çıktısındadır; merkezi günlük toplama ve uyarı yok |
| V8 Veri koruma | ✔ kısmen | Özel yanıtlarda `no-store`; saklama süreleri ve silme; açık `select`. Veritabanı ve disk şifrelemesi barındırma sağlayıcısına bağlı |
| V9 İletişim | ✔ (üretimde) | HSTS, `Secure` çerez; HTTPS barındırma katmanında sonlanır |
| V10 Zararlı kod | ✔ kısmen | Yüklenen kod çalıştırılmaz / sandbox'ta sunulur. Bağımlılıklar için `npm audit` elle çalıştırılır |
| V11 İş mantığı | ✔ | Kota, son tarih, tek oy, onaylı kayıtların korunması; eş zamanlılık kontrolleri |
| V12 Dosyalar ve kaynaklar | ✔ kısmen | İmza denetimi, boyut ve kota, rastgele ad, dizin dışına çıkış engeli, yetki kontrollü sunum. Antivirüs taraması yok |
| V13 API | ✔ | Köken denetimi, hız sınırı, tür doğrulaması, önbellek başlıkları |
| V14 Yapılandırma | ✔ kısmen | Güvenlik başlıkları, ortam değişkenleri, `poweredByHeader: false`. CSP'de `'unsafe-inline'` var |

## 4. OWASP Top 10 (2021) kapsamı

| Risk | Karşılık |
| --- | --- |
| A01 Broken Access Control | Servis katmanında rol/etkinlik/sahiplik denetimi; "bulunamadı" ilkesi; kabul testleri 06, 07, 12, 14, 18 |
| A02 Cryptographic Failures | bcrypt; özetle saklanan oturum ve bağlantılar; HTTPS + HSTS; gizli anahtarlar ortam değişkeninde |
| A03 Injection | Parametreli sorgu; çıktı kaçışı; formül, başlık ve şablon enjeksiyonu önlemleri |
| A04 Insecure Design | Tehdit modeli; kritik kuralların veritabanı kısıtı ve kilitle zorlanması; varsayılan dar kapsam (medya "etkinliğe özel" başlar) |
| A05 Security Misconfiguration | Güvenlik başlıkları; açılışta ortam doğrulaması; hata ayrıntısı dışarı verilmez |
| A06 Vulnerable Components | Az sayıda, yaygın bağımlılık; `npm run audit:deps` (sonucu ve değerlendirmesi `docs/test-raporu.md` §6) |
| A07 Identification & Authentication Failures | Hız sınırı, parola politikası, oturum iptali, tek kullanımlık bağlantılar |
| A08 Software & Data Integrity Failures | Yüklenen içerik doğrulanır ve çalıştırılmaz; migrasyonlar sürümlüdür; belge ve sonuç kayıtları anlık görüntüdür |
| A09 Logging & Monitoring Failures | Denetim kaydı ve inceleme ekranı; e-posta gönderim durumu. Otomatik alarm yok (bkz. kalan riskler) |
| A10 SSRF | Dış istek hedefi sabit; kullanıcı girdisinden yalnızca doğrulanmış GitHub kullanıcı adı alınır |

## 5. Güvenlik başlıkları (`next.config.ts`)

| Başlık | Değer | Amaç |
| --- | --- | --- |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'` | Dış betik, çerçeveleme ve form hedefi kısıtı |
| `X-Content-Type-Options` | `nosniff` | Tarayıcının tür tahmini yapmaması |
| `X-Frame-Options` | `DENY` | Clickjacking |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Bağlantıdaki anahtarların dış siteye sızmaması |
| `Permissions-Policy` | `camera=(self), microphone=(), geolocation=()` | Kamera yalnızca QR okutma için |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains; preload` (yalnızca üretim) | HTTPS zorunluluğu |

`/play/` altındaki oyun dosyaları bu başlıkları değil, kendi sandbox CSP'sini taşır.

## 6. Kalan riskler ve bilinen sınırlılıklar

Aşağıdakiler bilinçli olarak kabul edilmiş ya da henüz giderilmemiş risklerdir.

| Risk | Etki | Azaltıcı etken / öneri |
| --- | --- | --- |
| CSP `script-src` içinde `'unsafe-inline'` | Bir XSS açığı bulunursa satır içi betik çalışabilir | React kaçışı ve girdi kısıtları ilk savunma hattı. Öneri: nonce tabanlı CSP |
| Dosyalar yerel diskte (`storage/`) | Sunucu diski kalıcı değilse dosyalar kaybolur; yatay ölçeklemede paylaşılmaz | Kalıcı disk şart ([kurulum-ve-deploy.md](kurulum-ve-deploy.md)). Öneri: nesne depolama |
| Antivirüs / zararlı yazılım taraması yok | Zararlı içerikli bir dosya başka kullanıcıya indirilebilir | Yalnızca içerik imzası, tür, boyut ve yol denetlenir; dosyalar sunucuda çalıştırılmaz, tarayıcıda sandbox'ta açılır; transkripti yalnızca organizatör açar |
| Oyunlar siteyle aynı alan adından sunuluyor | Sandbox CSP tek savunma katmanı | Opak köken çerez ve depoya erişimi engeller. Öneri: ayrı alan adı (`oyun.` alt alanı) |
| Oyun CSP'sinde `'unsafe-eval'` ve `'unsafe-inline'` | Oyun kendi sandbox'ı içinde serbesttir | Oyun motorları gerektiriyor; sandbox dışına çıkış yok |
| İstemci IP'si vekil sayısı ayarına bağlı | `TRUSTED_PROXY_HOPS` yanlış ayarlanırsa (ör. önünde iki vekil varken 1) tüm istekler aynı vekil IP'sinden gelmiş görünür ve IP bazlı sınırlar gereğinden sıkı ya da gevşek çalışır | Başlığın ilk değeri değil, güvenilir vekilin yazdığı sağdan N. değer okunur (`src/lib/client-ip.ts`); istemcinin eklediği sahte değerler yok sayılır. Hesap bazlı sınırlar etkilenmez. Barındırmaya göre değer doğrulanmalı |
| Sabit pencereli hız sınırı | Pencere sınırında kısa süreli iki kat istek mümkün | Kötüye kullanımı sınırlamak için yeterli; kayan pencere gerekmedi |
| Çok etkenli doğrulama, CAPTCHA, cihaz parmak izi yok | Ele geçirilen parola tek başına yeterli; otomatik kayıt denemeleri yalnızca hız sınırıyla kısıtlı | Yalnızca doğrulanmış üniversite e-postası işlem yapabilir |
| Halk oylaması hesap tabanlı | Çok sayıda üniversite hesabı açabilen biri oyu etkileyebilir | Hesap başına tek oy, e-posta doğrulaması, oy değiştirme sınırı |
| SMTP ayarlı değilse üretimde e-posta gönderilemez | Doğrulama / sıfırlama e-postaları kuyrukta "başarısız" olarak bekler | Gövde üretimde ASLA loglanmaz (`src/lib/email.ts`); yalnızca geliştirmede konsola yazılır. Üretimde `SMTP_HOST` tanımlanmalı; tanımlanınca kuyruk yeniden denenir |
| Beklenmeyen hatalar `console.error` ile günlüğe yazılır | Hata nesnesi istisnai durumda veri parçası içerebilir | Günlüklere erişim kısıtlanmalı; merkezi günlükleme ve alarm yok |
| Belgelerde e-imza yok | Belgenin geçerliliği yalnızca doğrulama sayfasıyla kanıtlanır | QR / numara ile doğrulama; iptal anında yansır |
| Videolar yeniden kodlanmaz | Video üstverisi silinmez | Tür ve boyut imzadan doğrulanır |
| Moderasyon insan incelemesine dayanır | Uygunsuz içerik bildirilene kadar görünebilir | Üç şikâyette otomatik gizleme; varsayılan görünürlük "etkinliğe özel" |
| Veritabanı ve yedeklerde alan düzeyinde şifreleme yok | Veritabanına doğrudan erişen kişi kişisel veriyi okur | Parola ve anahtarlar özetlidir; erişim barındırma sağlayıcısında kısıtlanmalı; yedekler şifreli saklanmalı ([yedekleme.md](yedekleme.md)) |
| Denetim kaydı aynı veritabanında | Veritabanı yöneticisi kayıtları değiştirebilir | Uygulama arayüzünde silme/düzenleme yolu yok; saklama süresi dolanlar otomatik silinir |
| Eş zamanlılık testleri yerelde tek bağlantıda koşuyor | Kilitlerin gerçek paralel davranışı yerelde kanıtlanmıyor | Testler üretim benzeri PostgreSQL'de yeniden koşulmalı |
| Canlı ortam güvenlik taraması yapılmadı | Yapılandırma hataları fark edilmeyebilir | Yayına alındıktan sonra başlık ve TLS taraması önerilir |
