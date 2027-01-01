# Yetki matrisi

Yetkilendirme **sunucuda, servis katmanında** yapılır. Arayüzde bir düğmenin gizlenmesi güvenlik önlemi
sayılmaz: her Server Action ve route handler, isteği yapan kullanıcıyı oturumdan okur ve servis fonksiyonu
yetkiyi yeniden denetler. Bu belge kimin neyi yapabildiğini ve denetimin kodda nerede olduğunu gösterir.

## 1. Model

### 1.1 Roller

| Rol | Kapsam | Nasıl kazanılır |
| --- | --- | --- |
| Ziyaretçi | Oturum yok | — |
| Başvuru sahibi | Hesabı olan kullanıcı (rolü olmasa da) | Üniversite e-postasıyla kayıt; başvuru için e-postanın doğrulanmış olması gerekir |
| Katılımcı (`PARTICIPANT`) | Etkinlik bazlı | Kabul edilen adayın katılımını onaylaması |
| Yardımcı eğitmen (`ASSISTANT_INSTRUCTOR`) | Etkinlik bazlı | Organizatör ekibe ekler |
| Eğitmen (`INSTRUCTOR`) | Etkinlik bazlı | Organizatör ekibe ekler |
| Jüri (`JURY`) | Etkinlik bazlı | Organizatör ekibe ekler |
| Organizatör (`ORGANIZER`) | Etkinlik bazlı | Etkinliği oluşturan kişi ya da başka bir organizatörün eklemesi; bir etkinliğe birden çok organizatör atanabilir |
| Sistem yöneticisi | Tüm sistem (`User.isSystemAdmin`) | Başka bir sistem yöneticisi verir |

- Roller `EventMember(eventId, userId, role)` tablosundadır. **Aynı kişi birden çok role** sahip olabilir
  (aynı etkinlikte eğitmen + jüri; bir etkinlikte organizatör, diğerinde katılımcı). Bir etkinlikteki rol
  başka etkinlikte hiçbir yetki vermez.
- Sistem yöneticisi `hasEventRole` denetimlerinden her etkinlik için geçer (organizatör işlemlerini her
  etkinlikte yapabilir). **Bilinçli istisnalar:** jüri puanı vermek gerçek `JURY` üyeliği ister
  (`isJuror` — yönetici ve organizatör puan veremez); katılımcıya özel işlemler (yoklamaya girme, soru sorma,
  yaratıcı girdi, takım alanına yazma) gerçek katılımcılık/üyelik ister.

### 1.2 Üç denetim türü

| Tür | Soru | Kod |
| --- | --- | --- |
| Rol + etkinlik | "Bu kullanıcının **bu etkinlikte** bu rolü var mı?" | `hasEventRole`, `assertEventRole`, `organizedEventIds` — `src/lib/auth/authz.ts` |
| Kaynak sahipliği | "Bu kayıt **bu kullanıcıya** mı ait?" | Sorguya gömülü süzgeç (`where: { userId: user.id }`) ya da açık karşılaştırma (`app.userId !== user.id`) |
| Kaynak ↔ etkinlik bağı | "Bu kayıt gerçekten **bu etkinliğe** mi ait?" | Kayıt her zaman `(id, eventId)` çiftiyle aranır (`updateMany({ where: { id, eventId } })`); böylece A etkinliğinin organizatörü, B etkinliğinin kaydını kendi etkinliği üzerinden değiştiremez |

Kullanıcı kimliği **hiçbir zaman istekten alınmaz**; her zaman oturumdan gelir. Örneğin jüri değerlendirmesi
`(oyun, oturumdaki kullanıcı)` ile bulunur — istekte "jüri kimliği" alanı yoktur.

### 1.3 "Yetkisize bulunamadı" ilkesi (IDOR / BOLA)

Yetkisiz kullanıcıya çoğu yerde "yetkiniz yok" yerine **"bulunamadı"** dönülür: kaydın var olup olmadığı da
sızdırılmaz ve kimlik tahmin ederek kayıt taranamaz.

