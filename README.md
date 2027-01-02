# BAÜN Game Jam Yönetim Platformu

Balıkesir Üniversitesi oyun geliştirme kampı ve Game Jam etkinliklerinin başvurudan arşive kadar yönetimi.
İleri İnternet Programlama dönem projesi.

| | |
| --- | --- |
| **Canlı uygulama** | https://gamejam.91-151-88-116.sslip.io |
| **Kaynak kodu** | https://github.com/azizberattastan/baun-gamejam |
| **Teknik belgeler** | [docs/](docs/) — mimari, ER diyagramı, yetki matrisi, API, tehdit analizi, test raporu, kurulum, yedekleme |

Sitedeki tüm kişi ve etkinlik verileri sentetiktir.

## Teknolojiler

| Katman | Seçim | Gerekçe |
| --- | --- | --- |
| Uygulama | Next.js 15 (App Router) + TypeScript | Arayüz ve sunucu tek projede; Server Actions ile tip güvenli form işlemleri |
| Veritabanı | PostgreSQL + Prisma ORM | İlişkisel model, migrasyonlar, parametreli sorgular (SQL injection'a karşı) |
| Arayüz | Tailwind CSS v4, lucide-react | Token tabanlı tasarım sistemi, açık/koyu tema, etkinliğe özel tema |
| Doğrulama | Zod | İstemci ve sunucuda aynı şema |
| Şifre | bcrypt (cost 12) | Güvenli parola özeti |
| Test | Vitest, playwright-core | Birim + entegrasyon (gerçek veritabanı) + tarayıcıda uçtan uca (kurulu Edge/Chrome kullanılır, tarayıcı indirilmez) |
| Dosya / belge | sharp, fflate, pdfkit | Görsel yeniden kodlama, zip denetimi ve Excel üretimi, PDF |

## Klasör yapısı

```
prisma/            şema, migrasyonlar, sentetik seed verisi
src/app/           sayfalar ve API route'ları (arayüz katmanı)
src/server/actions Server Action'lar (istek doğrulama → servis çağrısı)
src/server/services iş mantığı (başvuru kuralları, etkinlik sorguları)
src/lib/           veri erişimi (db), oturum, yetki, e-posta kuyruğu, dosya, denetim kaydı
src/components/    tekrar kullanılabilir arayüz bileşenleri (grafikler dahil)
scripts/           yedekleme / geri yükleme, performans ölçümü, demo dosyaları
tests/             birim (kural modülleri), entegrasyon (servis + gerçek veritabanı), e2e (tarayıcı)
docs/              teknik belgeler
```

## Belgeler

| Belge | İçerik |
| --- | --- |
| [docs/mimari.md](docs/mimari.md) | Katmanlar, istek akışı diyagramları, teknoloji gerekçeleri, ortam ayrımı |
| [docs/er-diyagrami.md](docs/er-diyagrami.md) | 72 modelin ER diyagramları, bütünlük kısıtları, eş zamanlılık kontrol noktaları |
| [docs/yetki-matrisi.md](docs/yetki-matrisi.md) | Rol × işlem matrisi ve denetimin yapıldığı kod |
| [docs/api.md](docs/api.md) | Route handler'lar ve Server Action'lar |
| [docs/tehdit-analizi.md](docs/tehdit-analizi.md) | STRIDE tehdit modeli, OWASP ASVS / Top 10 eşlemesi, kalan riskler |
| [docs/test-raporu.md](docs/test-raporu.md) | Test sonuçları, 24 kabul testinin durumu, performans ölçümü, bağımlılık denetimi |
| [docs/kurulum-ve-deploy.md](docs/kurulum-ve-deploy.md) | Ortam değişkenleri ve canlıya alma adımları |
| [docs/yedekleme.md](docs/yedekleme.md) | Yedekleme, geri yükleme ve geri yükleme provası |
| [docs/savunma-rehberi.md](docs/savunma-rehberi.md) | Savunma için özet ve canlı kod değişikliği rehberi |

## Kurulum

```powershell
npm install
copy .env.example .env      # DATABASE_URL ve SEED_DEMO_PASSWORD değerlerini doldur
npx prisma migrate deploy
npm run db:seed
npm run dev
```

**Veritabanı:** [Neon](https://neon.tech) veya Supabase'te ücretsiz bir PostgreSQL açıp bağlantı adresini `DATABASE_URL`'e yaz.
Hiç kurulum istemiyorsan yerel geliştirme için `npx prisma dev` komutu gömülü bir PostgreSQL başlatır ve bağlantı adresini yazar
(bu yerel sunucu tek bağlantı kabul eder; geliştirme sunucusu açıkken ayrıca script çalıştırma).

**E-posta:** Geliştirmede `SMTP_*` boşsa e-postalar `EmailOutbox` tablosuna yazılır ve sunucu konsoluna basılır (doğrulama bağlantıları dahil). Üretimde SMTP zorunludur; ayarlanmazsa e-postalar kuyrukta "başarısız" olarak bekler ve içerikleri loglara yazılmaz.

## Demo hesaplar (sentetik)

Hepsinin şifresi `.env` içindeki `SEED_DEMO_PASSWORD` değeridir (depoda yer almaz). Canlı ortamdaki demo hesapların şifresi teslim notunda ayrıca iletilir.

| Rol | E-posta |
| --- | --- |
| Sistem yöneticisi | admin@balikesir.edu.tr |
| Organizatör | organizator@balikesir.edu.tr, organizator2@balikesir.edu.tr |
| Eğitmen (2025'te aynı zamanda jüri) | egitmen@balikesir.edu.tr |
| Yardımcı eğitmen | yardimci@balikesir.edu.tr |
| Jüri | juri@balikesir.edu.tr, juri2@balikesir.edu.tr |
| Öğrenci | ogrenci@ogr.balikesir.edu.tr |

Örnek etkinlikler: başvurusu açık (2027), Game Jam aşamasında (Kış Kampı 2026), jüri değerlendirmesinde (Güz Mini Jam 2026), arşivlenmiş ve sonuçları açıklanmış (2025).

## Tamamlanan (Aşama 1)

- Kayıt (yalnızca üniversite e-postası), e-posta doğrulama, giriş/çıkış, şifre sıfırlama/değiştirme
- Veritabanı tabanlı oturumlar (httpOnly, SameSite=Lax, iptal edilebilir), başarısız girişe hız sınırı
- Etkinlik bazlı roller (aynı kişide birden fazla rol), sunucu tarafı yetki kontrolü
- Etkinlik sayfaları: her etkinliğin kendi renk/yazı tipi/arka plan teması, geri sayım, aşama haritası, kurallar, ekip, sponsorlar, SSS
- Yarışma teması açıklanma zamanından önce hiçbir genel sorguda dönmez
- Başvuru formu: dinamik isteğe bağlı alanlar, fakülte/bölüm listesi, PDF transkript (≤10 MB, içerik imzası kontrolü), süre içinde güncelleme
- Mükerrer başvuru veritabanı seviyesinde engellenir (`@@unique([eventId,userId])`, `@@unique([eventId,studentNo])`)
- Organizatör başvuru listesi: sunucu tarafı filtre/sıralama/sayfalama; transkripte yalnızca sahibi ve ilgili organizatör erişir
- E-posta kuyruğu (hata durumunda kayıt korunur, yeniden denenir), denetim kaydı, güvenlik başlıkları (CSP, HSTS, X-Frame-Options)

## Tamamlanan (Aşama 2)

- **Aday değerlendirme:** organizatörlerin bağımsız puanları ve özel notları, dinamik kriterler ve ağırlıklar (toplam 100 değilse reddedilir), GitHub profil özeti (servis kesintisinde sayfa çalışmaya devam eder), önceki yıllardaki başvuruların tespiti
- **Sıralama ve seçim:** ağırlıklı puan + öncelik puanları (öncelikli sınıflar, önceki ret), eşitlik kuralı (not ortalaması → erken başvuru), asil/yedek önerisi, toplu uygulama, gerekçeli manuel karar, CSV dışa aktarma (formül enjeksiyonuna karşı kaçışlı)
- **Kabul ve katılım onayı:** kabul kontenjanı kilit altında sayar (`SELECT … FOR UPDATE`), onay son tarihi, süresi dolan davetler, sıradaki yedeğin daveti, katılımcının onay/ret akışı
- **Etkinlik yönetimi:** oluşturma, önceki etkinlikten kopyalama, taslak/yayın/arşiv, tarihler (sıra doğrulaması), kontenjan, öncelik ayarları, sürümlü görsel tema (geçmiş korunur), başvuru formu alanları, ekip ve roller (hesabı olmayana süreli aktivasyon bağlantısı), organizatöre özel taslak ön izlemesi

**Tasarım kararı — hesap açılışı:** Başvuru için doğrulanmış üniversite e-postası gerektiğinden aday, kabulden önce zaten bir hesaba sahiptir; kabul e-postası panele yönlendirir. Ekip üyeleri (eğitmen, jüri vb.) için hesap organizatör tarafından açılır ve tek kullanımlık, 72 saat geçerli aktivasyon bağlantısı gönderilir; geçici şifre e-postayla dolaşmaz.

## Tamamlanan (Aşama 3)

- **Eğitim kampı:** gün/saat/konum/süre ile planlama, birden fazla eğitmen ve yardımcı eğitmen atama, güne göre takvim görünümü, zaman/konum değişince katılımcılara e-posta bildirimi, materyal paylaşımı (not, sunum, PDF, kod, video, bağlantı), soru-cevap, eğitim değerlendirmesi (1-5 + yorum)
- **Ücret ve hakediş:** rol varsayılanı, kişiye özel ve eğitime özel saat ücreti; eğitmen gerçekleşen süreyi girer, organizatör onaylar, tutar otomatik hesaplanır; ödeme bekliyor → onaylandı → ödendi; ödeme tarihi ve açıklaması; tarife değişse de oluşmuş hakediş korunur (ücret kopyalanır); gerekçeli süre düzeltmesi ve düzeltme geçmişi; kişi bazında toplam, etkinlik bazında maliyet, CSV raporu; eğitmen yalnızca kendi hakedişini görür
- **Yoklama:** oturum bazlı manuel yoklama ve 30 saniyede bir değişen süreli QR kodu (HMAC), mükerrer kayıt engeli (benzersiz indeks), geç katılım, mazeretli/mazeretsiz devamsızlık, etkinlik bazında ayarlanabilir devam eşiği, otomatik devam oranı, katılımcının kendi durumu, eşiğin altındakilerin listesi, değişiklik geçmişi

## Tamamlanan (Aşama 4)

- **Yaratıcı girdiler:** girdi sayısı ve türleri (kavram, renk, cümle) etkinlik bazında ayarlanır; son tarihe kadar düzenleme; canlı "ilham kartı" ön izlemesi; organizatör için içerik göstermeyen eksik girdi takibi. Girdiler takım oluşana kadar herkesten, sonrasında takım dışındaki herkesten (organizatör dahil) gizlidir
- **Takım oluşturma:** takım sayısı ve programcı/tasarımcı dağılımı ayarlanır; tohumlu (tekrarlanabilir) rastgele ve dengeli atama; ön izleme, yeniden oluşturma, uygulama; yetersiz katılımcıda hiç takım üretilmez; uygulamadan önce dağılım güncel katılımcı listesiyle yeniden denetlenir; oluşturma geçmişi; gerekçeli manuel taşıma; katılımcı ayrılınca takım üyeliği ve tüm katılımcı yetkileri kaldırılır; Game Jam başladıktan sonra toptan yeniden oluşturma engellenir
- **Takım sayfası:** ad, logo, tanıtım, üye listesi, takımın birleşik "ilham panosu" ve yalnızca üyelerin okuyup yazabildiği özel çalışma alanı
- **Demo verisi:** eğitim aşamasındaki etkinlikte 18 onaylı sentetik katılımcı, değerlendirilmiş başvurular, eğitimler, yoklama, hakediş ve yaratıcı girdiler (`npm run db:seed`; demo etkinlikleri her çalıştırmada bugüne göre yeniden tarihlenir)

## Tamamlanan (Aşama 5)

- **Game Jam süreci:** tema belirlenen anda otomatik açıklanır (öncesinde hiçbir sorguda dönmez); takım sayfası sekmeli yapıda: görev panosu (yapılacak / yapılıyor / bitti, sorumlu atama), devlog, GitHub depo bağlantısı, eğitmenlerden destek talebi (yanıtlar, üstlenme, çözüldü/yeniden açma, e-posta bildirimi); gerekçeli ve kayıtlı süre uzatma; organizatör için geliştirme ve teslim izleme panosu
- **Oyun teslimi:** oyun kaydı (ad, açıklama, tür, motor, teknolojiler, tanıtım videosu, kaynak kodu, oynanış talimatları, üyelerin görevleri); sürümlü teslim ve sürüm geçmişi; jüriye sunulacak sürümün seçimi; son tarihten sonra takım için her değişiklik kilitlenir; organizatör gerekçeyle kesin sürümü değiştirebilir (denetim kaydı)
- **Yayınlama:** organizatör onayıyla; kalıcı oyun sayfası (`/oyunlar/<adres>`, adres oyun adı değişse de değişmez), oyun kitaplığı ve etkinlik sayfasında oyunlar bölümü; herkese açık sorgular yalnızca yayınlanmış oyunu ve ad-soyad + görev bilgisini döndürür
- **Demo verisi:** arşiv etkinliğinde 4 takım ve yayınlanmış 4 oyun; ortadaki demo etkinliği Game Jam aşamasında (tema açıklanmış, teslim süresi işliyor)

## Tamamlanan (Aşama 6)

- **Oyun dosyası yükleme:** tarayıcıda oynanan HTML5 derlemesi zip olarak yüklenir (ilerleme çubuğu, iptal); her yükleme yeni sürümdür. Sunucuda doğrulama: gerçek zip mi (imza), dosya sayısı / tek dosya / açılmış toplam boyut sınırları (zip bombası), dizin dışına çıkan ve gizli yollar (zip slip), yalnızca izinli uzantılar (html, js, css, json, wasm, görsel, ses, yazı tipi…; `.exe`, `.php`, `.svg` gibi türler reddedilir), kökte `index.html` zorunluluğu, takım başına 300 MB kota. Dosyalar önce geçici klasöre açılır; kayıt ancak veritabanı işlemi başarılıysa kalıcı olur, hata durumunda hiçbir dosya kalmaz
- **Görsel yükleme:** kapak + en fazla 6 ekran görüntüsü (PNG/JPEG/GIF/WebP, 5 MB). Tür, dosya adına ya da tarayıcının bildirdiği türe göre değil içeriğin imzasına göre belirlenir; saklanan ad ve uzantı sunucuda üretilir. Yayınlanmamış oyunun görselleri yalnızca takım ve görevlilere sunulur
- **Yalıtılmış oynatma (kabul testi 23):** oyun dosyaları `/play/<anahtar>/…` adresinden `Content-Security-Policy: sandbox allow-scripts` başlığıyla sunulur ve sayfaya `sandbox` özellikli iframe ile gömülür. Oyun kodu opak kökende çalışır: sitenin çerezlerini ve yerel deposunu okuyamaz, üst sayfaya erişemez ya da onu yönlendiremez, oturumla istek atamaz, dış sunucuya veri gönderemez; yalnızca kendi dosyalarını okur. Yüklenen hiçbir dosya sunucuda çalıştırılmaz
- **Demo:** arşivdeki 4 oyun tarayıcıda oynanır ve kapak görsellidir (`npm run db:seed` üretir). `npm run demo:zips` komutu `demo/` klasörüne sunumda kullanılacak dosyaları üretir: yüklenebilir örnek oyun ve kapak, yalıtımı deneyen oyun (`yalitim-denemesi.zip`: yüklenip oynatıldığında her erişim denemesinin engellendiğini ekrana yazar), reddedilmesi gereken zip ve sahte görsel

## Tamamlanan (Aşama 7)

- **Jüri yapılandırması:** etkinliğe özel jüri kriterleri (ad, açıklama, puan aralığı, ağırlık; toplam 100 olmalı) ve çoklu ödül kategorileri (genel sıralama ilk N, kriter birinciliği, halkın favorisi, elle verilen özel ödül) panelden yönetilir. Yeni etkinlik varsayılanlarla açılır; etkinlik kopyalanırken kriterler ve ödüller de kopyalanır
- **Bağımsız değerlendirme:** jüri üyesi yalnızca kendi değerlendirmesini görür ve yazar; kayıt (oyun, oturumdaki kullanıcı) ile belirlenir, istekte jüri kimliği alınmaz. Organizatör ve sistem yöneticisi puan veremez. Taslak eksik kriterle kaydedilir; onay tüm kriterleri ve yazılı geri bildirimi ister. Canlı puan göstergesi sunucudaki kuralla aynı modülü kullanır. Jüri üyesi kendi takımının oyununu değerlendiremez; değerlendirme teslim süresi dolunca açılır
- **Onaylananların korunması:** onaylanan değerlendirme kilitlenir; onaylı değerlendirme varken kriterler değiştirilemez. Organizatör puanı değiştiremez, yalnızca gerekçeyle yeniden açabilir (denetim kaydı + jüri üyesine e-posta)
- **Eksik takibi:** jüri × oyun ilerleme tablosu, eksik sayısı, eksiklere hatırlatma e-postası
- **Nihai puan ve eşitlik kuralları:** nihai puan onaylı jüri puanlarının ortalamasıdır (0–100). Eşitlikte sırasıyla en ağır kriterden başlayarak kriter ortalamaları, halk oyu sayısı ve teslim zamanı belirler; hiçbiri ayıramazsa sıra paylaşılır. Belirleyici kural sonuçla birlikte saklanır ve gösterilir
- **Kesinleştirme ve planlı açıklama:** organizatör sonuçları kesinleştirir (eksik değerlendirmeyle yalnızca gerekçe yazarak); sıralama ve ödüller o an hesaplanıp kalıcı yazılır. Kesinleşen sonuç, sonuç açıklama zamanı gelene kadar hiçbir genel sayfada ya da sorguda dönmez; açıklanmadan önce gerekçeyle geri alınabilir, açıklandıktan sonra değiştirilemez
- **Halkın favorisi oylaması:** doğrulanmış her hesap etkinlik başına tek oy kullanır (veritabanında tekil kısıt; ikinci oy "oy değiştirme"dir), kendi takımına ve yayınlanmamış oyuna oy veremez, yalnızca oylama penceresinde oy kullanır, kısa sürede çok sayıda oy değiştirme sınırlanır. Oy sayıları ayrı bir sayaçta tutulmaz, her zaman oy tablosundan sayılır; sonuçlar açıklanana kadar ziyaretçiye gösterilmez
- **Sayfalar:** jüri paneli (`/panel/juri`), organizatör için jüri ve sonuçlar (`/panel/sonuclar`), herkese açık sonuç sayfası (`/etkinlikler/<adres>/sonuclar`: kürsü, ödüller, kriter dökümlü tam sıralama), oyun sayfasında oy kutusu ve ödül rozetleri, takım sayfasında sıra, puan ve jüri geri bildirimleri (jüri adı olmadan)
- **Demo:** 2025 arşivinde açıklanmış sonuçlar ve ödüller; "Güz Mini Jam 2026" jüri değerlendirmesi aşamasında (yarım kalmış değerlendirmeler, açık halk oylaması). Jüri hesabıyla girip oyun değerlendirilebilir

## Tamamlanan (Aşama 8)

- **Duyurular:** etkinlik ve rol bazlı (organizatör, eğitmen, yardımcı eğitmen, jüri, katılımcı, başvuru sahibi; boş bırakılırsa etkinlikle ilişkili herkes). Taslak, hemen yayın ya da planlı yayın; planlanan duyuru zamanı gelene kadar hiçbir sorguda dönmez. İsteğe bağlı e-posta, üste sabitleme ve etkinlik sayfasında herkese gösterme. Role yazılan duyuruyu yalnızca o rol okuyabilir (sunucuda süzülür)
- **Uygulama içi bildirimler ve okunma durumu:** başlıkta okunmamış sayısını gösteren zil (dakikada bir yenilenir), bildirim kutusu (`/panel/bildirimler`, sayfalı, okunmamış süzgeci), tek tek ya da toplu okundu işaretleme. Organizatör her duyurunun kaç alıcıdan kaçı tarafından okunduğunu görür. Başvuru sonucu, takım ataması, program değişikliği, süre uzatma, destek talebi, jüri ve sonuç duyuruları da bildirim üretir
- **Yönetilebilir e-posta şablonları (`/panel/sablonlar`):** sistemin gönderdiği 21 e-postanın konu ve metni panelden değiştirilir; `{{ad}}` biçimli değişkenler, örnek veriyle canlı ön izleme, varsayılana döndürme. Öncelik: etkinliğe özel şablon → genel şablon → koddaki varsayılan. Hesap şablonlarını (doğrulama, şifre sıfırlama) yalnızca sistem yöneticisi değiştirir. Bilinmeyen değişken ve zorunlu değişkenin (ör. doğrulama bağlantısı) çıkarılması reddedilir
- **Otomatik hatırlatmalar:** başvuru son günü, katılım onayı, eğitim, oyun teslimi ve jüri değerlendirmesi. Her biri etkinlik bazında açılıp kapatılır, kaç saat önce gideceği ve e-posta gönderilip gönderilmeyeceği ayarlanır. Aynı hatırlatma aynı kişiye bir kez gider (veritabanında tekil anahtar); tarih değişirse (ör. süre uzatma) yeni tarih için yeniden gönderilir
- **Zamana bağlı işler:** planlı duyuruların dağıtımı, hatırlatmalar, sonuç duyurusu, süresi dolan davetler ve başarısız e-postaların yeniden denenmesi sunucu sürecinde dakikada bir çalışır (`src/instrumentation.ts`); istekleri bekletmez. Sunucusuz barındırma için `CRON_SECRET` korumalı `/api/cron/tick` ucu vardır. Her adım tekrar çalıştırılabilir olduğundan görev iki yerde aynı anda çalışsa da mükerrer bildirim oluşmaz
- **Demo hesaplara e-posta gitmez:** örnek hesapların adresleri gerçek alan adında ama uydurma olduğundan, gerçek SMTP açıkken bu alıcılara gönderim yapılmaz; ileti kuyrukta "gönderilmedi" olarak görünür
- **Gönderim durumu:** e-posta kuyruğunun durumu (gönderildi / bekliyor / başarısız / gönderilmedi), son gönderimler ve başarısızları yeniden deneme. Organizatör yalnızca kendi etkinliğinin gönderimlerini görür; gizlilik için e-posta metinleri gösterilmez
- **Demo:** örnek etkinliklerde yayınlanmış, planlanmış ve taslak duyurular; okunmuş ve okunmamış bildirimler

## Tamamlanan (Aşama 9)

- **Fotoğraf ve video paylaşımı:** etkinlikte rolü olan herkes (katılımcı, organizatör, eğitmen, jüri) paylaşır; açıklama, albüm, kişi ve takım etiketleme. Yükleme ilerleme çubuklu ve iptal edilebilir (`/panel/medya`)
- **Dosya güvenliği:** tür, ada ya da bildirilen MIME'a göre değil içeriğin imzasına göre belirlenir (PNG, JPEG, GIF, WebP, MP4, WebM; SVG, MOV, MKV ve diğerleri reddedilir). Fotoğraf sunucuda yeniden kodlanır: çekim konumu (GPS) dahil EXIF üstverisi silinir, aşırı büyük çözünürlük ("piksel bombası") reddedilir. Saklanan ad ve uzantı sunucuda üretilir; kayıt başarısız olursa diske yazılan dosya geri alınır. Kişi başı paylaşım kotası vardır
- **Görsel optimizasyonu:** fotoğraf en uzun kenarı 1920 piksele indirilip WebP'ye çevrilir, galeri için 480 piksellik küçük kopya üretilir; kartlar en-boy oranını ayırarak yüklenir (sayfa zıplamaz), görseller tembel yüklenir. Video, oynatıcının istediği bayt aralığıyla parça parça sunulur
- **Görünürlük izinleri:** paylaşım "herkese açık" ya da "etkinliğe özel"dir (varsayılan: etkinliğe özel). Etkinliğe özel paylaşımı ve dosyasını yalnızca etkinlik üyeleri görür; dosya adresi her istekte yetkiyi yeniden denetler ve yetkisize "bulunamadı" döner. Taslak etkinliğin medyası dışarıya kapalıdır. Etiketlenen kişi kendi etiketini kaldırabilir
- **Beğeni ve yorum:** beğeni kişi başı tektir (veritabanında tekil kısıt); yorumlarda hız sınırı vardır; yorumu sahibi ya da organizatör siler
- **Uygunsuz içerik bildirimi ve moderasyon:** paylaşım ve yorumlar nedeniyle birlikte bildirilir (kişi aynı içeriği bir kez bildirebilir). Üç açık şikâyet alan içerik, organizatör bakana kadar kendiliğinden gizlenir. Organizatör kuyruğu inceler; gerekçeyle gizler (sahibine bildirilir, denetim kaydına yazılır) ya da şikâyeti reddedip içeriği geri açar. Gizlenen içeriği yalnızca sahibi ve organizatörler görür
- **Galeri (`/medya`):** etkinlik, albüm, yıl ve tür süzgeçleri; sayfalama. Etkinlik sayfasında galeri bölümü
- **Canlı paylaşım duvarı (`/etkinlikler/<adres>/duvar`):** büyük ekran için tam ekran görünüm; herkese açık paylaşımları sırayla gösterir, 10 saniyede bir yenilerini çekip öne alır, paylaşım sayfasına götüren QR kod içerir
- **Demo:** üç örnek etkinlikte albümler, 21 paylaşım, beğeniler, yorumlar, etiketler ve incelenmeyi bekleyen bir şikâyet. Görseller kodla çizilen sahnelerdir; gerçek kişi fotoğrafı yoktur

## Tamamlanan (Aşama 10)

- **Belge türleri:** katılım, eğitmen, yardımcı eğitmen, jüri ve ödül belgeleri (her ödül için ayrı). Şablon ve koşullar etkinlik bazında panelden yönetilir (`/panel/belgeler?sekme=yonetim`): başlık, değişkenli metin, iki imza, iki tasarım (renkler etkinliğin temasından), PDF ön izleme. Etkinlik kopyalanınca şablonlar da kopyalanır
- **Koşullara göre belge:** katılım belgesi devam oranına (etkinlik eşiği ya da şablona özel) ve istenirse oyun teslimine; eğitmen belgesi eğitim sayısına; jüri belgesi onaylı değerlendirme sayısına; ödül belgesi açıklanmış sonuçlara bağlıdır. Organizatör uygun olanlara toplu verir ya da otomatik vermeyi açar (arka plan görevi dakikada bir denetler). Koşulu sağlamayana yalnızca gerekçeyle istisna yapılır. Kişi/tür/ödül başına tek geçerli belge veritabanı kısıtıyla garanti edilir
- **PDF:** A4 yatay, Türkçe karakterli gömülü yazı tipi (`assets/fonts`, OFL), QR kod. Belge metni ve tasarımı verildiği andaki hâliyle saklanır; şablon ya da ad sonradan değişse de belge değişmez. PDF'i yalnızca sahibi ve organizatör indirir
- **Doğrulama (`/belge`):** giriş gerektirmez; QR kodla ya da numarayla. Numara 55 bit rastgeledir (sıralı değildir) ve son simgesi yazım hatasını yakalar; art arda çok sayıda olmayan numara deneyen adres bir süre engellenir
- **İptal (kabul testi 22):** organizatör gerekçeyle iptal eder; belge doğrulamada "GEÇERSİZ" görünür, sahibi PDF'i indiremez, ad ve gerekçe dışarıya gösterilmez. Gerekirse yeni numarayla yeniden verilir, eskisi geçersiz kalır. Kişi geçmiş belgelerini iptal edilenlerle birlikte görür
- **Demo:** 2025 arşivinde katılım, jüri ve ödül belgeleri (biri iptal edilip yeniden verilmiş); Kış Kampı'nda verilmeyi bekleyen eğitmen belgeleri

## Tamamlanan (Aşama 11) — hesap, sistem ve etkinlik içerikleri

- **Profil ve hesap:** ad, telefon, tanıtım, GitHub/portfolyo düzenleme; açık oturumların listesi ve tek tek / topluca kapatılması (oturum iptali)
- **Kullanıcı yönetimi (sistem yöneticisi):** arama ve süzme, hesabı gerekçeyle pasifleştirme (oturumları anında kapanır) / etkinleştirme, yöneticilik verme-alma (sistemde en az bir etkin yönetici kalır), oturumları kapatma
- **Kişisel verinin silinmesi:** kullanıcı kendi hesabını siler (şifre + "SİL" onayı) ya da yönetici siler: ad, e-posta, telefon, öğrenci no, transkript, başvuru metinleri, paylaşımlar ve yorumlar kaldırılır; takım/oyun/belge kayıtları adsız korunur
- **Veri saklama:** saklama süreleri panelden ayarlanır; günde bir çalışan iş süresi dolan transkript içeriklerini, e-postaları, giriş denemelerini, oturumları ve denetim kayıtlarını siler. Aydınlatma metni süreleri bu ayardan okur
- **Ortak listeler:** fakülte ve bölümler panelden yönetilir (başvurusu olan kayıt silinmez, pasifleştirilir)
- **Denetim kaydı görüntüleyici:** işlem grubuna ve kişiye göre süzme, sayfalama
- **Etkinlik içerikleri:** sponsor (logo, bağlantı, kategori, nakdi/ayni destek) ve SSS yönetimi; etkinlik logosu ve kapak görseli yükleme; etkinlik sayfası bölümlerinin sırası ve görünürlüğü (temanın parçası olarak sürümlenir)
- **Öğrenci durumunun doğrulanması:** OBS entegrasyonu varsayılmaz; organizatör transkripti inceleyip işareti kendisi koyar, işlem kayda geçer
- **Devamsızlık uyarıları:** koşulun altına düşen ya da bir devamsızlık hakkı kalmayan katılımcıya bildirim + e-posta (aynı durum için bir kez)
- **Genel API hız sınırı:** veritabanında atomik sayaç; dosya, dışa aktarım, yükleme uçları ve kullanıcı içeriği üreten işlemler sınırlıdır

## Tamamlanan (Aşama 12) — sponsor, kaynak ve bütçe

- **Bütçe:** gelir/gider kategorileri ve planlanan tutarlar, gerçekleşen kalemler; sponsor nakdi desteği gelir, onaylanan eğitmen hakedişleri ve tamamlanan ikram planları gider olarak **otomatik** yansır (tek kaynaktan hesaplanır)
- **Envanter ve tahsis:** bilgisayar, ekipman ve çalışma alanları; takımlara tahsis stoğu aşamaz (satır kilidiyle, eş zamanlı isteklerde de)
- **Yemek / ikram planı:** kişi sayısı × kişi başı maliyet; planlandı / tamamlandı / iptal
- **Organizatör görevleri:** görev atama (yalnızca etkinliğin organizatörlerine), durum, son tarih, geciken görev takibi, atanan kişiye bildirim
- **Etkinlik maliyet raporu:** CSV, Excel ve PDF

## Tamamlanan (Aşama 13) — arşiv, raporlar ve arayüz

- **Etkinlik arşivi:** `/arsiv` sayfasında ad, tema ve oyun adına göre arama, yıla göre süzme; her etkinlik kendi temasıyla kalıcı sayfasında eğitim programı, takımlar, oyunlar, kazananlar, galeri ve istatistiklerle durur. Genel sorgularda kişisel veri seçilmez
- **Raporlar:** başvuru (durum, fakülte, bölüm, sınıf, kategori, tekrar başvuru, günlük seyir), devam ve eğitim saati, hakediş, takım teslimleri, jüri ilerlemesi, sonuçlar, bütçe ve yıllar arası karşılaştırma; grafik + tablo + süzgeç; her rapor Excel / CSV / PDF
- **Grafikler:** sunucuda çizilen, klavyeyle gezilebilen, her biri tablo karşılığı olan bileşenler; seri renkleri açık ve koyu temada renk körlüğü ayrım denetiminden geçirildi
- **Oyuncu merkezi:** panel ana sayfasında gerçek ilerlemeden hesaplanan görev günlüğü, seviye / XP ve role göre bekleyen işler panosu; bölümlere ayrılmış panel menüsü
- **Ana sayfa:** şeref kürsüsü (açıklanmış son sonuçların ilk üçü), oyun salonu, galeri şeridi, sponsor bandı
- **Durum ekranları:** piksel çizimli 404 ("GAME OVER" + "Continue?" sayacı) ve hata ekranı; sayfa geçişlerinde üstte piksel ilerleme çubuğu
- **Performans:** herkese açık sayfaların sorguları 30–60 sn veri önbelleğinde tutulur (yönetim değişikliğinde hemen düşer); eş zamanlı 10 istekte ana sayfa p95 süresi 21 sn'den 0,9 sn'ye indi (ölçüm: docs/test-raporu.md)
- **Ara katman:** oturum çerezi olmayan panel isteği sayfa işlenmeden 307 ile girişe yönlendirilir; yetkisiz sayfalar gerçek 404 döner

## Testler

| Komut | Kapsam |
| --- | --- |
| `npm test` | 271 birim testi: saf kural modülleri (puanlama, takım oluşturma, yoklama, teslim penceresi, dosya denetimi, jüri hesabı, bildirim, medya, belge, hesap, bütçe, sayfa düzeni, dışa aktarım, görev günlüğü, istemci IP'si) |
| `npm run test:integration` | 294 entegrasyon testi: servis katmanı gerçek PostgreSQL'e karşı (kendi sentetik verisini oluşturur ve temizler) |
| `npm run test:e2e` | 20 uçtan uca test: gerçek tarayıcıda (Edge/Chrome) ziyaretçi, öğrenci, mobil ve organizatör yolculukları — çalışan uygulamaya karşı (`npm run build && npm run start`; farklı adres için `E2E_BASE_URL`) |
| `npm run perf` | Ölçümlü performans testi: eş zamanlı isteklerle p50 / p95 yanıt süreleri |
| `npm run audit:deps` | Bağımlılık güvenlik denetimi |

24 kritik kabul testinin tamamı otomatik testle doğrulanır; hangi testin hangi senaryoyu sınadığı ve son çalıştırmanın sonuçları [docs/test-raporu.md](docs/test-raporu.md) içindedir.

> Yerelde `npx prisma dev` tek bağlantı kabul eder: entegrasyon testlerinden, seed ve yedekleme betiklerinden önce geliştirme sunucusunu durdurun.
> Proje OneDrive klasöründeyse `.next` önbelleği bozulabilir (`EINVAL: readlink`); `.next` klasörünü silip yeniden başlatın.

## Yedekleme

```powershell
npm run db:backup                                   # backups/yedek-<tarih>.json.gz
npm run db:restore -- backups\yedek-....json.gz --verify   # geri yükleme provası (canlı veriye dokunmaz)
npm run db:restore -- backups\yedek-....json.gz            # boş veritabanına geri yükleme
```

Ayrıntı: [docs/yedekleme.md](docs/yedekleme.md). Yüklenen dosyalar (`storage/`) ayrıca yedeklenmelidir.

### Oyun katmanı (arayüz)

- Ana sayfa arka planında oynanabilir "Bug Avcısı" oyunu (canvas, klavye + dokunmatik)
- Başarımlar + XP + seviye, 8-bit ses efektleri (varsayılan kapalı), Konami kodu, canlı durum şeridi
- Yazı tipleri: Russo One (başlık), Rubik (metin), Jersey 15 (piksel etiketler) — projeye gömülüdür (`@fontsource`), derleme ve çalışma sırasında dış sunucuya istek atılmaz
- Tasarım kararlarının dayandığı araştırma: [docs/arastirma-oyun-temali-siteler.md](docs/arastirma-oyun-temali-siteler.md)

## Canlı ortam

Uygulama bir Linux sunucuda (Ubuntu 24.04) Docker Compose ile çalışır: uygulama ve PostgreSQL ayrı kapsayıcılarda,
önlerinde HTTPS sertifikasını kendiliğinden alıp yenileyen Caddy ters vekili vardır. Yüklenen dosyalar ve veritabanı
kalıcı birimlerde tutulur. Kurulum ve güncelleme adımları: [docs/kurulum-ve-deploy.md](docs/kurulum-ve-deploy.md) §7.

- Sağlık denetimi: `/api/health`
- Veritabanı yedeği her gece 03:40'a zamanlanmıştır (14 günlük saklama); ayrıntı: [docs/yedekleme.md](docs/yedekleme.md).
- Demo rol hesapları yukarıdaki tablodadır. Canlı ortamda e-postalar bir Gmail hesabı üzerinden (SMTP) gönderilir;
  sentetik demo hesaplara gönderim yapılmaz. Gerekirse sistem yöneticisi bir hesabın e-postasını
  **Panel → Kullanıcılar** sayfasından elle doğrulanmış sayabilir.
- Uçtan uca testler canlı adrese karşı da çalıştırıldı (`E2E_BASE_URL=https://… npm run test:e2e`): 20 / 20.

## Bilinen sınırlılıklar

- Eş zamanlılık testleri yerelde tek bağlantılı veritabanında çalışır (istekler sıraya girer); gerçek paralel bağlantılarla üretim veritabanında (Neon) tekrar koşulmalıdır.
- Eğitim materyalleri ve takım logosu bağlantı olarak girilir (etkinlik logosu, kapak ve sponsor logoları dosya olarak yüklenir). Masaüstü (indirilen) oyun sürümleri dosya olarak değil indirme bağlantısıyla teslim edilir.
- Yüklenen oyunlar siteyle aynı alan adından, opak kökenli sandbox içinde sunulur; üretimde ek katman olarak ayrı bir alan adından (ör. `oyun.` alt alanı) sunulması önerilir.
- Halk oylamasında kötüye kullanım önlemi hesap tabanlıdır (doğrulanmış üniversite e-postası, hesap başına tek oy, oy değiştirme sınırı); CAPTCHA ya da cihaz parmak izi yoktur.
- Sonuçların ve planlı duyuruların görünürlüğü her okumada yapılan zaman denetimiyle sağlanır (zaman gelmeden veri dönmez); bildirim ve e-posta dağıtımı ise dakikada bir çalışan arka plan görevine bağlıdır, yani en fazla bir dakika gecikebilir.
- Arka plan zamanlayıcısı uzun ömürlü Node sunucusu gerektirir. Sunucusuz barındırmada `DISABLE_BACKGROUND_JOBS=1` ve dış zamanlayıcıdan `/api/cron/tick` çağrısı kurulmalıdır; bu kurulum canlı ortamda henüz denenmedi.
- Belgeler e-imza (nitelikli elektronik imza) taşımaz; geçerlilik, doğrulama sayfasıyla kanıtlanır. İmza alanına yalnızca ad ve unvan basılır.
- Videolar yeniden kodlanmaz (tür ve boyut doğrulanır, olduğu gibi saklanır): üstverisi silinmez, küçük görseli üretilmez. Video yükleme ve oynatma gerçek bir video dosyasıyla tarayıcıda denenmedi; yalnızca servis düzeyinde sınandı.
- Hareketli GIF'ler ilk karesiyle saklanır. Moderasyon insan incelemesine dayanır; otomatik içerik taraması yoktur.
- Canlı duvar yalnızca herkese açık paylaşımları gösterir ve anlık değil, 10 saniyede bir yenilenir.
- Bildirimler anlık (push / WebSocket) değildir; zil dakikada bir yenilenir. E-postalar düz metindir.
- Yüklenen dosyalar için virüs taraması yoktur (tür, yol ve boyut doğrulanır; dosyalar sunucuda çalıştırılmaz).
- Bağımlılık denetimi (`npm audit`) Next.js, Prisma CLI ve Zod'un eski ana sürümlerinde uyarı veriyor; düzeltmeler ana sürüm yükseltmesi gerektirdiği için ertelendi. Etkilenen kod yolları bu projede kullanılmıyor (değerlendirme: docs/test-raporu.md).
- Hesap silme ve saklama işi verilmiş belgelerdeki adı silmez (belge doğrulamanın bütünlüğü için); bu, aydınlatma metninde belirtilir.
- Boş veritabanına gerçek geri yükleme yalnızca yerel ikinci bir veritabanında denendi. Canlıda yedek alındı ve geçici şemaya geri yükleme provası yapıldı; canlı verinin üzerine geri yükleme denenmedi.
- Canlı ortamda e-postalar kişisel bir Gmail hesabının SMTP sunucusundan gönderilir: günlük gönderim sınırı vardır ve projeye ait bir alan adı (SPF/DKIM) yoktur. Canlı adres ücretsiz bir `sslip.io` alt alanıdır.
- CSP, Next.js satır içi betikleri için `'unsafe-inline'` içeriyor (nonce tabanlı CSP'ye geçilebilir).
- Dosyalar sunucu diskinde (`storage/` altında `private`, `media`, `games`; canlıda kalıcı Docker birimi) tutuluyor; birden çok sunucuya ölçeklemek için nesne depolamaya taşınmalı.
