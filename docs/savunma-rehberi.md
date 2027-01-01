# Savunma rehberi

Bireysel savunma için kısa başvuru: mimariyi, veri modelini ve güvenliği nasıl anlatacağın; 24 kritik kabul
testinin her birini hangi kodun sağladığı ve hangi testin doğruladığı; canlı kod değişikliği istenirse nereye
dokunacağın. Ayrıntılar: [mimari.md](mimari.md), [er-diyagrami.md](er-diyagrami.md),
[yetki-matrisi.md](yetki-matrisi.md), [api.md](api.md), [tehdit-analizi.md](tehdit-analizi.md).

## 1. Mimari — iki dakikada

> "Tek bir Next.js uygulaması; ama üç katman birbirinden ayrı.
> **Arayüz** `src/app` ve `src/components`: sayfalar sunucuda çizilir, veriyi servisten alır, iş kuralı içermez.
> **İş mantığı** iki parça: `src/lib/*-rules.ts` saf fonksiyonlar — puanlama, takım dağıtımı, devam oranı,
> teslim penceresi; veritabanına dokunmadıkları için birim testleri milisaniyeler sürer. `src/server/services`
> ise bu kuralları veriye uygular: yetkiyi denetler, transaction açar, kilit alır, denetim kaydı yazar.
> **Veri erişimi** Prisma ve PostgreSQL.
> Tarayıcıdan gelen istek önce bir Server Action'a düşer (`src/server/actions`): oturumu okur, girdiyi Zod ile
> doğrular, servisi çağırır. Yetki kararı action'da değil serviste verilir; böylece aynı kural hangi yoldan
> çağrılırsa çağrılsın geçerlidir ve entegrasyon testleri servisi doğrudan gerçek veritabanına karşı çalıştırır.
> Dosya indirme, yükleme ve dışa aktarım gibi ikili yanıtlar route handler'dır.
> Zamana bağlı işler — planlı duyuru, hatırlatma, sonuç açıklama — `src/server/jobs.ts` içinde dakikada bir
> çalışır; e-posta bir kuyruğa yazılır, yani yavaş bir posta sunucusu kullanıcının işlemini bekletmez."

Sorulursa:

| Soru | Cevap |
| --- | --- |
| Neden ayrı bir REST API yok? | Server Action'lar tip güvenli ve CSRF denetimi hazır geliyor; tek istemci bu web arayüzü. İkili yanıtlar ve dış zamanlayıcı için route handler var ([api.md](api.md)). |
| Neden JWT değil? | Oturumun **iptal edilebilmesi** gerekiyordu (şifre değişimi, pasifleştirme, "oturumu kapat"). Oturum veritabanında satır; çerezde yalnızca rastgele anahtar, veritabanında onun özeti. |
| Modülerlik nerede? | Her modülün dört dosyası aynı adla: `lib/<modül>-rules.ts`, `server/services/<modül>.ts`, `server/actions/<modül>.ts`, `tests/…`. Yeni modül eklemek bu kalıbı tekrarlamak. |
| "Yapılandırılabilir" ne demek? | Kontenjan, öncelik, başvuru alanları, takım kuralları, devam eşiği, girdi türleri, ücretler, jüri kriterleri, belge koşulları, tarihler, tema, saklama süreleri **veritabanında** ve panelden değişiyor; kodda sabit değil. |
| Hata yönetimi? | `AppError` beklenen hata; `runAction` onu kullanıcı mesajına çevirir, beklenmeyeni gizler (`src/lib/errors.ts`). |
| Harici servis çökerse? | GitHub özeti `null` döner, sayfa çalışır; e-posta kuyrukta kalır ve yeniden denenir. |

## 2. Veri modeli — ana fikirler

1. **Her şey etkinliğe bağlı.** `Event` merkezde; roller `EventMember(eventId, userId, role)` ile etkinlik
   bazlı. Aynı kişi aynı etkinlikte birden çok rol alabilir (tekil anahtar üçlü).