| Yer | Davranış |
| --- | --- |
| Özel dosya, belge PDF'i, dışa aktarım, medya dosyası route'ları | Yetkisiz ya da oturumsuz istek → `404 Not found` |
| Panel sayfaları (`/panel/etkinlikler/[id]`, `/panel/kullanicilar`, `/panel/sistem`…) | `notFound()` |
| `teamScope` (`jam.ts`), `getTeamForViewer` (`teams.ts`) | İlgisi olmayan kişiye takım "yok" |
| `getEvaluationForm`, `saveEvaluation` (`jury.ts`) | Jüri üyesi olmayana oyunun değerlendirme formu "yok" |
| `requireViewable`, `fileForViewer` (`media.ts`) | Göremediği paylaşım ve dosyası "yok" |
| `setStudentVerified` (`event-content.ts`), sponsor/SSS/bütçe/görev kayıtları | Başka etkinliğin kaydı "bulunamadı" |
| Taslak etkinlik (`getPublicEventBySlug`) | Ziyaretçiye ve başka organizatöre görünmez |

## 2. Matris

Sütunlar: **Z** ziyaretçi · **B** başvuru sahibi (oturum açmış kullanıcı) · **K** katılımcı · **YE** yardımcı
eğitmen · **E** eğitmen · **J** jüri · **O** organizatör · **SY** sistem yöneticisi.
Hücreler: ✔ yapabilir · **kendi** yalnızca kendi kaydı · **atanmış** yalnızca atandığı eğitim · **takım**
yalnızca kendi takımı · — yapamaz. Etkinlik bazlı roller yalnızca o etkinlikte geçerlidir.

### 2.1 Hesap ve kullanıcı yönetimi

| İşlem | Z | B | K | YE | E | J | O | SY | Denetim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Kayıt, giriş, şifre sıfırlama | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `src/server/actions/auth.ts` (hız sınırlı) |
| Profil düzenleme, şifre değiştirme | — | kendi | kendi | kendi | kendi | kendi | kendi | kendi | `updateProfile` — `account.ts`; kimlik oturumdan |
| Açık oturumları görme / kapatma | — | kendi | kendi | kendi | kendi | kendi | kendi | kendi | `listSessions`, `revokeSession` — `account.ts` |
| Hesabını ve kişisel verisini silme | — | kendi | kendi¹ | kendi¹ | kendi¹ | kendi¹ | kendi¹ | —² | `deleteOwnAccount`, `deletionStatus` — `account.ts` |
| Kullanıcıları listeleme, etkinleştirme / pasifleştirme | — | — | — | — | — | — | — | ✔ | `assertAdmin` — `listUsers`, `setUserActive` |
| Yöneticilik verme / kaldırma, başkasının oturumlarını kapatma | — | — | — | — | — | — | — | ✔ | `setSystemAdmin`, `adminRevokeSessions` |
| Başkasının kişisel verisini silme | — | — | — | — | — | — | — | ✔ | `adminAnonymize` |

¹ Süren (yayındaki) bir etkinlikte görevi ya da ödenmemiş hakedişi varsa engellenir.
² Sistem yöneticisi önce yöneticiliği devretmelidir; sistemde her zaman en az bir etkin yönetici kalır.

### 2.2 Etkinlik, tema ve içerik

| İşlem | Z | B | K | YE | E | J | O | SY | Denetim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Yayındaki / arşivlenmiş etkinliği, arşivi, oyunları görme | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `events.ts` (yalnızca yayımlanabilir alanlar seçilir) |
| Taslak etkinliği ön izleme | — | — | — | — | — | — | ✔ | ✔ | `getPublicEventBySlug(slug, previewFor)` |
| Yarışma temasını açıklanmadan önce görme | — | — | — | — | — | — | ✔³ | ✔³ | `revealedJamTheme` — genel sorgular temayı hiç seçmez |
| Etkinlik oluşturma / kopyalama | — | — | — | — | — | — | ✔⁴ | ✔ | `canCreateEvents`, `createEvent` — `event-admin.ts` |
| Genel bilgi, takvim, kontenjan, başvuru alanları, kriterler | — | — | — | — | — | — | ✔ | ✔ | `assertEventRole(…, ["ORGANIZER"])` — `event-admin.ts` |
| Görsel tema, logo, kapak, sayfa düzeni | — | — | — | — | — | — | ✔ | ✔ | `saveTheme`, `activateTheme` |
| Ekip üyesi ekleme / çıkarma (rol atama) | — | — | — | — | — | — | ✔ | ✔ | `addMember`, `removeMember` |
| Sponsor ve SSS yönetimi | — | — | — | — | — | — | ✔ | ✔ | `event-content.ts` |
| Sponsorun nakdi/ayni destek tutarını görme | — | — | — | — | — | — | ✔ | ✔ | `listSponsorsAdmin`; genel sorgu tutarı seçmez |

