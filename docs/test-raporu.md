# Test ve güvenlik raporu

Son çalıştırma: 30 Aralık 2026 (yerel) ve 1 Ocak 2027 (canlı ortam) · Windows 11, Node.js 22, PostgreSQL (yerel gömülü sunucu, tek bağlantı), Microsoft Edge (başsız).
Tüm komutlar depodan tekrar çalıştırılabilir; testler kendi sentetik verisini üretir ve siler. Gerçek kişi verisi kullanılmaz.

## 1. Özet

| Tür | Komut | Sonuç |
| --- | --- | --- |
| Birim testleri (17 dosya) | `npm test` | **271 / 271 geçti** |
| Entegrasyon testleri (14 dosya, gerçek veritabanı) | `npm run test:integration` | **294 / 294** (tam koşu, 174 sn) |
| Uçtan uca testler (gerçek tarayıcı, üretim derlemesi) | `npm run test:e2e` | **20 / 20 geçti** (51 sn) |
| Uçtan uca testler, **canlı siteye** karşı (HTTPS) | `E2E_BASE_URL=https://gamejam.91-151-88-116.sslip.io npm run test:e2e` | **20 / 20 geçti** (55 sn) |
| Tip denetimi | `npm run typecheck` | Hatasız |
| Kod denetimi | `npx eslint src tests scripts prisma` | Hatasız |
| Üretim derlemesi | `npm run build` | Başarılı |
| Yedekleme ve geri yükleme | `npm run db:backup`, `npm run db:restore` | 72 tablo, 2029 satır; prova ve boş veritabanına gerçek geri yükleme eksiksiz |
| Performans ölçümü | `npm run perf` | En yüksek p95: 908 ms (10 eş zamanlı istek) |
| Bağımlılık denetimi | `npm run audit:deps` | 7 uyarı; etkilenen kod yolu kullanılmıyor (§6) |

## 2. Test katmanları

**Birim testleri** saf kural modüllerini (`src/lib/*-rules.ts` ve yardımcılar) veritabanı olmadan sınar: aday puanlama ve
öncelik, ağırlık doğrulama, takım oluşturma algoritması, devam oranı ve devamsızlık düzeyi, süreli QR kodu, teslim penceresi,
dosya imzası ve zip içeriği, jüri puanı ve eşitlik kuralları, bildirim ve şablon kuralları, medya kuralları, belge numarası,
hesap ve veri saklama kuralları, bütçe özeti ve stok denetimi, sayfa düzeni, CSV/Excel üretimi ve formül enjeksiyonu engeli,
görev günlüğü, istemci IP çözümlemesi, önbellek kodlaması.

**Entegrasyon testleri** servis katmanını gerçek PostgreSQL üzerinde çalıştırır: yetki (her modülde başka etkinliğin
organizatörü, rolü olmayan kullanıcı ve yanlış rol denenir), iş kuralları, veritabanı kısıtları, eş zamanlılık
(aynı anda gönderilen istekler), dosya güvenliği ve hata senaryoları.

| Dosya | Test | Kapsam |
| --- | ---: | --- |
| `flows.test.ts` | 23 | Başvuru, seçim ve kabul, eğitim, hakediş, yoklama, tema sürümleme |
| `teams.test.ts` | 20 | Yaratıcı girdiler, takım oluşturma, üye ayrılması |
| `jam.test.ts`, `builds.test.ts` | 36 | Jam süreci, sürümlü teslim, HTML5 derleme yükleme ve yalıtım, zararlı dosya |
| `jury.test.ts` | 34 | Jüri kriterleri, bağımsız değerlendirme, kesinleştirme, halk oylaması |
| `notify.test.ts` | 37 | Duyuru, bildirim, e-posta şablonları, hatırlatmalar, yeniden gönderim |
| `media.test.ts` | 27 | Yükleme, görünürlük, beğeni ve yorum, şikâyet ve moderasyon |
| `certificates.test.ts` | 18 | Belge koşulları, verme, iptal, doğrulama |
| `account.test.ts` | 25 | Profil, oturum iptali, hesap pasifleştirme, kişisel verinin silinmesi, ortak listeler, veri saklama, hız sınırı |
| `event-content.test.ts` | 14 | Sponsor, SSS, logo/kapak/düzen, öğrenci doğrulama, devamsızlık uyarıları |
| `budget.test.ts` | 19 | Bütçe özeti, envanter tahsisi (eş zamanlı), ikram, organizatör görevleri, etkinlik kopyalama |
| `reports.test.ts` | 10 | Rapor sayıları, süzgeç, tekrar başvuru, karşılaştırma, CSV/Excel/PDF |
| `acceptance.test.ts` | 18 | Kabul testleri 05, 06, 07 ve 21 |
| `email-demo.test.ts` | 6 | SMTP açıkken sentetik demo hesaplara gönderim yapılmaması (sahte SMTP taşıyıcısıyla), gerçek adreslere gönderim, yeniden deneme |

