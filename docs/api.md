# API

Uygulamanın iki tür sunucu uç noktası vardır:

1. **Route handler'lar** (`src/app/api/**/route.ts`, `src/app/play/**/route.ts`) — ikili yanıt (PDF, CSV,
   XLSX, görsel, video), büyük dosya yükleme, zamanlayıcı ve yalıtılmış oyun dosyaları.
2. **Server Action'lar** (`src/server/actions/*.ts`) — bütün form işlemleri. Ayrı bir REST adresi yoktur;
   Next.js her action için dahili bir POST ucu üretir ve yalnızca sitenin kendi sayfalarından çağrılabilir.

Yetki kuralları için [yetki-matrisi.md](yetki-matrisi.md) dosyasına bakın; burada her uç noktanın **şartı**
özetlenir.

## 1. Ortak kurallar

| Konu | Kural |
| --- | --- |
| Kimlik | `gj_session` çerezi (httpOnly, SameSite=Lax, üretimde Secure). Çerezdeki rastgele anahtarın SHA-256 özeti `Session` tablosunda aranır; iptal edilmiş, süresi dolmuş ya da pasif hesaba ait oturum geçersizdir (`src/lib/auth/session.ts`). |
| Yetkisiz istek | Dosya, belge ve dışa aktarım uçları `404 Not found` döner (kaydın varlığı sızmaz). Yükleme uçları `401` döner. |
| Hız sınırı | `apiRateLimit(kova, anahtar, en çok, saniye)` — sabit pencere, veritabanında atomik sayaç (`src/lib/rate-limit.ts`). Aşımda `429`, `Retry-After` başlığı ve `{ "error": "…" }` gövdesi. |
| Hata gövdesi | Beklenen hata: kısa Türkçe mesaj. Beklenmeyen hata: genel mesaj; ayrıntı yalnızca sunucu günlüğünde. |
| Önbellek | Kişisel ya da yetkiye bağlı her yanıt `Cache-Control: private, no-store`. |
| Güvenlik başlıkları | `/play/` dışındaki tüm yanıtlara `next.config.ts` içinden CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy` ve (üretimde) HSTS eklenir. Dosya yanıtları ayrıca kendi `Content-Security-Policy: sandbox` başlığını taşır. |

### CSRF yaklaşımı

- **Server Action'lar:** Next.js yalnızca POST kabul eder ve isteğin `Origin` başlığını `Host` ile
  karşılaştırır; başka siteden gelen istek reddedilir.
- **Elle yazılan POST route'ları** (`/api/media-posts`, `/api/teams/[id]/build`): `isSameOrigin(req)`
  (`src/lib/http.ts`) `Origin` başlığının sitenin kendi adresi olmasını şart koşar; değilse `403`.
- **İkinci savunma hattı:** oturum çerezi `SameSite=Lax` olduğundan başka sitelerden gelen POST isteklerinde
  tarayıcı çerezi hiç göndermez.
- **GET uçları durum değiştirmez** (yalnızca okur); tek yan etkileri denetim kaydıdır.
- E-posta doğrulama gibi bağlantıyla gelen işlemler sayfa açılışında (GET) değil, sayfadaki düğmeyle (POST)
  tamamlanır; e-posta tarayıcılarının bağlantıyı önceden açması tek kullanımlık anahtarı tüketmez.

## 2. Route handler'lar

### 2.1 Dosyalar

| Yöntem ve yol | Parametre | Şart | Hız sınırı | Başarılı yanıt | Hata |
| --- | --- | --- | --- | --- | --- |
| `GET /api/files/[id]` | `id`: dosya kimliği | Oturum; dosyanın sahibi, başvurunun etkinliğinin organizatörü ya da sistem yöneticisi (`privateFileFor`). Yalnızca transkript dosyaları sunulur. | 60 / dk / kullanıcı | `200` `application/pdf`, `inline`; `private, no-store`; `CSP: sandbox`. Başkasının dosyası açılırsa `file.read` denetim kaydı. | `404` (oturum yok, yetki yok, dosya yok ya da içeriği saklama süresi dolduğu için silinmiş), `429` |
| `GET /api/media/[id]` | `id`: dosya kimliği; `?k=1` küçük görsel; `Range` başlığı (video) | Oyun görseli: oyun yayınlanmışsa herkes; değilse takım, görevliler ve jüri (`mediaForViewer`). Paylaşılan medya: herkese açıksa herkes; etkinliğe özelse etkinlik üyeleri; gizlenmişse sahibi ve organizatör (`fileForViewer`). | — | `200` görsel; video için `206` + `Content-Range` (tek yanıtta en çok 4 MB). Herkese açık içerik kısa süre önbelleklenir, diğerleri `private, no-store`. `CSP: default-src 'none'; sandbox`. | `404`, `416` (geçersiz aralık) |
| `GET /api/brand/[id]` | `id`: dosya kimliği | Yok (herkese açık). Yalnızca türü `brand` ve görünürlüğü `PUBLIC` olan kayıtlar: etkinlik logosu, kapak, sponsor logosu. | — | `200` `image/webp`; `public, max-age=31536000, immutable` | `404` |
| `GET /play/[token]/[...path]` | `token`: sürümün tahmin edilemez oynatma anahtarı; `path`: derleme içindeki dosya | Anahtarı bilmek. Çerez gerekmez ve kullanılmaz. | — | `200`, uzantıya göre içerik türü; `CSP: sandbox allow-scripts allow-pointer-lock; connect-src 'self' …`; `Referrer-Policy: no-referrer` | `404` (geçersiz anahtar, dizin dışına çıkan ya da izinsiz uzantılı yol, olmayan dosya) |

### 2.2 Yükleme

| Yöntem ve yol | Gövde (multipart) | Şart | Hız sınırı | Başarılı yanıt | Hata |
| --- | --- | --- | --- | --- | --- |
| `POST /api/media-posts` | `file`, `eventId`, `caption`, `visibility` (`PUBLIC` / varsayılan `EVENT`), `albumId`, `tagUser[]`, `tagTeam[]` | Aynı köken; oturum; etkinlikte rol; doğrulanmış e-posta; yayında/arşivde etkinlik (`createPost`) | 30 / 10 dk / kullanıcı | `200` `{ ok: true, message, id }` | `403` (köken), `401`, `413` (fotoğraf 10 MB, video 40 MB), `400` (tür/içerik geçersiz), `404`, `429`, `500` |
| `POST /api/teams/[id]/build` | `build` (zip, en çok 50 MB) ve/veya `downloadUrl` (https), `notes` | Aynı köken; oturum; takım üyesi; teslim penceresi açık (`submitVersion`) | 10 / 10 dk / kullanıcı | `200` `{ ok: true, message }` — yeni sürüm kesin sürüm olarak işaretlenir | `403`, `401`, `413`, `400` (zip kuralları, bağlantı), `404`, `429`, `500` |

Yüklenen zip sunucuda doğrulanır: gerçek zip imzası, dosya sayısı / tek dosya / açılmış toplam boyut sınırı,
dizin dışına çıkan ve gizli yollar, izinli uzantılar, kökte `index.html`, takım kotası (`src/lib/file-rules.ts`,
`extractBuild` — `src/lib/files.ts`).

### 2.3 Dışa aktarım

| Yöntem ve yol | Parametre | Şart | Hız sınırı | Başarılı yanıt | Hata |
| --- | --- | --- | --- | --- | --- |
| `GET /api/export/applications` | `etkinlik` | Etkinliğin organizatörü | 20 / 5 dk / kullanıcı | `200` `text/csv` (BOM, `;` ayırıcı, formül kaçışı); `application.export` denetim kaydı | `404`, `429` |
| `GET /api/export/earnings` | `etkinlik` | Etkinliğin organizatörü | aynı kova | `200` `text/csv`; `earning.export` denetim kaydı | `404`, `429` |
| `GET /api/export/report` | `etkinlik`; `rapor` = `basvuru` \| `devam` \| `egitim` \| `hakedis` \| `teslim` \| `juri` \| `sonuc` \| `maliyet` \| `tam` \| `karsilastirma`; `bicim` = `csv` \| `xlsx` \| `pdf` | Etkinliğin organizatörü; `karsilastirma` için en az bir etkinliğin organizatörü (etkinlik parametresi gerekmez) | aynı kova | `200` CSV / XLSX / PDF, `attachment`; `report.export` denetim kaydı | `404` (yetki, bilinmeyen rapor ya da biçim), `429` |

### 2.4 Belgeler

| Yöntem ve yol | Parametre | Şart | Hız sınırı | Başarılı yanıt | Hata |
| --- | --- | --- | --- | --- | --- |
| `GET /api/certificates/[id]` | `id`; `?indir` dosya olarak indirir | Belgenin sahibi ya da etkinliğin organizatörü (`certificatePdf`) | 40 / dk / kullanıcı | `200` `application/pdf` | `404` (yetkisiz ya da yok), `410` (iptal edilmiş belge — sahibi için), `429`, `500` |
| `GET /api/certificates/preview` | `etkinlik`, `tur` (belge türü) | Etkinliğin organizatörü | aynı kova | `200` örnek verili PDF ("ÖRNEKTİR" damgalı) | `404`, `429` |

### 2.5 Bildirim, canlı duvar, zamanlayıcı

| Yöntem ve yol | Şart | Hız sınırı | Başarılı yanıt | Hata |
| --- | --- | --- | --- | --- |
| `GET /api/notifications` | Oturum | 120 / dk / kullanıcı | `200` `{ unread, items }` — yalnızca oturumdaki kullanıcının bildirimleri | `401` (boş özetle), `429` |
| `GET /api/events/[slug]/wall` | Yok (herkese açık); yayında ya da arşivde etkinlik | 60 / dk / IP | `200` `{ items }` — herkese açık, görünür son paylaşımlar | `404`, `429` |
| `GET` / `POST /api/cron/tick` | `Authorization: Bearer <CRON_SECRET>` (sabit zamanlı karşılaştırma) | — | `200` her adımın sonucu (JSON) | `404` (`CRON_SECRET` tanımlı değilse uç yokmuş gibi davranır), `401` |

## 3. Server Action'lar

Tümü `"use server"` dosyalarındadır; imzaları `(…bağlı argümanlar, prevState, formData) => Promise<ActionState>`
biçimindedir ve sonuç `{ ok, message?, fieldErrors? }` olarak döner. "Oturum" şartı, geçici şifresini
değiştirmemiş hesabı da dışarıda bırakır. Parantez içindeki sayı hız sınırıdır (istek / pencere).

### 3.1 Kimlik — `src/server/actions/auth.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `loginAction` | Herkes | Giriş. E-posta başına 5, IP başına 20 başarısız deneme / 15 dk sonrası engellenir. Hesap var/yok ayrımı yapılmaz; açık yönlendirmeye karşı `next` yalnızca site içi yol olabilir. |
| `registerAction` | Herkes | Yalnızca izinli üniversite alan adlarıyla kayıt; doğrulama bağlantısı gönderir (IP başına 5 / saat). Var olan e-posta için de aynı mesajı gösterir. |
| `verifyEmailAction` | Bağlantı sahibi | Tek kullanımlık doğrulama bağlantısını tüketir. |
| `resendVerificationAction` | Oturum | Yeni doğrulama bağlantısı (IP başına 3 / 15 dk). |
| `requestResetAction` | Herkes | Sıfırlama bağlantısı (30 dk geçerli); hesap olmasa da aynı yanıt (IP başına 5 / 15 dk). |
| `resetPasswordAction` | Bağlantı sahibi | Sıfırlama ya da aktivasyon bağlantısıyla şifre belirler; tüm oturumları kapatır (IP başına 10 / 15 dk). |
| `changePasswordAction` | Oturum | Mevcut şifreyi doğrular, yenisini yazar, diğer cihazlardaki oturumları kapatır. |
| `logoutAction` | Oturum | Oturumu iptal eder. |