2. **Kurallar veritabanı kısıtıyla zorlanır.** Mükerrer başvuru (`Application(eventId, userId)` ve
   `(eventId, studentNo)`), mükerrer yoklama (`AttendanceRecord(trainingId, userId)`), tek takım
   (`TeamMember(eventId, userId)`), tek oy (`PublicVote(eventId, userId)`), tek geçerli belge
   (`Certificate.activeKey`). Uygulama kodunda hata olsa da veritabanı ikinci kaydı reddeder.
3. **Geçmiş korunur.** Tema sürümlenir (`EventTheme.version`); hakediş ücreti onay anında kopyalanır
   (`Earning.hourlyRate`); belge metni verildiği andaki hâliyle saklanır; sonuç kesinleşince yazılır
   (`GameResult`). Yeni etkinlik eskiyi değiştiremez: kopyalama yeni satırlar üretir.
4. **Silme yerine koruma.** Başvurusu, oyunu ya da hakedişi olan kayıt `Restrict` ile silinemez; hesap silme
   kişisel alanları anonimleştirir, satırı bırakır. Saklama süresi dolan transkriptin içeriği silinir, kaydı kalır.
5. **Değişiklik geçmişi ayrı tablolarda.** `AttendanceChange`, `EarningAdjustment`, `TeamChange`,
   `DeadlineExtension`, `AuditLog`.
6. **Eş zamanlılık.** Kontenjan, takım uygulama, sürüm numarası, stok ve sonuç kesinleştirme
   `SELECT … FOR UPDATE` ile; tek kullanımlık işlemler koşullu güncellemeyle; oy ve hız sayacı
   `INSERT … ON CONFLICT` ile ([er-diyagrami.md](er-diyagrami.md) §4).

Tahtaya çizilecek en küçük ER:

```mermaid
erDiagram
  User ||--o{ EventMember : "rol"
  Event ||--o{ EventMember : ""
  Event ||--o{ Application : ""
  User ||--o{ Application : ""
  Event ||--o{ Training : ""
  Training ||--o{ AttendanceRecord : ""
  Training ||--o{ Earning : ""
  Event ||--o{ Team : ""
  Team ||--o{ TeamMember : ""
  Team ||--o| Game : ""
  Game ||--o{ GameSubmission : "sürüm"
  Game ||--o{ JuryEvaluation : ""
  Game ||--o| GameResult : ""
  Event ||--o{ Certificate : ""
```

## 3. Güvenlik — özet

| Başlık | Tek cümle | Kod |
| --- | --- | --- |
| Kimlik | bcrypt (cost 12), en az 10 karakterlik parola, başarısız girişe hız sınırı, hesap var/yok ayrımı yok | `src/lib/auth/password.ts`, `src/lib/rate-limit.ts`, `src/server/actions/auth.ts` |
| Oturum | Veritabanında, iptal edilebilir; çerez httpOnly + SameSite=Lax + (üretimde) Secure; anahtarın özeti saklanır | `src/lib/auth/session.ts` |
| Tek kullanımlık bağlantılar | Süreli, özetle saklanır, koşullu güncellemeyle bir kez tüketilir | `src/server/services/credentials.ts` |
| Yetki | Serviste; rol + etkinlik + sahiplik; yetkisize "bulunamadı" | `src/lib/auth/authz.ts`, [yetki-matrisi.md](yetki-matrisi.md) |
| SQL injection | Prisma parametreli sorgu; ham SQL yalnızca etiketli şablon | servisler |
| XSS | React kaçışı, CSP, SVG yüklemesi yok, bağlantılar `https://` | `next.config.ts` |
| CSRF | Server Action Origin denetimi, `isSameOrigin`, SameSite çerez | `src/lib/http.ts` |
| Hız sınırı | Veritabanında atomik sayaç; uç nokta ve işlem bazında | `src/lib/rate-limit.ts` |
| Dosya | İçerik imzası, boyut ve kota, rastgele ad, `public/` dışında saklama, yetki kontrollü sunum, fotoğrafta EXIF silme | `src/lib/file-rules.ts`, `src/lib/files.ts` |
| Oyun yalıtımı | `CSP: sandbox allow-scripts` — opak köken: çerez, depo, üst sayfa, dış ağ yok | `src/app/play/[token]/[...path]/route.ts` |
| Kişisel veri | Genel sorgularda açık `select`; saklama süreleri ve otomatik temizlik; hesap silme | `events.ts`, `system.ts`, `account.ts` |
| Denetim | Kritik işlemler `AuditLog`'da; yönetici ekranından aranır | `src/lib/audit.ts` |