³ Yalnızca etkinlik ayarları ve jam izleme panosunda. ⁴ En az bir etkinliğin organizatörü olan kullanıcı.

### 2.3 Başvuru, seçim ve kabul

| İşlem | Z | B | K | YE | E | J | O | SY | Denetim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Başvuru yapma / süre içinde güncelleme | — | kendi⁵ | kendi⁵ | — | — | — | — | — | `submitApplication` — `applications.ts` |
| Kendi başvurusunu ve sonucunu görme | — | kendi | kendi | — | — | — | — | — | `listMyApplications` |
| Transkript dosyasını açma | — | kendi | kendi | — | — | — | ✔ | ✔ | `privateFileFor` — `file-access.ts` (başkasınınkini açan kayda geçer) |
| Başvuru listesi, puanlama, özel not | — | — | — | — | — | — | ✔ | ✔ | `saveScores`, `addNote`, `getSelectionBoard` — `selection.ts` |
| Öğrenci durumunu doğrulanmış işaretleme | — | — | — | — | — | — | ✔ | ✔ | `setStudentVerified` — `event-content.ts` |
| Kabul / yedek / ret kararı, yedek daveti | — | — | — | — | — | — | ✔ | ✔ | `decide`, `inviteNextReserve` |
| Daveti onaylama / reddetme | — | kendi | — | — | — | — | — | — | `respondInvitation` (`app.userId !== user.id` → reddedilir) |
| Başvuruları CSV olarak indirme | — | — | — | — | — | — | ✔ | ✔ | `GET /api/export/applications` |

⁵ Doğrulanmış üniversite e-postası ve açık başvuru dönemi gerekir.

### 2.4 Eğitim, yoklama ve hakediş

| İşlem | Z | B | K | YE | E | J | O | SY | Denetim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Eğitim programını ve materyalleri görme (panel) | — | — | ✔ | atanmış | atanmış | — | ✔ | ✔ | `trainingAccess` — `training.ts` |
| Eğitim oluşturma, düzenleme, silme, eğitmen atama | — | — | — | — | — | — | ✔ | ✔ | `createTraining`, `requireManage(…, true)` |
| Materyal ekleme, soru yanıtlama | — | — | — | atanmış | atanmış | — | ✔ | ✔ | `requireManage` |
| Soru sorma, eğitimi değerlendirme | — | — | ✔ | — | — | — | — | — | `askQuestion`, `rateTraining` (katılımcı şartı) |
| Gerçekleşen süreyi bildirme | — | — | — | atanmış | atanmış | — | ✔ | ✔ | `reportDuration` |
| Süreyi onaylama (hakedişi oluşturur) | — | — | — | — | — | — | ✔ | ✔ | `approveDuration` |
| Ücret tarifesi, ödeme durumu, süre düzeltmesi | — | — | — | — | — | — | ✔ | ✔ | `saveRate`, `advanceEarning`, `adjustEarning` |
| Hakedişleri görme | — | — | — | kendi | kendi | — | ✔ | ✔ | `listEarnings` (organizatör değilse sorgu `userId: user.id` ile süzülür) |
| Manuel yoklama, QR oturumu açma | — | — | — | atanmış | atanmış | — | ✔ | ✔ | `markAttendance`, `openQr` |
| QR ile yoklamaya girme | — | — | kendi | — | — | — | — | — | `checkInWithQr` (katılımcı + geçerli kod) |
| Kendi devam durumunu görme | — | — | kendi | — | — | — | ✔ | ✔ | `attendanceSummary(eventId, user.id)` |
| Devamsızlık uyarısı gönderme | — | — | — | — | — | — | ✔ | ✔ | `sendAbsenceWarnings` |

### 2.5 Yaratıcı girdiler, takımlar ve Game Jam