### 3.2 Hesap ve sistem — `src/server/actions/account.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `updateProfileAction` | Oturum (kendi) | Ad, telefon, tanıtım, GitHub, portfolyo (20 / 10 dk). |
| `revokeSessionAction`, `revokeOtherSessionsAction` | Oturum (kendi) | Seçilen ya da diğer tüm oturumları kapatır. |
| `deleteAccountAction` | Oturum (kendi) | Şifre + "SİL" onayıyla kişisel veriyi siler (5 / 15 dk). |
| `setUserActiveAction`, `setSystemAdminAction`, `adminRevokeSessionsAction`, `adminAnonymizeAction` | Sistem yöneticisi | Hesap etkinleştirme / pasifleştirme (gerekçeli), yöneticilik, oturum kapatma, kişisel veriyi silme. |
| `addFacultyAction`, `addDepartmentAction` | Herhangi bir etkinliğin organizatörü | Fakülte / bölüm ekler. |
| `updateFacultyAction`, `updateDepartmentAction`, `deleteFacultyAction`, `deleteDepartmentAction` | Sistem yöneticisi | Yeniden adlandırma, pasifleştirme, (kullanılmamışsa) silme. |
| `saveRetentionAction`, `runRetentionAction` | Sistem yöneticisi | Veri saklama süreleri; temizliği elle çalıştırma. |