(Bazı testler birden çok alt durum çalıştırdığı için toplam 294'tür.)

**Uçtan uca testler** (`tests/e2e/site.e2e.ts`) üretim derlemesini gerçek tarayıcıda kullanıcı gibi gezer:

- **Ziyaretçi:** güvenlik başlıkları; başvuruya giderken girişe yönlendirme ve dönüş adresinin korunması; arşiv araması;
  arşiv kaydında kişisel veri bulunmaması; açıklanmamış temanın önbellekli sayfada da görünmemesi; 404 ekranı ve durum
  kodu; oturumsuz panel isteğine gerçek 307; özel dosya ve rapor uçlarına 404; HTML5 oyunun yalıtılmış çerçevede sunulması.
- **Öğrenci:** genel hata mesajıyla başarısız giriş; giriş ve çerez özellikleri (HttpOnly, SameSite); profil güncelleme ve
  kalıcılık; geçersiz girdide alan bazında hata; yönetim sayfalarına 404; çıkıştan sonra eski çerezin sunucuda geçersiz olması.
- **Mobil (375 px):** başvuru formu, panel ve ana sayfada yatay taşma olmaması.
- **Organizatör:** rapor süzgeci; CSV, Excel ve PDF indirme; bütçe panosu; yıllar arası karşılaştırma; yönetici sayfasına ve
  olmayan etkinliğin ayarlarına 404; ayar kaydının tamamlanıp mesaj göstermesi ve herkese açık sayfaya hemen yansıması.

## 3. Kritik kabul testleri (24 / 24 otomatik doğrulanıyor)

| No | Beklenen davranış | Doğrulayan test |
| --- | --- | --- |
| 01 | Mükerrer başvuru engellenir | `flows.test.ts` › "01 —" (hesap ve öğrenci numarası) |
| 02 | Son kontenjan için iki eş zamanlı kabul kotayı aşmaz | `flows.test.ts` › "02 —" |
| 03 | Önceki ret tanınır | `flows.test.ts` › "03 —", `scoring.test.ts`, `reports.test.ts` |
| 04 | E-posta hatasında kabul kaydı korunur ve tekrar gönderilir | `flows.test.ts` › "04 —", `notify.test.ts` |
| 05 | Geçici kimlik bilgisi yeniden kullanılamaz | `acceptance.test.ts` › "kabul testi 05" (tek kullanım, eş zamanlı kullanım, süre, tür, pasif hesap) |
| 06 | Başkasının transkriptine erişim engellenir | `acceptance.test.ts` › "kabul testi 06"; E2E: uç 404 döner |
| 07 | Yetkisiz etkinliğe erişim engellenir | `acceptance.test.ts` › "kabul testi 07"; E2E: yönetim sayfaları 404 |
| 08 | Süresi dolmuş QR reddedilir | `flows.test.ts` › "08 —", `training-rules.test.ts` |
| 09 | Mükerrer yoklama reddedilir | `flows.test.ts` › "09 —" (eş zamanlı dahil) |
| 10 | Yetersiz tasarımcıda tutarsız takım üretilmez | `teams.test.ts` › "10 —", `team-rules.test.ts` |
| 11 | Yarışma teması erken okunamaz | `flows.test.ts` › "11 —"; E2E: önbellekli sayfada da kilitli |
| 12 | Ayrılan üyenin yetkileri güncellenir | `teams.test.ts` › "12 —", `jam.test.ts` › "12 —" |
| 13 | Süre sonrası teslim engellenir | `jam.test.ts` › "13 —", `builds.test.ts` › "13 —", `jam-rules.test.ts` |
| 14 | Başka jürinin puanı değiştirilemez | `jury.test.ts` › "14 —", `flows.test.ts` › "14 —" |
| 15 | Hatalı ağırlıklar reddedilir | `flows.test.ts` › "15 —", `jury.test.ts` › "15 —", `scoring.test.ts`, `jury-rules.test.ts` |
| 16 | Onaylı hakediş korunur | `flows.test.ts` › "16 —" |
| 17 | Süre düzeltmesi denetlenir | `flows.test.ts` › "17 —" |
| 18 | Başka kişinin ücreti okunamaz | `flows.test.ts` › "18 —", `acceptance.test.ts` (07 içinde) |
| 19 | Zararlı / izinsiz dosya reddedilir | `builds.test.ts` › "19 —", `media.test.ts` › "19 —", `event-content.test.ts` (sahte logo), `file-rules.test.ts` |
| 20 | Yeni görsel tema eskiyi etkilemez | `flows.test.ts` › "20 —", `event-content.test.ts` (logo, kapak, düzen) |
| 21 | GitHub kesintisinde sistem çalışır | `acceptance.test.ts` › "kabul testi 21" (bağlantı hatası, zaman aşımı, 5xx, hız sınırı, bozuk yanıt, SSRF) |
| 22 | İptal belge geçersizdir | `certificates.test.ts` › "22 —" |
| 23 | HTML5 oyun izoledir | `builds.test.ts` › "23 —"; E2E: sandbox özniteliği ve başlığı; ayrıca `demo/yalitim-denemesi.zip` ile elle denendi |
| 24 | Eş zamanlı oylar tutarlı kalır | `jury.test.ts` › "24 —" |

Kod tarafındaki karşılıkları: [savunma-rehberi.md](savunma-rehberi.md).

## 4. Güvenlik testleri

- **Yetki (IDOR / BOLA):** her modülün entegrasyon testinde "başka etkinliğin organizatörü kendi etkinliği üzerinden bu
  kaydı değiştiremez" senaryosu vardır (sponsor, SSS, bütçe kalemi, envanter, ikram, görev, belge, medya, takım, jüri).
  Yetkisiz istek "bulunamadı" alır; kaydın varlığı sızdırılmaz.
- **Kimlik:** tek kullanımlık bağlantının yeniden ve eş zamanlı kullanımı, süresi dolmuş bağlantı, oturum iptali, pasif
  hesap, çıkıştan sonra eski çerez, başarısız girişte genel mesaj. Giriş hız sınırı E2E çalıştırmaları sırasında fiilen
  devreye girdi: aynı e-postayla 5 başarısız denemeden sonra giriş 15 dakika kilitlendi.
- **Girdi:** betik şemalı ve sahte alan adlı bağlantılar, formül enjeksiyonu (CSV ve Excel), XML dosyasını bozan
  karakterler, tutar ve tarih doğrulaması, sahte IP başlığı.
- **Dosya:** uzantısı görsel olan betik ve HTML dosyası, zip içinde yol kaçışı ve izinsiz tür, piksel bombası, EXIF silme.
- **Kişisel veri:** genel sorgularda destek tutarı ve iletişim bilgisi bulunmaması, hesap silmede verinin kaldırılması,
  saklama süresi dolan transkriptin silinmesi, denetim kaydında değer yerine alan adı tutulması.
- **Eş zamanlılık:** kontenjan, yoklama, oy, hız sınırı sayacı, tek çalışma alanının tahsisi.

### Testlerin ve incelemenin yakaladığı gerçek hatalar

| Hata | Nasıl yakalandı | Düzeltme |
| --- | --- | --- |
| Üretim derlemesinde kök düzeni yenileyen işlemler (etkinlik ayarı, duyuru, sonuç kesinleştirme) "kaydediliyor" durumunda askıda kalıyordu; veri kaydediliyor ama arayüz dönmüyordu. Geliştirme sunucusunda görünmüyordu. | E2E testi üretim derlemesine karşı çalıştırılınca | Kök düzeydeki `loading.tsx` (Suspense sınırı) kaldırıldı; yerine istemci tarafı gezinme çubuğu kondu |
| Aynı nedenle yetkisiz sayfalar 404 yerine 200 (içerikte "bulunamadı"), oturumsuz panel istekleri 307 yerine 200 dönüyordu | E2E durum kodu denetimi | Akış sınırı kaldırıldı; oturumsuz istek için ara katman yönlendirmesi eklendi |
| Eş zamanlı yükte ana sayfa 11–21 saniye sürüyor, yer yer hata veriyordu | Performans ölçümü | Herkese açık sorgulara kısa süreli veri önbelleği (§5) |
| SMTP açıldığında sistem, sentetik demo hesapların (gerçek alan adındaki uydurma adresler) kutularına gerçek ileti gönderecekti | Canlıda SMTP kurulumu öncesi kuyruk incelemesi | Seed hesapları `isDemo` ile işaretleniyor; bu alıcılara gönderim yapılmıyor (`SKIPPED`) |
| Üretimde SMTP yokken e-posta gövdesi (sıfırlama bağlantısı dahil) sunucu günlüğüne yazılıyordu | Belge yazımı sırasında kod incelemesi | Üretimde gövde loglanmıyor; gönderim başarısız sayılıp kuyrukta bekliyor |
| İstemci IP adresi `X-Forwarded-For` başlığının ilk değerinden okunuyordu (sahte başlıkla IP sınırı aşılabilirdi) | Kod incelemesi | Güvenilir vekilin yazdığı sağdan N. değer okunuyor (`TRUSTED_PROXY_HOPS`); birim testli |
| Geri yükleme betiği tek bağlantılı veritabanında kendi kendini bekliyordu | Boş veritabanına gerçek geri yükleme denemesi | Sorgular işlemin dışına alındı |
| Yedekleme betikleri `.env` dosyası yokken (kapsayıcıda) çöküyordu | Canlı sunucuda ilk yedek denemesi | `.env` isteğe bağlı okunuyor; değerler ortam değişkeninden de alınıyor |

## 5. Performans ölçümü

Yöntem: `npm run perf` — üretim derlemesi (`next start`), uç başına 60 istek, 10 eş zamanlı bağlantı; ayrıca tek tek
(sıralı) isteklerle ortanca süre. Aynı makine, aynı veri. Okların solu önbelleksiz sürüm, sağı (kalın) son sürümdür.

| Sayfa | Tek istek p50 (ms) | 10 eş zamanlı p95 (ms) | İstek/sn | Hata |
| --- | --- | --- | --- | --- |
| Ana sayfa `/` | 1019 → **83** | 21207 → **908** | 0.8 → **15.8** | 1 → 0 |
| Etkinlik listesi `/etkinlikler` | 142 → **39** | 1401 → **353** | 7.7 → **33.6** | 0 → 0 |
| Etkinlik sayfası (başvurusu açık) | 654 → **50** | 12326 → **749** | 1.3 → **20.3** | 0 → 0 |
| Arşiv kaydı (oyunlar, takımlar, galeri) | 973 → **75** | 19210 → **865** | 0.7 → **14.9** | 0 → 0 |
| Arşiv araması `/arsiv?q=jam` | 437 → **31** | 10721 → **580** | 1.2 → **25.2** | 3 → 0 |
| Oyun kitaplığı `/oyunlar` | 1355 → **41** | 4880 → **465** | 2.9 → **26.4** | 0 → 0 |
| Galeri `/medya` | 690 → **43** | 6262 → **477** | 1.8 → **22.9** | 0 → 0 |
| Sonuç sayfası | 812 → **41** | 8127 → **471** | 1.7 → **25.9** | 0 → 0 |
| Belge doğrulama formu `/belge` | 251 → **27** | 483 → **278** | 21.2 → **41.2** | 0 → 0 |
| Giriş sayfası `/giris` | 107 → **28** | 561 → **355** | 19.8 → **37.4** | 0 → 0 |

"Önce" ölçümünde uç başına 30, "sonra" ölçümünde 60 istek gönderildi (önceki sürüm 60 istekte çok uzun sürüyordu);
eş zamanlılık ikisinde de 10'dur.

Okuma notları:

- Yerel gömülü veritabanı **tek bağlantı** kabul eder: önbelleksiz sürümde her isteğin 10–15 sorgusu sıraya giriyor,
  eş zamanlı yükte süre katlanıyor ve bağlantı havuzu zaman aşımına düşüyordu. Bulut veritabanında (çoklu bağlantı) fark
  daha küçük olur; önbellek yine herkese açık sayfalarda sorgu sayısını sıfıra yakın tutar.
- Önbellek yalnızca herkese açık veriyi kapsar; panel sayfaları her istekte veritabanından okunur. Ayrıntı:
  [mimari.md](mimari.md) §7a.
- Diğer önlemler: listelerde sayfalama ve sunucu tarafı süzme/sıralama, sık sorgulanan alanlarda indeksler, fotoğrafların
  WebP biçimine çevrilip küçük kopyasının üretilmesi, yalnızca gereken sütunların seçilmesi, videoların parça parça
  sunulması, yazı tiplerinin projeye gömülü olması, yükleme ilerleme çubukları.
- Eş zamanlı başvuru, kabul, yoklama, teslim, oy ve tahsis senaryoları entegrasyon testlerindedir (§3: 02, 09, 13, 24).

## 6. Bağımlılık denetimi

`npm audit --omit=dev` 7 uyarı veriyor (1 orta, 6 yüksek). Hepsinin düzeltmesi ana sürüm yükseltmesi gerektiriyor
(Next.js 16, Prisma 7, Zod 4); teslimden hemen önce bu yükseltmeler riskli bulunduğu için ertelendi. Değerlendirme:

| Paket | Uyarı | Bu projede etkisi |
| --- | --- | --- |
| `zod` < 4.6.6 | Boyut kısıtlı büyük koleksiyonlarda bellek tüketimi | Etkilenmez: projede `z.array`, `z.set`, `z.map`, `z.record` kullanılmıyor (yalnızca metin ve sayı alanları); istek gövdesi 11 MB ile sınırlı |
| `postcss` (Next.js içinde) | CSS çıktısında kaçış ve kaynak haritası okuma | Etkilenmez: yalnızca derleme sırasında, projenin kendi CSS dosyalarını işler; kullanıcıdan gelen CSS işlenmez |
| `effect`, `deepmerge-ts` (Prisma CLI içinde) | Prototip kirlenmesi / hizmet engelleme | Etkilenmez: yalnızca geliştirme aracı (`prisma` komutu) kullanır; çalışan uygulamada yüklenmez |

Planlanan iş: teslimden sonra Zod 4 ve Next.js 16 sürümlerine geçiş.

## 7. Doğrulanmayanlar ve sınırlar

- Eş zamanlılık testleri tek bağlantılı yerel veritabanında çalışır (istekler veritabanında sıraya girer); gerçek paralel
  bağlantılarla bulut veritabanında tekrar koşulmalıdır. Kilit ve tekil kısıt mantığı veritabanı düzeyindedir, bağlantı
  sayısından bağımsızdır.
- Performans ölçümü aynı makinede yapıldı (ağ gecikmesi yok). Canlı ortamda tekrar ölçülmelidir.
- **Canlı ortamda doğrulananlar (1 Ocak 2027):** HTTPS sertifikası geçerli (Let's Encrypt); güvenlik başlıkları gönderiliyor;
  oturumsuz panel isteği 307, olmayan sayfa ve oturumsuz özel dosya ucu 404 dönüyor; uçtan uca testler 20 / 20; yedek alındı
  (72 tablo, 1584 satır) ve geçici şemaya geri yükleme provası başarılı; gece yedeği komutu elle bir kez çalıştırıldı.
- Boş veritabanına gerçek geri yükleme yerel ikinci bir veritabanında denendi; canlı verinin üzerine yazılarak denenmedi.
  Zamanlanmış gece yedeğinin kendiliğinden çalıştığı henüz gözlenmedi (ilk çalışma bu gece).
- **Canlıda e-posta hazırlığı (1 Ocak 2027):** demo koruması göçü canlıya uygulandı ve 68 örnek hesabın tamamı demo olarak
  işaretlendi. `deploy/smtp-kur.sh` canlıda iki yönde denendi: var olmayan bir sunucu adıyla giriş başarısız oldu, ayar
  dosyası ve uygulama değişmedi; uygulama kapsayıcısında çalışan sahte bir SMTP sunucusuyla giriş başarılı oldu, ayar
  yazıldı (izin 600; `# Test ve güvenlik raporu

Son çalıştırma: 30 Aralık 2026 (yerel) ve 1 Ocak 2027 (canlı ortam) · Windows 11, Node.js 22, PostgreSQL (yerel gömülü sunucu, tek bağlantı), Microsoft Edge (başsız).
Tüm komutlar depodan tekrar çalıştırılabilir; testler kendi sentetik verisini üretir ve siler. Gerçek kişi verisi kullanılmaz.

## 1. Özet

| Tür | Komut | Sonuç |
| --- | --- | --- |
| Birim testleri (17 dosya) | `npm test` | **271 / 271 geçti** |
| Entegrasyon testleri (14 dosya, gerçek veritabanı) | `npm run test:integration` | **294 / 294** (tam koşu, 174 sn) |
| Uçtan uca testler (gerçek tarayıcı, üretim derlemesi) | `npm run test:e2e` | **20 / 20 geçti** (51 sn) |
| Uçtan uca testler, **canlı siteye** karşı (HTTPS) | `E2E_BASE_URL=https://gamejam.91-151-88-116.sslip.io npm run test:e2e` | **20 / 20 geçti** (55 sn) |
| Tip denetimi | `npm run typecheck` | Hatasız |
| Kod denetimi | `npx eslint src tests scripts prisma` | Hatasız |
| Üretim derlemesi | `npm run build` | Başarılı |
| Yedekleme ve geri yükleme | `npm run db:backup`, `npm run db:restore` | 72 tablo, 2029 satır; prova ve boş veritabanına gerçek geri yükleme eksiksiz |
| Performans ölçümü | `npm run perf` | En yüksek p95: 908 ms (10 eş zamanlı istek) |
| Bağımlılık denetimi | `npm run audit:deps` | 7 uyarı; etkilenen kod yolu kullanılmıyor (§6) |

## 2. Test katmanları

**Birim testleri** saf kural modüllerini (`src/lib/*-rules.ts` ve yardımcılar) veritabanı olmadan sınar: aday puanlama ve
öncelik, ağırlık doğrulama, takım oluşturma algoritması, devam oranı ve devamsızlık düzeyi, süreli QR kodu, teslim penceresi,
dosya imzası ve zip içeriği, jüri puanı ve eşitlik kuralları, bildirim ve şablon kuralları, medya kuralları, belge numarası,
hesap ve veri saklama kuralları, bütçe özeti ve stok denetimi, sayfa düzeni, CSV/Excel üretimi ve formül enjeksiyonu engeli,
görev günlüğü, istemci IP çözümlemesi, önbellek kodlaması.

**Entegrasyon testleri** servis katmanını gerçek PostgreSQL üzerinde çalıştırır: yetki (her modülde başka etkinliğin
organizatörü, rolü olmayan kullanıcı ve yanlış rol denenir), iş kuralları, veritabanı kısıtları, eş zamanlılık
(aynı anda gönderilen istekler), dosya güvenliği ve hata senaryoları.

| Dosya | Test | Kapsam |
| --- | ---: | --- |
| `flows.test.ts` | 23 | Başvuru, seçim ve kabul, eğitim, hakediş, yoklama, tema sürümleme |
| `teams.test.ts` | 20 | Yaratıcı girdiler, takım oluşturma, üye ayrılması |
| `jam.test.ts`, `builds.test.ts` | 36 | Jam süreci, sürümlü teslim, HTML5 derleme yükleme ve yalıtım, zararlı dosya |
| `jury.test.ts` | 34 | Jüri kriterleri, bağımsız değerlendirme, kesinleştirme, halk oylaması |
| `notify.test.ts` | 37 | Duyuru, bildirim, e-posta şablonları, hatırlatmalar, yeniden gönderim |
| `media.test.ts` | 27 | Yükleme, görünürlük, beğeni ve yorum, şikâyet ve moderasyon |
| `certificates.test.ts` | 18 | Belge koşulları, verme, iptal, doğrulama |
| `account.test.ts` | 25 | Profil, oturum iptali, hesap pasifleştirme, kişisel verinin silinmesi, ortak listeler, veri saklama, hız sınırı |
| `event-content.test.ts` | 14 | Sponsor, SSS, logo/kapak/düzen, öğrenci doğrulama, devamsızlık uyarıları |
| `budget.test.ts` | 19 | Bütçe özeti, envanter tahsisi (eş zamanlı), ikram, organizatör görevleri, etkinlik kopyalama |
| `reports.test.ts` | 10 | Rapor sayıları, süzgeç, tekrar başvuru, karşılaştırma, CSV/Excel/PDF |
| `acceptance.test.ts` | 18 | Kabul testleri 05, 06, 07 ve 21 |
| `email-demo.test.ts` | 6 | SMTP açıkken sentetik demo hesaplara gönderim yapılmaması (sahte SMTP taşıyıcısıyla), gerçek adreslere gönderim, yeniden deneme |

(Bazı testler birden çok alt durum çalıştırdığı için toplam 294'tür.)

**Uçtan uca testler** (`tests/e2e/site.e2e.ts`) üretim derlemesini gerçek tarayıcıda kullanıcı gibi gezer:

- **Ziyaretçi:** güvenlik başlıkları; başvuruya giderken girişe yönlendirme ve dönüş adresinin korunması; arşiv araması;
  arşiv kaydında kişisel veri bulunmaması; açıklanmamış temanın önbellekli sayfada da görünmemesi; 404 ekranı ve durum
  kodu; oturumsuz panel isteğine gerçek 307; özel dosya ve rapor uçlarına 404; HTML5 oyunun yalıtılmış çerçevede sunulması.
- **Öğrenci:** genel hata mesajıyla başarısız giriş; giriş ve çerez özellikleri (HttpOnly, SameSite); profil güncelleme ve
  kalıcılık; geçersiz girdide alan bazında hata; yönetim sayfalarına 404; çıkıştan sonra eski çerezin sunucuda geçersiz olması.
- **Mobil (375 px):** başvuru formu, panel ve ana sayfada yatay taşma olmaması.
- **Organizatör:** rapor süzgeci; CSV, Excel ve PDF indirme; bütçe panosu; yıllar arası karşılaştırma; yönetici sayfasına ve
  olmayan etkinliğin ayarlarına 404; ayar kaydının tamamlanıp mesaj göstermesi ve herkese açık sayfaya hemen yansıması.

## 3. Kritik kabul testleri (24 / 24 otomatik doğrulanıyor)

| No | Beklenen davranış | Doğrulayan test |
| --- | --- | --- |
| 01 | Mükerrer başvuru engellenir | `flows.test.ts` › "01 —" (hesap ve öğrenci numarası) |
| 02 | Son kontenjan için iki eş zamanlı kabul kotayı aşmaz | `flows.test.ts` › "02 —" |
| 03 | Önceki ret tanınır | `flows.test.ts` › "03 —", `scoring.test.ts`, `reports.test.ts` |
| 04 | E-posta hatasında kabul kaydı korunur ve tekrar gönderilir | `flows.test.ts` › "04 —", `notify.test.ts` |
| 05 | Geçici kimlik bilgisi yeniden kullanılamaz | `acceptance.test.ts` › "kabul testi 05" (tek kullanım, eş zamanlı kullanım, süre, tür, pasif hesap) |
| 06 | Başkasının transkriptine erişim engellenir | `acceptance.test.ts` › "kabul testi 06"; E2E: uç 404 döner |
| 07 | Yetkisiz etkinliğe erişim engellenir | `acceptance.test.ts` › "kabul testi 07"; E2E: yönetim sayfaları 404 |
| 08 | Süresi dolmuş QR reddedilir | `flows.test.ts` › "08 —", `training-rules.test.ts` |
| 09 | Mükerrer yoklama reddedilir | `flows.test.ts` › "09 —" (eş zamanlı dahil) |
| 10 | Yetersiz tasarımcıda tutarsız takım üretilmez | `teams.test.ts` › "10 —", `team-rules.test.ts` |
| 11 | Yarışma teması erken okunamaz | `flows.test.ts` › "11 —"; E2E: önbellekli sayfada da kilitli |
| 12 | Ayrılan üyenin yetkileri güncellenir | `teams.test.ts` › "12 —", `jam.test.ts` › "12 —" |
| 13 | Süre sonrası teslim engellenir | `jam.test.ts` › "13 —", `builds.test.ts` › "13 —", `jam-rules.test.ts` |
| 14 | Başka jürinin puanı değiştirilemez | `jury.test.ts` › "14 —", `flows.test.ts` › "14 —" |
| 15 | Hatalı ağırlıklar reddedilir | `flows.test.ts` › "15 —", `jury.test.ts` › "15 —", `scoring.test.ts`, `jury-rules.test.ts` |
| 16 | Onaylı hakediş korunur | `flows.test.ts` › "16 —" |
| 17 | Süre düzeltmesi denetlenir | `flows.test.ts` › "17 —" |
| 18 | Başka kişinin ücreti okunamaz | `flows.test.ts` › "18 —", `acceptance.test.ts` (07 içinde) |
| 19 | Zararlı / izinsiz dosya reddedilir | `builds.test.ts` › "19 —", `media.test.ts` › "19 —", `event-content.test.ts` (sahte logo), `file-rules.test.ts` |
| 20 | Yeni görsel tema eskiyi etkilemez | `flows.test.ts` › "20 —", `event-content.test.ts` (logo, kapak, düzen) |
| 21 | GitHub kesintisinde sistem çalışır | `acceptance.test.ts` › "kabul testi 21" (bağlantı hatası, zaman aşımı, 5xx, hız sınırı, bozuk yanıt, SSRF) |
| 22 | İptal belge geçersizdir | `certificates.test.ts` › "22 —" |
| 23 | HTML5 oyun izoledir | `builds.test.ts` › "23 —"; E2E: sandbox özniteliği ve başlığı; ayrıca `demo/yalitim-denemesi.zip` ile elle denendi |
| 24 | Eş zamanlı oylar tutarlı kalır | `jury.test.ts` › "24 —" |

Kod tarafındaki karşılıkları: [savunma-rehberi.md](savunma-rehberi.md).

## 4. Güvenlik testleri

- **Yetki (IDOR / BOLA):** her modülün entegrasyon testinde "başka etkinliğin organizatörü kendi etkinliği üzerinden bu
  kaydı değiştiremez" senaryosu vardır (sponsor, SSS, bütçe kalemi, envanter, ikram, görev, belge, medya, takım, jüri).
  Yetkisiz istek "bulunamadı" alır; kaydın varlığı sızdırılmaz.
- **Kimlik:** tek kullanımlık bağlantının yeniden ve eş zamanlı kullanımı, süresi dolmuş bağlantı, oturum iptali, pasif
  hesap, çıkıştan sonra eski çerez, başarısız girişte genel mesaj. Giriş hız sınırı E2E çalıştırmaları sırasında fiilen
  devreye girdi: aynı e-postayla 5 başarısız denemeden sonra giriş 15 dakika kilitlendi.
- **Girdi:** betik şemalı ve sahte alan adlı bağlantılar, formül enjeksiyonu (CSV ve Excel), XML dosyasını bozan
  karakterler, tutar ve tarih doğrulaması, sahte IP başlığı.
- **Dosya:** uzantısı görsel olan betik ve HTML dosyası, zip içinde yol kaçışı ve izinsiz tür, piksel bombası, EXIF silme.
- **Kişisel veri:** genel sorgularda destek tutarı ve iletişim bilgisi bulunmaması, hesap silmede verinin kaldırılması,
  saklama süresi dolan transkriptin silinmesi, denetim kaydında değer yerine alan adı tutulması.
- **Eş zamanlılık:** kontenjan, yoklama, oy, hız sınırı sayacı, tek çalışma alanının tahsisi.

### Testlerin ve incelemenin yakaladığı gerçek hatalar

| Hata | Nasıl yakalandı | Düzeltme |
| --- | --- | --- |
| Üretim derlemesinde kök düzeni yenileyen işlemler (etkinlik ayarı, duyuru, sonuç kesinleştirme) "kaydediliyor" durumunda askıda kalıyordu; veri kaydediliyor ama arayüz dönmüyordu. Geliştirme sunucusunda görünmüyordu. | E2E testi üretim derlemesine karşı çalıştırılınca | Kök düzeydeki `loading.tsx` (Suspense sınırı) kaldırıldı; yerine istemci tarafı gezinme çubuğu kondu |
| Aynı nedenle yetkisiz sayfalar 404 yerine 200 (içerikte "bulunamadı"), oturumsuz panel istekleri 307 yerine 200 dönüyordu | E2E durum kodu denetimi | Akış sınırı kaldırıldı; oturumsuz istek için ara katman yönlendirmesi eklendi |
| Eş zamanlı yükte ana sayfa 11–21 saniye sürüyor, yer yer hata veriyordu | Performans ölçümü | Herkese açık sorgulara kısa süreli veri önbelleği (§5) |
| SMTP açıldığında sistem, sentetik demo hesapların (gerçek alan adındaki uydurma adresler) kutularına gerçek ileti gönderecekti | Canlıda SMTP kurulumu öncesi kuyruk incelemesi | Seed hesapları `isDemo` ile işaretleniyor; bu alıcılara gönderim yapılmıyor (`SKIPPED`) |
| Üretimde SMTP yokken e-posta gövdesi (sıfırlama bağlantısı dahil) sunucu günlüğüne yazılıyordu | Belge yazımı sırasında kod incelemesi | Üretimde gövde loglanmıyor; gönderim başarısız sayılıp kuyrukta bekliyor |
| İstemci IP adresi `X-Forwarded-For` başlığının ilk değerinden okunuyordu (sahte başlıkla IP sınırı aşılabilirdi) | Kod incelemesi | Güvenilir vekilin yazdığı sağdan N. değer okunuyor (`TRUSTED_PROXY_HOPS`); birim testli |
| Geri yükleme betiği tek bağlantılı veritabanında kendi kendini bekliyordu | Boş veritabanına gerçek geri yükleme denemesi | Sorgular işlemin dışına alındı |
| Yedekleme betikleri `.env` dosyası yokken (kapsayıcıda) çöküyordu | Canlı sunucuda ilk yedek denemesi | `.env` isteğe bağlı okunuyor; değerler ortam değişkeninden de alınıyor |

## 5. Performans ölçümü

Yöntem: `npm run perf` — üretim derlemesi (`next start`), uç başına 60 istek, 10 eş zamanlı bağlantı; ayrıca tek tek
(sıralı) isteklerle ortanca süre. Aynı makine, aynı veri. Okların solu önbelleksiz sürüm, sağı (kalın) son sürümdür.

| Sayfa | Tek istek p50 (ms) | 10 eş zamanlı p95 (ms) | İstek/sn | Hata |
| --- | --- | --- | --- | --- |
| Ana sayfa `/` | 1019 → **83** | 21207 → **908** | 0.8 → **15.8** | 1 → 0 |
| Etkinlik listesi `/etkinlikler` | 142 → **39** | 1401 → **353** | 7.7 → **33.6** | 0 → 0 |
| Etkinlik sayfası (başvurusu açık) | 654 → **50** | 12326 → **749** | 1.3 → **20.3** | 0 → 0 |
| Arşiv kaydı (oyunlar, takımlar, galeri) | 973 → **75** | 19210 → **865** | 0.7 → **14.9** | 0 → 0 |
| Arşiv araması `/arsiv?q=jam` | 437 → **31** | 10721 → **580** | 1.2 → **25.2** | 3 → 0 |
| Oyun kitaplığı `/oyunlar` | 1355 → **41** | 4880 → **465** | 2.9 → **26.4** | 0 → 0 |
| Galeri `/medya` | 690 → **43** | 6262 → **477** | 1.8 → **22.9** | 0 → 0 |
| Sonuç sayfası | 812 → **41** | 8127 → **471** | 1.7 → **25.9** | 0 → 0 |
| Belge doğrulama formu `/belge` | 251 → **27** | 483 → **278** | 21.2 → **41.2** | 0 → 0 |
| Giriş sayfası `/giris` | 107 → **28** | 561 → **355** | 19.8 → **37.4** | 0 → 0 |

"Önce" ölçümünde uç başına 30, "sonra" ölçümünde 60 istek gönderildi (önceki sürüm 60 istekte çok uzun sürüyordu);
eş zamanlılık ikisinde de 10'dur.

Okuma notları:

- Yerel gömülü veritabanı **tek bağlantı** kabul eder: önbelleksiz sürümde her isteğin 10–15 sorgusu sıraya giriyor,
  eş zamanlı yükte süre katlanıyor ve bağlantı havuzu zaman aşımına düşüyordu. Bulut veritabanında (çoklu bağlantı) fark
  daha küçük olur; önbellek yine herkese açık sayfalarda sorgu sayısını sıfıra yakın tutar.
- Önbellek yalnızca herkese açık veriyi kapsar; panel sayfaları her istekte veritabanından okunur. Ayrıntı:
  [mimari.md](mimari.md) §7a.
- Diğer önlemler: listelerde sayfalama ve sunucu tarafı süzme/sıralama, sık sorgulanan alanlarda indeksler, fotoğrafların
  WebP biçimine çevrilip küçük kopyasının üretilmesi, yalnızca gereken sütunların seçilmesi, videoların parça parça
  sunulması, yazı tiplerinin projeye gömülü olması, yükleme ilerleme çubukları.
- Eş zamanlı başvuru, kabul, yoklama, teslim, oy ve tahsis senaryoları entegrasyon testlerindedir (§3: 02, 09, 13, 24).

## 6. Bağımlılık denetimi

`npm audit --omit=dev` 7 uyarı veriyor (1 orta, 6 yüksek). Hepsinin düzeltmesi ana sürüm yükseltmesi gerektiriyor
(Next.js 16, Prisma 7, Zod 4); teslimden hemen önce bu yükseltmeler riskli bulunduğu için ertelendi. Değerlendirme:

| Paket | Uyarı | Bu projede etkisi |
| --- | --- | --- |
| `zod` < 4.6.6 | Boyut kısıtlı büyük koleksiyonlarda bellek tüketimi | Etkilenmez: projede `z.array`, `z.set`, `z.map`, `z.record` kullanılmıyor (yalnızca metin ve sayı alanları); istek gövdesi 11 MB ile sınırlı |
| `postcss` (Next.js içinde) | CSS çıktısında kaçış ve kaynak haritası okuma | Etkilenmez: yalnızca derleme sırasında, projenin kendi CSS dosyalarını işler; kullanıcıdan gelen CSS işlenmez |
| `effect`, `deepmerge-ts` (Prisma CLI içinde) | Prototip kirlenmesi / hizmet engelleme | Etkilenmez: yalnızca geliştirme aracı (`prisma` komutu) kullanır; çalışan uygulamada yüklenmez |

Planlanan iş: teslimden sonra Zod 4 ve Next.js 16 sürümlerine geçiş.

## 7. Doğrulanmayanlar ve sınırlar

- Eş zamanlılık testleri tek bağlantılı yerel veritabanında çalışır (istekler veritabanında sıraya girer); gerçek paralel
  bağlantılarla bulut veritabanında tekrar koşulmalıdır. Kilit ve tekil kısıt mantığı veritabanı düzeyindedir, bağlantı
  sayısından bağımsızdır.
- Performans ölçümü aynı makinede yapıldı (ağ gecikmesi yok). Canlı ortamda tekrar ölçülmelidir.
- **Canlı ortamda doğrulananlar (1 Ocak 2027):** HTTPS sertifikası geçerli (Let's Encrypt); güvenlik başlıkları gönderiliyor;
  oturumsuz panel isteği 307, olmayan sayfa ve oturumsuz özel dosya ucu 404 dönüyor; uçtan uca testler 20 / 20; yedek alındı
  (72 tablo, 1584 satır) ve geçici şemaya geri yükleme provası başarılı; gece yedeği komutu elle bir kez çalıştırıldı.
- Boş veritabanına gerçek geri yükleme yerel ikinci bir veritabanında denendi; canlı verinin üzerine yazılarak denenmedi.
  Zamanlanmış gece yedeğinin kendiliğinden çalıştığı henüz gözlenmedi (ilk çalışma bu gece).
, `#` ve boşluk içeren şifre bozulmadan ulaştı), uygulama yeniden başlayıp yeni ayarı gördü.
  Prova sonrası ayar eski haline döndürüldü.
- Canlı ortamda gerçek bir SMTP hesabı henüz tanımlı değil; gerçek posta kutusuna e-posta ulaştığı doğrulanmadı.
- Canlı ortamda performans ölçümü yapılmadı (§5 yerel ölçümdür).
- QR yoklama gerçek telefonla, video yükleme gerçek video dosyasıyla tarayıcıda denenmedi (servis düzeyinde sınandı).
- Gerçek SMTP sunucusuyla gönderim ve sunucusuz ortamda dış zamanlayıcı denenmedi.
- Mermaid diyagramları (mimari ve ER) bir görüntüleyicide çizdirilerek kontrol edilmedi.
