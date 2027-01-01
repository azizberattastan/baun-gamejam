# Kurulum ve canlıya alma

## 1. Gereksinimler

| Araç | Not |
| --- | --- |
| Node.js 22 | Betikler `process.loadEnvFile` kullanır (Node 20.12+ / 22) |
| PostgreSQL | Bulutta [Neon](https://neon.tech) (ücretsiz) ya da yerelde herhangi bir PostgreSQL; kurulum istemeyen seçenek: `npx prisma dev` |
| npm | Bağımlılıklar `package-lock.json` ile sabitlenmiştir |

## 2. Yerel kurulum

```powershell
npm install
copy .env.example .env      # DATABASE_URL ve SEED_DEMO_PASSWORD değerlerini doldur
npx prisma migrate deploy   # şemayı oluşturur
npm run db:seed             # sentetik demo verisi
npm run dev                 # http://localhost:3000
```

**Veritabanı seçenekleri**

- **Neon / başka bir PostgreSQL:** bağlantı adresini `.env` içindeki `DATABASE_URL` değişkenine yaz.
- **Gömülü yerel veritabanı:** `npx prisma dev` bir PostgreSQL başlatır ve bağlantı adresini yazar. Bu sunucu
  **tek bağlantı** kabul eder: geliştirme sunucusu açıkken seed, migrasyon ya da entegrasyon testi çalıştırma
  (önce `npm run dev` sürecini durdur). `.env.example` içindeki nota göre adresin sonuna bağlantı sınırı eklenir.

**E-posta:** Geliştirmede `SMTP_*` boş bırakılırsa e-postalar `EmailOutbox` tablosuna yazılır ve sunucu konsoluna basılır (üretimde konsola yazılmaz; gönderim başarısız sayılır)
(doğrulama ve sıfırlama bağlantıları dahil); yerelde gerçek posta sunucusu gerekmez.

**Dosyalar:** yüklenen dosyalar proje kökündeki `storage/` klasörüne yazılır (`private/` transkriptler,
`media/` görsel ve videolar, `games/` oyun derlemeleri). Klasör depoya girmez.

> Proje OneDrive gibi eşitlenen bir klasördeyse `.next` önbelleği bozulabilir (`EINVAL: readlink`);
> `.next` klasörünü silip yeniden başlat.

### Sık kullanılan komutlar

| Komut | İş |
| --- | --- |
| `npm run dev` | Geliştirme sunucusu |
| `npm run build` / `npm start` | Üretim derlemesi / üretim sunucusu |
| `npm run typecheck`, `npm run lint` | Tip denetimi, ESLint |
| `npm test` | Birim testleri (veritabanı gerekmez) |
| `npm run test:integration` | Entegrasyon testleri (gerçek veritabanı; kendi sentetik verisini oluşturup siler) |
| `npm run db:deploy` | Bekleyen migrasyonları uygular (`prisma migrate deploy`) |
| `npm run db:seed` | Demo verisi (tekrar çalıştırılabilir; demo etkinliklerini bugüne göre yeniden tarihler) |
| `npm run db:backup`, `npm run db:restore -- <dosya>` | Yedekleme / geri yükleme ([yedekleme.md](yedekleme.md)) |
| `npm run demo:zips` | Sunumda kullanılacak örnek oyun, yalıtım denemesi ve reddedilmesi gereken dosyaları `demo/` altına üretir |

## 3. Ortam değişkenleri

Uygulama açılışta değişkenleri doğrular (`src/lib/env.ts`); eksik ya da hatalı değerde anlaşılır bir hatayla
durur. **Gerçek değerler yalnızca `.env` dosyasında ya da barındırma panelinde tutulur; depoya girmez.**

| Değişken | Zorunlu | Anlamı |
| --- | --- | --- |
| `DATABASE_URL` | Evet | PostgreSQL bağlantı adresi |
| `APP_URL` | Üretimde evet | Uygulamanın dış adresi; e-postalardaki bağlantılar ve QR kodlar bununla üretilir (varsayılan `http://localhost:3000`) |
| `ALLOWED_EMAIL_DOMAINS` | Hayır | Kayıt için kabul edilen e-posta alan adları, virgülle (varsayılan: üniversitenin öğrenci ve personel alan adları) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Üretimde evet | Giden posta sunucusu. `SMTP_HOST` boşsa e-posta gönderilmez: geliştirmede konsola yazılır, üretimde kuyrukta "başarısız" olarak bekler (içerik loglanmaz). Port 465 ise TLS doğrudan kullanılır (varsayılan port 587) |
| `SMTP_FROM` | Hayır | Gönderen adı ve adresi. Gmail gibi sağlayıcılarda adres, giriş yapılan hesapla aynı olmalıdır |
| `TRUSTED_PROXY_HOPS` | Hayır (varsayılan 1) | Uygulamanın önündeki güvenilir vekil sayısı. İstemci IP'si `X-Forwarded-For` başlığının sağdan bu kadarıncı değerinden okunur; 0 ise başlığa güvenilmez |
| `CRON_SECRET` | Yalnızca dış zamanlayıcı kullanılıyorsa | `/api/cron/tick` ucunu koruyan gizli anahtar (en az 24 karakter, rastgele). Tanımlı değilse uç 404 döner |
| `DISABLE_BACKGROUND_JOBS` | Hayır | `1` ise süreç içi zamanlayıcı başlatılmaz (sunucusuz barındırma için) |
| `NODE_ENV` | Barındırma belirler | `development` / `test` / `production`. Üretimde çerez `Secure` olur ve HSTS gönderilir |
| `SEED_DEMO_PASSWORD` | Yalnızca seed için | Demo hesapların şifresi (en az 10 karakter). Uygulama çalışırken kullanılmaz |

## 4. Canlıya alma

### 4.1 Mimari seçim: kalıcı diskli Node sunucusu

Uygulamanın iki özelliği barındırma seçimini belirler:

1. **Dosyalar yerel diske yazılır** (`storage/`). Transkriptler, paylaşılan medya, oyun derlemeleri, logo ve
   kapak görselleri bu klasördedir. Bu yüzden **kalıcı disk** (persistent volume) gerekir.
2. **Zamanlanmış işler süreç içinde çalışır** (dakikada bir). Bu da uzun ömürlü bir Node süreci ister.

Önerilen kurulum: **Neon (PostgreSQL) + kalıcı disk bağlanabilen, `next start` çalıştıran bir Node barındırma**
(kalıcı disk sunan bir uygulama platformu ya da küçük bir sanal sunucu).

> **Sunucusuz (serverless) barındırma sınırlılığı.** İstek başına çalışan ve dosya sistemi geçici olan
> ortamlarda (ör. yalnızca fonksiyon çalıştıran platformlar) `storage/` içine yazılan dosyalar **kalıcı
> olmaz**: yükleme başarılı görünür ama dosya bir sonraki soğuk başlatmada kaybolur. Bu ortamlarda uygulama
> yalnızca dosya yükleme gerektirmeyen bölümleriyle güvenilir çalışır. Tam işlev için ya kalıcı diskli bir
> sunucu kullanılmalı ya da `src/lib/files.ts` bir nesne depolama servisine taşınmalıdır (bu taşıma
> yapılmamıştır; bilinen sınırlılıktır).

### 4.2 Adımlar

1. **Veritabanı (Neon).** Bir proje ve veritabanı oluştur; bağlantı adresini kopyala. Üretim ve test için ayrı
   veritabanı (ya da Neon dalı) kullan.
2. **Kodu sunucuya al** (GitHub deposundan) ve bağımlılıkları kur: `npm ci`.
3. **Ortam değişkenlerini** barındırma panelinde tanımla (§3). `APP_URL` canlı adres (`https://…`) olmalı.
4. **Kalıcı diski** uygulamanın çalışma dizinindeki `storage/` yoluna bağla.
5. **Şemayı uygula:** `npx prisma migrate deploy` (her yayında çalıştırılabilir; yalnızca bekleyen
   migrasyonları uygular, veri silmez).
6. **Derle ve başlat:** `npm run build`, ardından `npm start`.
7. **İlk veri.** Demo için `npm run db:seed` (üç farklı aşamada örnek etkinlik ve demo rol hesaplarını
   oluşturur; `SEED_DEMO_PASSWORD` gerekir). Gerçek kullanımda seed yerine bir sistem yöneticisi hesabı
   oluşturulur.
8. **Doğrula:** giriş, bir dosya yükleme, e-posta gönderimi (`/panel/sablonlar` → gönderim durumu) ve
   zamanlayıcı (planlı bir duyurunun dağıtılması).

### 4.3 HTTPS

TLS barındırma katmanında sonlandırılır. Uygulama üretimde:
`Strict-Transport-Security` başlığını gönderir, oturum çerezini `Secure` işaretler ve e-posta bağlantılarını
`APP_URL` üzerinden `https://` ile üretir. Vekil sunucunun `X-Forwarded-For` ve `X-Forwarded-Host`
başlıklarını kendisinin yazdığından emin ol (hız sınırı ve köken denetimi bu başlıkları kullanır).

### 4.4 Zamanlanmış işler

| Barındırma | Kurulum |
| --- | --- |
| Uzun ömürlü Node süreci | Ek ayar gerekmez: `src/instrumentation.ts` açılışta zamanlayıcıyı başlatır, `runDueJobs` dakikada bir çalışır |
| Sunucusuz / süreç uyutulan ortam | `DISABLE_BACKGROUND_JOBS=1` ver, rastgele bir `CRON_SECRET` tanımla ve bir dış zamanlayıcıdan dakikada bir `GET https://<adres>/api/cron/tick` çağır; başlık: `Authorization: Bearer <CRON_SECRET>` |

İşler: planlı duyuruların dağıtımı, hatırlatmalar, devamsızlık uyarıları, sonuç duyurusu, otomatik belge
verme, süresi dolan davetler, başarısız e-postaların yeniden denenmesi ve (günde bir) saklama süresi dolan
verinin silinmesi. Her adım tekrar çalıştırılabilir; iki kez tetiklenmesi mükerrer bildirim üretmez.

### 4.5 Güncelleme

```powershell
git pull
npm ci
npx prisma migrate deploy
npm run build
# süreci yeniden başlat
```

Yayından önce yedek al ([yedekleme.md](yedekleme.md)).

## 5. Demo rol hesapları (sentetik)

`npm run db:seed` aşağıdaki hesapları oluşturur. **Hepsinin şifresi `.env` içindeki `SEED_DEMO_PASSWORD`
değeridir.**

| Rol | E-posta |
| --- | --- |
| Sistem yöneticisi | `admin@balikesir.edu.tr` |
| Organizatör | `organizator@balikesir.edu.tr`, `organizator2@balikesir.edu.tr` |
| Eğitmen (2025 etkinliğinde aynı zamanda jüri) | `egitmen@balikesir.edu.tr` |
| Yardımcı eğitmen | `yardimci@balikesir.edu.tr` |
| Jüri | `juri@balikesir.edu.tr`, `juri2@balikesir.edu.tr` |
| Öğrenci (başvuru sahibi) | `ogrenci@ogr.balikesir.edu.tr` |

Seed ayrıca sentetik öğrenci hesapları (katılımcılar, başvuru sahipleri) oluşturur.

Örnek etkinlikler: **başvurusu açık** (BAÜN Game Jam 2027), **Game Jam aşamasında** (Kış Oyun Kampı 2026),
**jüri değerlendirmesinde** (Güz Mini Jam 2026), **tamamlanmış ve arşivlenmiş** (BAÜN Game Jam 2025).
Tüm veriler sentetiktir; gerçek öğrenci verisi kullanılmaz.

## 6. Canlıya alma denetim listesi

- [ ] `.env` depoda yok; gizli anahtarlar yalnızca barındırma panelinde
- [ ] `APP_URL` canlı `https://` adresi
- [ ] `SMTP_*` tanımlı (boş bırakılırsa bağlantılar sunucu günlüğüne yazılır)
- [ ] `storage/` kalıcı diske bağlı ve yedekleniyor
- [ ] `npx prisma migrate deploy` hatasız
- [ ] Zamanlayıcı çalışıyor (süreç içi ya da `/api/cron/tick`)
- [ ] Demo hesapların şifresi güçlü ve paylaşılan belgelerde yazmıyor
- [ ] Yedekleme zamanlanmış ve bir geri yükleme provası yapılmış

## 7. Kendi sunucuda Docker ile yayın (canlı ortamın kurulumu)

Canlı ortam bu yöntemle kuruludur: tek bir Linux sunucuda, Docker Compose ile **uygulama** ve **PostgreSQL** iki ayrı
kapsayıcıda çalışır; önlerinde HTTPS sertifikasını kendiliğinden alan bir ters vekil (Caddy) vardır. Yüklenen dosyalar ve
veritabanı kalıcı Docker birimlerinde tutulur, bu yüzden §4'teki "kalıcı disk" şartı karşılanır ve sunucusuz ortamın
yükleme boyutu sınırı yoktur.

```
internet ──HTTPS──> Caddy (80/443) ──"web" ağı──> gamejam-app:3000 ──iç ağ──> db:5432 (dışarıya kapalı)
                                                   │
                                                   ├─ birim: storage  (transkript, medya, oyun derlemeleri)
                                                   └─ birim: backups  (npm run db:backup çıktıları)
```

Dosyalar: `Dockerfile`, `deploy/compose.yml`, `deploy/.env.example`, `deploy/Caddyfile.ornek`.

### Kurulum adımları

```bash
# 1) Depoyu sunucuya al
git clone https://github.com/azizberattastan/baun-gamejam.git /srv/gamejam && cd /srv/gamejam

# 2) Gizli değerleri oluştur (depoya girmez)
cp deploy/.env.example deploy/.env
#    POSTGRES_PASSWORD  → openssl rand -hex 24
#    APP_URL            → sitenin https adresi
#    SEED_DEMO_PASSWORD → demo hesapların şifresi
chmod 600 deploy/.env

# 3) Ters vekilin ağı (yoksa) ve kapsayıcılar
docker network inspect web >/dev/null 2>&1 || docker network create web
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build
#    Uygulama açılırken bekleyen migrasyonları kendisi uygular (prisma migrate deploy).

# 4) Örnek veri ve demo hesaplar (bir kez)
docker compose -f deploy/compose.yml --env-file deploy/.env exec app npm run db:seed

# 5) Caddy'ye site bloğunu ekle (deploy/Caddyfile.ornek) ve yeniden yükle
docker exec caddy caddy validate --config /etc/caddy/Caddyfile && docker exec caddy caddy reload --config /etc/caddy/Caddyfile
```

### Güncelleme, yedek ve geri dönüş

```bash
cd /srv/gamejam && git pull
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build      # yeni sürüm
docker compose -f deploy/compose.yml --env-file deploy/.env exec app npm run db:backup   # yedek (backups birimine)
docker compose -f deploy/compose.yml --env-file deploy/.env logs -f app       # günlükler
git checkout <önceki-commit> && docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build   # geri dönüş
```

### E-posta (SMTP) kurulumu

SMTP bilgileri depoda tutulmaz; sunucuda etkileşimli bir betikle girilir:

```bash
ssh -t -p 2222 root@<sunucu> "bash /srv/gamejam/deploy/smtp-kur.sh"
```

Betik sunucu, port, kullanıcı adı, şifre ve gönderen adını sorar (şifre ekranda görünmez, komut satırına ve kabuk
geçmişine yazılmaz). Önce SMTP sunucusuna giriş dener; giriş başarısızsa hiçbir şeyi değiştirmez. Başarılıysa
`deploy/.env` içindeki `SMTP_*` satırlarını yazar (izin 600), uygulamayı yeni ayarla yeniden başlatır, sağlık
denetimini bekler ve istenirse verilen adrese bir deneme iletisi gönderir.

Gmail için: hesapta 2 adımlı doğrulama açılır, Google Hesabı → Güvenlik → **Uygulama şifreleri** bölümünden 16 harfli
bir şifre üretilir; sunucu `smtp.gmail.com`, port `587`, kullanıcı adı Gmail adresidir. Normal hesap şifresi çalışmaz.

**Demo hesaplar e-posta almaz.** Örnek (seed) hesapların adresleri üniversitenin alan adındadır ama uydurmadır.
Gerçek SMTP açıkken bu adreslere ileti göndermek, var olmayan ya da başkasına ait posta kutularına yazmak olurdu.
Bu yüzden seed ile gelen hesaplar `User.isDemo` ile işaretlidir ve kuyruk bu alıcılara SMTP çağrısı yapmaz:
ileti "Gönderilmedi" (`SKIPPED`) durumuna alınır, yeniden denenmez (`deliver`, `isDemoRecipient` —
`src/lib/email.ts`). Gerçek kayıt olan kullanıcılar ve kayıtlı olmayan adresler bundan etkilenmez.

### Güvenlik notları

- Veritabanı portu dışarıya yayınlanmaz; yalnızca uygulama kapsayıcısı iç ağdan ulaşır. Uygulamanın portu da
  yayınlanmaz, dışarıdan yalnızca Caddy üzerinden (HTTPS) erişilir.
- Uygulama kapsayıcıda yetkisiz kullanıcıyla (`node`) ve `no-new-privileges` ile çalışır; bellek sınırı vardır
  (aynı sunucudaki diğer uygulamaları etkilememesi için).
- Gizli değerler yalnızca sunucudaki `deploy/.env` dosyasındadır (izin 600); imaja ve depoya girmez.
- Önde tek vekil olduğundan `TRUSTED_PROXY_HOPS=1`: istemci IP'si Caddy'nin yazdığı değerden okunur.
- Zamanlanmış işler (duyuru, hatırlatma, belge, veri saklama) uzun ömürlü kapsayıcı sürecinde dakikada bir çalışır;
  dış zamanlayıcı gerekmez.
- SMTP tanımlanana kadar e-postalar gönderilmez (kuyrukta "başarısız" bekler, içerik loglanmaz). Bu sırada yeni
  kayıt olan kullanıcının e-postasını sistem yöneticisi **Kullanıcılar** sayfasından elle doğrulanmış sayabilir.