### 3.3 Başvuru ve seçim — `application.ts`, `selection.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `submitApplicationAction` | Oturum, doğrulanmış üniversite e-postası | Başvuru oluşturur / süre içinde günceller; transkript PDF (≤ 10 MB) (10 / saat). |
| `saveScoresAction` | Organizatör | Kendi puanlarını ve özel notunu kaydeder. |
| `decideAction` | Organizatör | Kabul / yedek / ret (ret gerekçe ister); kontenjan kilit altında sayılır. |
| `applySuggestionsAction` | Organizatör | Sıralama önerisini toplu uygular. |
| `inviteReserveAction` | Organizatör | Boşalan yer için sıradaki yedeği davet eder. |
| `respondInvitationAction` | Davet edilen aday (kendi) | Katılımı onaylar ya da reddeder (yalnızca bir kez). |

### 3.4 Etkinlik yönetimi — `event-admin.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `createEventAction` | Organizatör (herhangi bir etkinlikte) / yönetici | Taslak etkinlik; isteğe bağlı kopyalama. |
| `updateGeneralAction`, `updateScheduleAction` | Organizatör | Genel bilgiler, durum, tarihler, kontenjan, öncelik ve takım/yoklama kuralları. |
| `saveThemeAction`, `activateThemeAction` | Organizatör | Yeni tema sürümü (renk, yazı tipi, arka plan, logo, kapak, sayfa düzeni); eski sürümü etkinleştirme. |
| `saveFieldsAction`, `saveCriteriaAction` | Organizatör | Başvuru formu alanları; değerlendirme kriterleri (ağırlık toplamı 100). |
| `addMemberAction`, `removeMemberAction` | Organizatör | Ekip üyesi ve rol; hesabı olmayana aktivasyon bağlantısı. |
| `saveSponsorAction`, `deleteSponsorAction`, `saveFaqAction`, `deleteFaqAction` | Organizatör | Sponsor (logo, kategori, nakdi/ayni destek) ve SSS. |
| `setStudentVerifiedAction` | Organizatör | Öğrenci durumunu doğrulanmış işaretler / kaldırır. |
| `sendAbsenceWarningsAction` | Organizatör | Devamsızlık uyarılarını elle tetikler. |