Dürüstçe söylenecek sınırlılıklar: CSP'de `'unsafe-inline'`, yerel disk depolama, antivirüs yok, çok etkenli
doğrulama yok, e-imza yok ([tehdit-analizi.md](tehdit-analizi.md) §6).

## 4. Kritik kabul testleri

Entegrasyon testleri `tests/integration/` altında, gerçek PostgreSQL'e karşı çalışır
(`npm run test:integration`); birim testleri `tests/*.test.ts` (`npm test`). Test adlarında kabul testinin
numarası geçer; `npx vitest run --config vitest.integration.config.mts -t "02 —"` ile tek senaryo çalıştırılabilir.

| No | Beklenen davranış | Sağlayan kod | Doğrulayan test |
| --- | --- | --- | --- |
| 01 | Mükerrer başvuru engellenir | `Application` tekil anahtarları `(eventId, userId)`, `(eventId, studentNo)`; `submitApplication` — `src/server/services/applications.ts` | `flows.test.ts` › "01 — aynı kullanıcının ikinci başvurusu…", "01 — aynı öğrenci numarasıyla…" |
| 02 | Son kontenjan için iki eş zamanlı kabul kotayı aşmaz | `decide` — `selection.ts`: `Event` satırı `FOR UPDATE`, sayım kilit altında | `flows.test.ts` › "02 — son kontenjan için eş zamanlı iki kabulden yalnızca biri…" |
| 03 | Önceki ret tanınır | `previouslyRejected` — `applications.ts`; `priorityBonus` — `src/lib/scoring.ts` | `flows.test.ts` › "03 —"; `scoring.test.ts` |
| 04 | E-posta hatasında kabul kaydı korunur ve tekrar gönderilir | `enqueueEmail`, `retryFailedEmails` — `src/lib/email.ts` (e-posta transaction dışında kuyruğa yazılır) | `flows.test.ts` › "04 —"; `notify.test.ts` › "başarısız gönderim yeniden denenir" |
| 05 | Geçici kimlik bilgisi yeniden kullanılamaz | `consumeToken`, `setPasswordWithToken` — `src/server/services/credentials.ts` | `acceptance.test.ts` › "kabul testi 05" (5 test) |
| 06 | Başkasının transkriptine erişim engellenir | `privateFileFor` — `src/server/services/file-access.ts`; `GET /api/files/[id]` | `acceptance.test.ts` › "kabul testi 06" (4 test) |
| 07 | Yetkisiz etkinliğe erişim engellenir | `assertEventRole` / `hasEventRole` — `src/lib/auth/authz.ts`; `getPublicEventBySlug` (taslak) | `acceptance.test.ts` › "kabul testi 07" (6 test) |
| 08 | Süresi dolmuş QR reddedilir | `verifyQrCode` — `src/lib/training-rules.ts` (30 sn'lik HMAC penceresi); `checkInWithQr` — `training.ts` | `flows.test.ts` › "08 —"; `training-rules.test.ts` |
| 09 | Mükerrer yoklama reddedilir | `AttendanceRecord(trainingId, userId)` tekil anahtarı; `checkInWithQr` | `flows.test.ts` › "09 — …ikinci okutma (eş zamanlı dahil) reddedilir" |
| 10 | Yetersiz tasarımcıda tutarsız takım üretilmez | `generateTeams`, `checkGeneration` — `src/lib/team-rules.ts`; `previewTeams`, `applyGeneration` — `teams.ts` | `teams.test.ts` › "10 —"; `team-rules.test.ts` |
| 11 | Yarışma teması erken okunamaz | `revealedJamTheme` ve `publicEventSelect` (tema hiç seçilmez) — `events.ts` | `flows.test.ts` › "11 —" |
| 12 | Ayrılan üyenin yetkileri güncellenir | `removeParticipant` — `teams.ts`; roller her istekte okunur (`getCurrentUser`) | `teams.test.ts` › "12 —"; `jam.test.ts` › "12 —" |
| 13 | Süre sonrası teslim engellenir | `submissionBlockReason` — `src/lib/jam-rules.ts`; `submitVersion` — `jam.ts` (kilit altında denetim) | `jam.test.ts` › "13 —"; `builds.test.ts` › "13 —"; `jam-rules.test.ts` |
| 14 | Başka jürinin puanı değiştirilemez | `saveEvaluation` — `jury.ts` (kayıt `(oyun, oturumdaki kullanıcı)` ile bulunur); `JuryEvaluation(gameId, jurorId)` | `jury.test.ts` › "14 —"; aday puanlaması için `flows.test.ts` › "14 —" |
| 15 | Hatalı ağırlıklar reddedilir | `validateWeights` — `scoring.ts`; `validateCriteria` — `src/lib/jury-rules.ts` | `flows.test.ts` › "15 —"; `jury.test.ts` › "15 —"; `scoring.test.ts`, `jury-rules.test.ts` |
| 16 | Onaylı hakediş korunur | `approveDuration` — `training.ts`: ücret `Earning.hourlyRate` alanına kopyalanır | `flows.test.ts` › "16 —" |
| 17 | Süre düzeltmesi denetlenir | `adjustEarning` — `training.ts`: gerekçe zorunlu, `EarningAdjustment` + `AuditLog` | `flows.test.ts` › "17 —" |
| 18 | Başka kişinin ücreti okunamaz | `listEarnings` — `training.ts` (organizatör değilse `userId: user.id` süzgeci) | `flows.test.ts` › "18 —" |
| 19 | Zararlı / izinsiz dosya reddedilir | `validateImage`, zip planı — `src/lib/file-rules.ts`; `classifyUpload` — `src/lib/media-rules.ts`; `saveTranscript`, `extractBuild` — `src/lib/files.ts` | `builds.test.ts` › "19 —"; `media.test.ts` › "19 —"; `file-rules.test.ts`, `media-rules.test.ts` |
| 20 | Yeni görsel tema eskiyi etkilemez | `saveTheme` — `event-admin.ts` (her kayıt yeni `EventTheme` sürümü) | `flows.test.ts` › "20 —"; `event-content.test.ts` › "tema: logo, kapak ve sayfa düzeni" |
| 21 | GitHub kesintisinde sistem çalışır | `fetchGithubSummary` — `github.ts` (zaman aşımı, hata → `null`) | `acceptance.test.ts` › "kabul testi 21" (3 test) |
| 22 | İptal belge geçersizdir | `revokeCertificate`, `verifyCertificate` — `certificates.ts` | `certificates.test.ts` › "22 — iptal edilen belge geçersizdir" |
| 23 | HTML5 oyun izoledir | `src/app/play/[token]/[...path]/route.ts` (sandbox CSP); `safePlayPath` — `file-rules.ts` | `builds.test.ts` › "23 — HTML5 oyun yalıtılmış sunulur"; ayrıca gerçek tarayıcıda `demo/yalitim-denemesi.zip` ile denendi |
| 24 | Eş zamanlı oylar tutarlı kalır | `castVote` — `jury.ts` (`INSERT … ON CONFLICT`, `PublicVote(eventId, userId)`) | `jury.test.ts` › "24 —" |

Not: yerel gömülü veritabanı tek bağlantı kabul ettiğinden "eş zamanlı" testlerde istekler sıraya girer;
kilitlerin gerçek paralel bağlantıyla sınanması için testler üretim benzeri PostgreSQL'e karşı da koşulmalıdır.

## 5. Canlı kod değişikliği

### 5.1 Genel yol

1. Kural mı, yetki mi, görünüm mü? Kuralsa `src/lib/*-rules.ts`; veriye uygulanışı ya da yetkiyse
   `src/server/services/*.ts`; yalnızca görünümse `src/app/**/page.tsx` ya da `src/components/**`.
2. Değişikliği yap; mümkünse önce testi yaz.
3. Denetle: `npm run typecheck` → ilgili test dosyası
   (`npx vitest run tests/<dosya>.test.ts` ya da
   `npx vitest run --config vitest.integration.config.mts tests/integration/<dosya>.test.ts`) → tarayıcıda dene.
4. Şema değiştiyse migrasyon gerekir (§5.3).

Yerelde `npx prisma dev` kullanılıyorsa: entegrasyon testi, seed ya da migrasyon çalıştırmadan önce
`npm run dev` sürecini durdur (tek bağlantı).

### 5.2 Tipik istekler

| İstek | Nereye dokunulur |
| --- | --- |
| **"Devam eşiğinin altında kalana farklı bir uyarı metni"** | Metin: `runAbsenceWarnings` — `src/server/services/training.ts`; e-posta: `attendance_warning` şablonu — `src/lib/email-templates.ts` (panelden de değiştirilebilir). Kural: `absenceLevel` — `src/lib/training-rules.ts`; testi `tests/event-layout.test.ts` içindeki "devamsızlık uyarı düzeyi". |
| **"Geç kalma süresi / devam eşiği değişsin"** | Kod değişmez: etkinlik ayarı (`Event.lateAfterMinutes`, `attendanceThreshold`) — `/panel/etkinlikler/[id]` → Takvim & kontenjan. Yapılandırma ilkesini göstermek için iyi örnek. |
| **"Öncelik puanı 4. sınıflara da verilsin"** | Kod değişmez: `Event.priorityClassYears`. Kuralın kendisi `priorityBonus` — `src/lib/scoring.ts`. |
| **"Eşitlikte önce GNO değil sınıf baksın"** | `rank` — `src/lib/scoring.ts`; testi `tests/scoring.test.ts`. |
| **"Başvuru formuna yeni isteğe bağlı alan (ör. LinkedIn)"** | (1) `prisma/schema.prisma` → `Application` modeline sütun + migrasyon; (2) `OPTIONAL_FIELD_KEYS` ve `applicationSchema` — `src/lib/validation.ts`; (3) varsayılan alan listesi `DEFAULT_FIELDS` — `src/server/services/event-admin.ts` ve `prisma/seed.ts` (mevcut etkinlikler için `ApplicationFieldConfig` satırı eklenmeli); (4) form — `src/components/application/application-form.tsx`; (5) kayıt — `submitApplication` (`applications.ts`, isteğe bağlı alanlar `OPTIONAL_FIELD_KEYS` üzerinden döner); (6) gösterim — `/panel/basvurular/[id]`. |
| **"Rapora yeni sütun / yeni gösterge"** | Hesap: `getEventReport` — `src/server/services/reports.ts`; dışa aktarım tablosu: aynı dosyada `reportSheets`; ekran: `src/app/panel/raporlar/page.tsx`. Excel/CSV/PDF aynı tabloyu kullandığı için başka yere dokunulmaz. Testi `tests/integration/reports.test.ts`. |
| **"Bu işlemi eğitmen de yapabilsin / yalnızca organizatör yapsın"** | İlgili servis fonksiyonundaki denetim: `assertEventRole(user, eventId, ["ORGANIZER", "INSTRUCTOR"])` ya da eğitimlerde `requireManage(user, id, true)` (yalnız organizatör) ↔ `requireManage(user, id)` (atanmış eğitmen de). Menü görünürlüğü ayrıca `src/app/panel/layout.tsx`. Yetki testi ekle (ör. `acceptance.test.ts` "kabul testi 07"). |
| **"Bu forma hız sınırı ekle / sınırı değiştir"** | Action içinde `await enforceRateLimit("kova", user.id, enÇok, saniye)` — örnekler `src/server/actions/media.ts`; route handler'da `apiRateLimit`. |
| **"Yeni bir bildirim / e-posta gönder"** | `notify({ userIds, eventId, kind, title, body, href, dedupeKey })` — `src/server/services/notifications.ts`; e-posta için `src/lib/email-templates.ts` içine `def({...})` ekle ve `sendMail("anahtar", { to, eventId, vars })` çağır. |
| **"Yeni dosya türüne izin ver / yasakla"** | Oyun derlemesi: `BUILD_TYPES` — `src/lib/file-rules.ts`; görsel: `detectImageType`; medya: `src/lib/media-rules.ts`. Testleri `tests/file-rules.test.ts`, `tests/media-rules.test.ts`. |
| **"Takım dağıtım kuralı değişsin"** | `generateTeams` / `checkGeneration` — `src/lib/team-rules.ts`; testi `tests/team-rules.test.ts`. Sayılar (takım sayısı, dağılım) koddan değil etkinlik ayarından gelir. |
| **"Jüri nihai puanı ortalama yerine medyan olsun"** | `src/lib/jury-rules.ts` (nihai puan ve eşitlik kuralları); testi `tests/jury-rules.test.ts`. |
| **"Bütçeye yeni otomatik satır"** | `summarizeBudget` — `src/lib/budget-rules.ts`; girdi sorgusu `budgetInputs` — `src/server/services/budget.ts`; testi `tests/budget-rules.test.ts`. |
| **"Etkinlik sayfasına yeni bölüm"** | `LAYOUT_SECTIONS` — `src/lib/event-layout.ts`; bölümün JSX'i `sections` nesnesi — `src/app/etkinlikler/[slug]/page.tsx`. Sıra ve görünürlük panelden ayarlanır. |
| **"Şifre en az 12 karakter olsun"** | `passwordSchema` — `src/lib/validation.ts` (kayıt, sıfırlama ve değiştirme aynı şemayı kullanır). |
| **"Oturum süresi 1 gün olsun"** | `SESSION_TTL_MS` — `src/lib/auth/session.ts`. |
| **"Şu sayfayı yalnızca yönetici görsün"** | Sayfada `if (!user.isSystemAdmin) notFound()` (örnek: `src/app/panel/kullanicilar/page.tsx`) **ve** serviste `assertAdmin` (örnek: `src/server/services/system.ts`). Yalnızca sayfayı gizlemek yeterli değildir. |

### 5.3 Şema değişikliği gerekiyorsa

1. `prisma/schema.prisma` dosyasını düzenle.
2. Migrasyon SQL'ini üret ve uygula. Yerelde `npx prisma dev` ile `prisma migrate dev` çalışmadığı için
   fark SQL'i elle üretilir:

   ```powershell
   # <AD> = kısa açıklama, <ZAMAN> = YYYYAAGGSSDDSS
   mkdir prisma\migrations\<ZAMAN>_<AD>
   npx prisma migrate diff --from-url "<DATABASE_URL>" --to-schema-datamodel prisma/schema.prisma --script > prisma\migrations\<ZAMAN>_<AD>\migration.sql
   npx prisma migrate deploy
   npx prisma generate
   ```

   (Normal bir PostgreSQL'de `npx prisma migrate dev --name <AD>` aynı işi tek komutla yapar.)
3. `npm run typecheck` — şemayla uyuşmayan her kullanım derleme hatası olarak görünür.

### 5.4 Canlı hata düzeltme istenirse

1. Hatayı **yeniden üret** ve hangi katmanda olduğunu bul: sayfa (gösterim) → action (girdi) → servis
   (yetki / kural) → kural modülü (hesap).
2. Sunucu konsolunda `[action-error]` satırına bak: beklenmeyen hataların ayrıntısı oradadır (kullanıcıya
   gösterilmez).
3. Düzeltmeyi kural modülünde ya da serviste yap; hatayı yakalayan bir test ekle; ilgili test dosyasını çalıştır.
4. "Yetkisiz kullanıcı da yapabiliyor" türü hatalarda düzeltme **her zaman serviste** olmalıdır.