| İşlem | Z | B | K | YE | E | J | O | SY | Denetim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Yaratıcı girdi gönderme / düzenleme | — | — | kendi | — | — | — | — | — | `submitCreativeInputs` — `teams.ts` |
| Girdi içeriğini görme | — | — | takım⁶ | — | — | — | —⁷ | —⁷ | `getTeamForViewer` |
| Girdi alanlarını, takım kurallarını ayarlama; takım oluşturma, taşıma, katılımcı çıkarma | — | — | — | — | — | — | ✔ | ✔ | `requireOrganizer` — `teams.ts` |
| Takım profilini görme | — | — | takım | ✔ | ✔ | — | ✔ | ✔ | `teamAccess`, `teamScope` |
| Takımın özel çalışma alanını okuma / yazma | — | — | takım | — | — | — | — | — | `postToTeam` (üye şartı) |
| Görev, devlog, depo bağlantısı | — | — | takım | okur | okur | — | okur | okur | `requireMember` — `jam.ts` |
| Destek talebi açma | — | — | takım | — | — | — | — | — | `openSupport` |
| Destek talebini yanıtlama, üstlenme | — | — | takım | ✔ | ✔ | — | ✔ | ✔ | `supportScope`, `replySupport`, `setSupportStatus` |
| Oyun kaydı, sürüm teslimi, görsel, kesin sürüm seçimi | — | — | takım⁸ | — | — | — | — | — | `saveGame`, `submitVersion`, `pinFinal` |
| Süre uzatma, kesin sürümü değiştirme, yayınlama | — | — | — | — | — | — | ✔ | ✔ | `extendDeadline`, `overrideFinal`, `setPublished` |
| Yayınlanmış oyunu görme / oynama | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `getPublishedGame`; `/play/<anahtar>/…` |
| Yayınlanmamış oyunun görselini görme | — | — | takım | ✔ | ✔ | ✔ | ✔ | ✔ | `mediaForViewer` — `jam.ts` |

⁶ Takımlar açıklandıktan sonra, yalnızca kendi takımının birleşik girdileri. ⁷ Organizatör yalnızca eksik
girdi **sayılarını** görür, içeriği görmez. ⁸ Yalnızca teslim penceresi açıkken; süre dolunca takım için kilitlenir.

### 2.6 Jüri, sonuçlar ve halk oylaması

| İşlem | Z | B | K | YE | E | J | O | SY | Denetim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Jüri kriterleri, ödül kategorileri, oylama penceresi | — | — | — | — | — | — | ✔ | ✔ | `saveJuryCriteria`, `saveAwardCategories`, `saveVoteWindow` — `jury.ts` |
| Oyun değerlendirme (puan + geri bildirim) | — | — | — | — | — | kendi⁹ | — | — | `isJuror`, `saveEvaluation` (`jurorId: user.id`) |
| Başka jürinin puanını görme / değiştirme | — | — | — | — | — | — | görür¹⁰ | görür¹⁰ | `getJuryBoard`; yazma yolu yoktur |
| Onaylı değerlendirmeyi gerekçeyle yeniden açma | — | — | — | — | — | — | ✔ | ✔ | `reopenEvaluation` |
| Sonuçları kesinleştirme / geri alma, özel ödül | — | — | — | — | — | — | ✔ | ✔ | `finalizeResults`, `unfinalizeResults`, `setSpecialAward` |
| Açıklanmış sonuçları görme | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `getPublicResults` (açıklama zamanından önce boş döner) |
| Takımın sonucu ve jüri geri bildirimi (jüri adı olmadan; sonuçlar açıklandıktan sonra) | — | — | takım | ✔ | ✔ | — | ✔ | ✔ | `getTeamResult` (`teamScope`) |
| Halk oyu kullanma | — | ✔¹¹ | ✔¹¹ | ✔¹¹ | ✔¹¹ | ✔¹¹ | ✔¹¹ | ✔¹¹ | `castVote` |

⁹ Gerçek `JURY` üyeliği gerekir; kendi takımının oyununu değerlendiremez; onaylanan değerlendirme kilitlenir.
¹⁰ Organizatör ilerlemeyi ve puanları görür ama **değiştiremez**. ¹¹ Doğrulanmış e-posta, etkinlik başına tek
oy, kendi takımına ve yayınlanmamış oyuna oy yok.

### 2.7 Duyuru, bildirim, medya