### 3.5 Eğitim, yoklama, hakediş — `training.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `createTrainingAction`, `updateTrainingAction`, `deleteTrainingAction` | Organizatör | Eğitim planlama; zaman/konum değişince bildirim. |
| `assignInstructorAction`, `unassignInstructorAction` | Organizatör | Eğitmen / yardımcı eğitmen atama, eğitime özel ücret. |
| `addMaterialAction`, `removeMaterialAction`, `answerQuestionAction` | Organizatör, atanmış eğitmen | Materyal; soru yanıtlama. |
| `askQuestionAction`, `rateTrainingAction` | Katılımcı | Soru (10 / 10 dk); 1–5 değerlendirme. |
| `reportDurationAction` | Organizatör, atanmış eğitmen | Gerçekleşen süreyi bildirir. |
| `approveDurationAction` | Organizatör | Süreyi onaylar; hakedişler o anki ücretle oluşur. |
| `saveRateAction`, `advanceEarningAction`, `adjustEarningAction` | Organizatör | Ücret tarifesi; ödeme durumu; gerekçeli süre düzeltmesi. |
| `markAttendanceAction`, `openQrAction`, `currentQrAction` | Organizatör, atanmış eğitmen | Manuel yoklama; süreli QR oturumu; güncel QR kodu. |
| `checkInAction` | Katılımcı | QR koduyla yoklamaya girer (12 / dk). |

### 3.6 Takımlar ve Game Jam — `teams.ts`, `jam.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `submitCreativeAction` | Katılımcı (kendi) | Yaratıcı girdiler. |
| `saveCreativeFieldsAction`, `saveTeamConfigAction`, `previewTeamsAction`, `applyGenerationAction`, `moveMemberAction`, `removeParticipantAction` | Organizatör | Girdi alanları, takım kuralları, ön izleme, uygulama, gerekçeli taşıma, katılımcı çıkarma. |
| `updateTeamProfileAction`, `postToTeamAction` | Takım üyesi | Takım adı/tanıtım/logo; özel çalışma alanına yazı (40 / 10 dk). |
| `createTaskAction`, `moveTaskAction`, `assignTaskAction`, `deleteTaskAction`, `addDevlogAction`, `setRepoAction` | Takım üyesi | Görev panosu, devlog (20 / 10 dk), depo bağlantısı. |
| `openSupportAction` | Takım üyesi | Destek talebi (10 / 10 dk). |
| `replySupportAction`, `setSupportStatusAction` | Takım üyesi, eğitmen, yardımcı eğitmen, organizatör | Yanıt (30 / 10 dk); durum. |
| `saveGameAction`, `pinFinalAction`, `addGameImageAction`, `removeGameImageAction` | Takım üyesi (teslim penceresinde) | Oyun kaydı, kesin sürüm, kapak ve ekran görüntüleri. |
| `extendDeadlineAction`, `overrideFinalAction`, `setPublishedAction` | Organizatör | Gerekçeli süre uzatma; kesin sürümü değiştirme; yayın onayı. |

### 3.7 Jüri ve oylama — `jury.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `saveJuryCriteriaAction`, `saveAwardCategoriesAction`, `saveVoteWindowAction` | Organizatör | Kriterler (ağırlık 100), ödül kategorileri, oylama penceresi. |
| `saveEvaluationAction` | Jüri (kendi değerlendirmesi) | Taslak ya da onay; onaylanan kilitlenir. |
| `reopenEvaluationAction`, `reopenSelectedEvaluationAction`, `remindJurorsAction` | Organizatör | Gerekçeyle yeniden açma; eksiklere hatırlatma. |
| `finalizeResultsAction`, `unfinalizeResultsAction`, `setSpecialAwardAction` | Organizatör | Sonuçları kesinleştirme / açıklanmadan önce geri alma; özel ödül. |
| `castVoteAction`, `retractVoteAction` | Doğrulanmış her hesap | Halk oyu (20 / 5 dk; ayrıca oy değiştirme sınırı). |