| İşlem | Z | B | K | YE | E | J | O | SY | Denetim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Duyuru yazma, planlama, silme; hatırlatma ayarları | — | — | — | — | — | — | ✔ | ✔ | `saveAnnouncement`, `saveReminderSettings` |
| Duyuru okuma | herkese açık olanlar | hedef kitleyse | hedef kitleyse | hedef kitleyse | hedef kitleyse | hedef kitleyse | ✔ | ✔ | `listForViewer`, `publicAnnouncements` |
| Kendi bildirimlerini görme / okundu işaretleme | — | kendi | kendi | kendi | kendi | kendi | kendi | kendi | `notifications.ts` (`userId: user.id`) |
| E-posta şablonu (etkinliğe özel) ve gönderim durumu | — | — | — | — | — | — | ✔ | ✔ | `assertScope` — `mailer.ts` |
| Genel ve hesap e-posta şablonları | — | — | — | — | — | — | — | ✔ | `assertScope` (kapsam `global`) |
| Fotoğraf / video paylaşma, beğenme, yorumlama | — | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `canPost`, `requireVerified` — `media.ts` |
| Herkese açık paylaşımı görme | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `visibleWhere` |
| Etkinliğe özel paylaşımı ve dosyasını görme | — | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `fileForViewer` (her istekte yeniden denetlenir) |
| Kendi paylaşımını / yorumunu düzenleme, silme | — | — | kendi | kendi | kendi | kendi | ✔ | ✔ | `canDeletePost`, `canDeleteComment` |
| Uygunsuz içerik bildirme | — | — | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `reportContent` |
| Moderasyon kuyruğu, gizleme / geri açma, albümler | — | — | — | — | — | — | ✔ | ✔ | `moderationQueue`, `resolveReports`, `saveAlbum` |

### 2.8 Belge, bütçe, rapor, sistem

| İşlem | Z | B | K | YE | E | J | O | SY | Denetim |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Belge doğrulama (numara / QR) | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | `verifyCertificate` (numara taramasına karşı sınırlı) |
| Kendi belgelerini görme, PDF indirme | — | kendi | kendi | kendi | kendi | kendi | ✔ | ✔ | `listMyCertificates`, `certificatePdf` |
| Belge şablonu, verme, iptal | — | — | — | — | — | — | ✔ | ✔ | `certificates.ts` |
| Bütçe, kalemler, envanter, tahsis, ikram, organizatör görevleri | — | — | — | — | — | — | ✔ | ✔ | `assertEventRole` — `budget.ts` |
| Raporlar ve dışa aktarım (CSV / Excel / PDF) | — | — | — | — | — | — | ✔ | ✔ | `getEventReport`, `GET /api/export/report` |
| Yıllar arası karşılaştırma | — | — | — | — | — | — | kendi etkinlikleri | tümü | `getYearComparison` |
| Fakülte / bölüm ekleme | — | — | — | — | — | — | ✔ | ✔ | `addFaculty`, `addDepartment` — `system.ts` |
| Fakülte / bölüm yeniden adlandırma, pasifleştirme, silme | — | — | — | — | — | — | — | ✔ | `assertAdmin` — `system.ts` |
| Veri saklama süreleri, temizliği elle çalıştırma | — | — | — | — | — | — | — | ✔ | `saveRetention`, `runRetentionNow` |
| Denetim kayıtlarını okuma | — | — | — | — | — | — | — | ✔ | `listAudit` |

## 3. Yetki değişikliklerinin etkisi

- Roller her istekte veritabanından okunur (`getCurrentUser` üyelikleri oturumla birlikte getirir). Bir rol
  kaldırıldığında ya da katılımcı etkinlikten çıkarıldığında yetki **bir sonraki istekte** düşer (kabul testi 12).
- Hesap pasifleştirildiğinde, şifre sıfırlandığında ya da yöneticilik kaldırıldığında kullanıcının açık
  oturumları iptal edilir.
- Geçici şifreyle açılmış hesap (`mustChangePassword`) şifresini değiştirmeden hiçbir işlem yapamaz.

## 4. Doğrulayan testler

| Konu | Test |
| --- | --- |
| Başka etkinliğin organizatörü, eğitmen, jüri, katılımcı organizatör işlemlerini yapamaz (kabul testi 07) | `tests/integration/acceptance.test.ts` |
| Başkasının transkripti (kabul testi 06) | `tests/integration/acceptance.test.ts` |
| Başka jürinin puanı (14), başkasının ücreti (18) | `tests/integration/jury.test.ts`, `tests/integration/flows.test.ts` |
| Takım gizliliği, ayrılan üye (12) | `tests/integration/teams.test.ts`, `tests/integration/jam.test.ts` |
| Bildirim, duyuru, şablon kapsamı | `tests/integration/notify.test.ts` |
| Medya görünürlüğü ve moderasyon | `tests/integration/media.test.ts` |
| Belge PDF'i ve yönetimi | `tests/integration/certificates.test.ts` |
| Hesap, kullanıcı yönetimi, listeler, veri saklama | `tests/integration/account.test.ts` |
| Sponsor, SSS, tema, öğrenci doğrulama | `tests/integration/event-content.test.ts` |
| Bütçe, envanter, görevler; raporlar | `tests/integration/budget.test.ts`, `tests/integration/reports.test.ts` |