### 3.8 Duyuru, bildirim, şablon — `notify.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `saveAnnouncementAction`, `deleteAnnouncementAction` | Organizatör | Taslak / hemen / planlı duyuru; hedef roller; e-posta. |
| `openNotificationAction`, `markReadAction`, `markAllReadAction` | Oturum (kendi) | Bildirimi açar / okundu işaretler. |
| `saveReminderSettingsAction`, `runEventJobsAction` | Organizatör | Hatırlatma kuralları; etkinliğin zamanlanmış işlerini elle çalıştırma. |
| `saveTemplateAction`, `resetTemplateAction`, `retryOutboxAction` | Organizatör (etkinlik kapsamı), sistem yöneticisi (genel) | E-posta şablonu; başarısız gönderimleri yeniden deneme. |

### 3.9 Medya — `media.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `toggleLikeAction`, `addCommentAction` | Paylaşımı görebilen, doğrulanmış kullanıcı | Beğeni (60 / dk); yorum (15 / 5 dk). |
| `deleteCommentAction`, `updatePostAction`, `deletePostAction`, `removeOwnTagAction` | Sahibi (silmede ayrıca organizatör) | Yorum / paylaşım düzenleme, silme; kendi etiketini kaldırma. |
| `reportAction` | Paylaşımı görebilen kullanıcı | Uygunsuz içerik bildirimi (10 / 10 dk). |
| `resolveReportsAction`, `saveAlbumAction`, `deleteAlbumAction` | Organizatör | Moderasyon kararı; albümler. |

### 3.10 Belgeler — `certificates.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `saveCertificateTemplateAction` | Organizatör | Tür bazında şablon ve koşullar. |
| `issueEligibleAction`, `issueOneAction` | Organizatör | Koşulu sağlayanlara toplu verme; gerekçeli tek belge. |
| `revokeCertificateAction` | Organizatör | Gerekçeli iptal. |

### 3.11 Bütçe ve kaynaklar — `budget.ts`

| Action | Kim | Ne yapar |
| --- | --- | --- |
| `saveCategoryAction`, `deleteCategoryAction`, `addDefaultCategoriesAction` | Organizatör | Gelir / gider kategorileri ve planlanan tutarlar. |
| `addEntryAction`, `deleteEntryAction` | Organizatör | Gerçekleşen gelir / gider kalemi (silme denetim kaydına tutarıyla yazılır). |
| `saveItemAction`, `deleteItemAction`, `allocateAction`, `removeAllocationAction` | Organizatör | Envanter ve takıma tahsis (stok aşılamaz). |
| `saveCateringAction`, `setCateringStatusAction`, `deleteCateringAction` | Organizatör | Yemek / ikram planı. |
| `saveTaskAction`, `setTaskStatusAction`, `deleteTaskAction` | Organizatör | Organizatörler arası görevler. |

## 4. Sayfa adresleri (özet)

| Alan | Adresler |
| --- | --- |
| Genel | `/`, `/etkinlikler`, `/etkinlikler/[slug]` (`/basvuru`, `/sonuclar`, `/duvar`), `/oyunlar`, `/oyunlar/[slug]`, `/medya`, `/medya/[id]`, `/arsiv`, `/belge`, `/belge/[no]`, `/kvkk` |
| Kimlik | `/giris`, `/kayit`, `/dogrula`, `/sifremi-unuttum`, `/sifre-sifirla` |
| Yoklama | `/yoklama/[id]?k=<kod>` (QR kodun götürdüğü sayfa) |
| Panel | `/panel` ve altında `bildirimler`, `duyurular`, `belgeler`, `medya`, `egitimler`, `yaratici-girdiler`, `takimlar`, `juri`, `destek`, `hakedis`, `basvurular`, `secim`, `jam`, `sonuclar`, `butce`, `raporlar`, `etkinlikler`, `sablonlar`, `sistem`, `kullanicilar`, `hesap` |
