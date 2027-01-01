# Yedekleme ve geri yükleme

Yedeklenecek iki şey vardır ve **ikisi birlikte** bir bütündür:

| Ne | Nerede | Yedekleme yolu |
| --- | --- | --- |
| Veritabanı (tüm kayıtlar) | PostgreSQL | `npm run db:backup` ya da `pg_dump`; ayrıca Neon'un zaman noktasına geri dönüşü |
| Yüklenen dosyalar | `storage/private/` (transkriptler), `storage/media/` (fotoğraf, video, logo, kapak), `storage/games/` (oyun derlemeleri) | Klasörün kopyası / disk anlık görüntüsü |

Veritabanı dosyaların yalnızca **kaydını** tutar (`StoredFile.storedName`, boyut, özet); içerik disktedir.
Veritabanı geri yüklenip `storage/` geri yüklenmezse kayıtlar durur ama dosyalar açılmaz.

> **Yedekler kişisel veri içerir** (ad, e-posta, öğrenci numarası, telefon, başvuru metinleri, parola özetleri,
> ücretler; `storage/private/` içinde transkriptler). Yedekleri şifreli ve erişimi kısıtlı bir yerde sakla,
> depoya ekleme (`/backups/` ve `/storage/` `.gitignore` içindedir), saklama süresi dolan yedekleri sil.
> Bir kullanıcının verisi silindikten (anonimleştirildikten) sonra alınmış yedekler o veriyi içermez; daha
> eski yedekler içerir — eski yedeklerin tutulma süresi veri saklama politikasıyla uyumlu olmalıdır.

## 1. Uygulama betikleri

### 1.1 Yedek alma

```powershell
npm run db:backup                 # backups/yedek-<tarih>.json.gz
npm run db:backup -- D:\yedekler  # başka bir klasöre
```

`scripts/backup.ts`:

- Bütün tabloları **tek bir işlem içinde** (yinelenebilir okuma) okur; yedek tutarlı bir anlık görüntüdür.
- Tek bir sıkıştırılmış JSON dosyası yazar: `backups/yedek-<YYYY-AA-GG-SS-DD-SS>.json.gz`. Dosya adı
  çakışırsa üzerine yazmaz.
- Dosyanın içinde üst bilgi vardır: oluşturulma zamanı, uygulanmış migrasyonların listesi ve tablo başına
  satır sayıları. Çıktıda tablo sayısı, toplam satır, boyut, son migrasyon ve içerik özeti yazdırılır.
- `storage/` klasörünü **kapsamaz**; betik bunu her çalıştığında hatırlatır.

### 1.2 Geri yükleme

```powershell
npm run db:restore -- backups\yedek-2027-02-18-03-00-00.json.gz            # boş veritabanına
npm run db:restore -- backups\yedek-2027-02-18-03-00-00.json.gz --verify   # prova (canlı veriye dokunmaz)
npm run db:restore -- backups\yedek-2027-02-18-03-00-00.json.gz --force    # MEVCUT VERİYİ SİLEREK
```

`scripts/restore.ts`:

| Kullanım | Davranış |
| --- | --- |
| Seçenek yok | Migrasyonları uygulanmış **boş** veritabanına yükler. Veritabanında tek bir satır bile varsa durur ve hiçbir şey yazmaz. |
| `--verify` | **Geri yükleme provası.** Yedeği geçici bir şemaya yükler, her tablo için satır sayısını ve içerik özetini yedekle karşılaştırır, sonra geçici şemayı siler. Canlı tablolara dokunmaz. |
| `--force` | Önce tüm tabloları boşaltır, sonra yükler. **Mevcut veri silinir**; yalnızca bilinçli olarak kullanılmalıdır. |

- Yükleme **tek bir işlem içinde** yapılır: herhangi bir hata olursa hiçbir satır yazılmaz.
- Tablolar yabancı anahtar sırasına göre yüklenir; döngüsel bağlar (ör. etkinlik ↔ etkin tema) için boş
  olabilen yabancı anahtarlar ikinci geçişte doldurulur.
- Yedeğin migrasyon listesi hedef veritabanınınkiyle aynı değilse uyarı verir.
- Yükleme sonunda her tablonun satır sayısı yedekle karşılaştırılır.

### 1.3 Sıfırdan geri dönüş adımları

1. Yeni, boş bir PostgreSQL veritabanı oluştur; `DATABASE_URL` değişkenini ona çevir.
2. Şemayı kur: `npx prisma migrate deploy`.
3. Veriyi yükle: `npm run db:restore -- <yedek dosyası>`.
4. Aynı tarihli `storage/` kopyasını yerine koy.
5. Uygulamayı başlat; §4'teki denetimleri yap.

## 2. PostgreSQL araçlarıyla (`pg_dump` / `pg_restore`)

Büyük veritabanlarında ya da uygulama betiklerinden bağımsız bir yedek istendiğinde:

```powershell
pg_dump --format=custom --no-owner --file=yedek.dump "<DATABASE_URL>"
pg_restore --clean --if-exists --no-owner --dbname="<HEDEF_DATABASE_URL>" yedek.dump
```

- `--format=custom` sıkıştırılmış ve seçmeli geri yüklenebilir bir dosya üretir.
- `pg_restore` şemayı da geri yükler; ayrıca `prisma migrate deploy` çalıştırmak gerekmez (migrasyon geçmişi
  tablosu `_prisma_migrations` yedeğin içindedir).
- Bağlantı adresini komut geçmişine yazmamak için ortam değişkeninden okutulabilir.

## 3. Neon: zaman noktasına geri dönüş

Neon, veritabanının geçmişini belirli bir süre saklar (süre plana bağlıdır) ve geçmişteki bir ana **dal
(branch)** açmaya ya da ana dalı o ana geri almaya izin verir. Bu, yanlışlıkla silinen ya da bozulan veri için
en hızlı yoldur:

1. Neon konsolunda sorunun oluşmasından hemen önceki zamanı seçerek yeni bir dal oluştur.
2. Dalın bağlantı adresiyle veriyi incele; doğruysa uygulamanın `DATABASE_URL` değerini bu dala çevir ya da
   ana dalı o zamana geri al.
3. O andan sonra yüklenen dosyalar `storage/` içinde kalır ama kayıtları olmaz; tersine, o andan sonra
   silinen dosyaların kayıtları geri gelir ama içerikleri diskte yoktur. Bu yüzden `storage/` de yakın tarihli
   bir kopyadan eşitlenmelidir.

Bu özellik bir yedekleme stratejisinin **yerine geçmez**: saklama süresi sınırlıdır ve sağlayıcıya bağımlıdır.
Düzenli `db:backup` / `pg_dump` yedekleri ayrıca alınmalıdır.

## 4. `storage/` klasörünün yedeklenmesi

- Veritabanı yedeğiyle **aynı zamanda** alınmalıdır (önce veritabanı, hemen ardından klasör).
- Klasör yalnızca ekleme ağırlıklıdır: dosya adları rastgeledir ve içerik değişmez; artımlı kopyalama
  (yalnızca yeni dosyalar) verimlidir.
- Barındırma kalıcı disk anlık görüntüsü sunuyorsa günlük anlık görüntü yeterlidir.
- Geri yüklemede dizin yapısı korunmalıdır (`private/`, `media/`, `games/<sürüm kimliği>/…`).
- Saklama süresi dolan transkriptlerin içeriği uygulama tarafından diskten silinir (`runRetention`); eski
  `storage/` yedekleri bu dosyaları hâlâ içerir ve aynı süre sonunda silinmelidir.

## 5. Önerilen düzen

| Sıklık | İş | Saklama |
| --- | --- | --- |
| Günlük | `npm run db:backup` + `storage/` artımlı kopya | 14 gün |
| Haftalık | `pg_dump` (tam) + `storage/` tam kopya, farklı bir konuma | 8 hafta |
| Etkinlik arşivlenince | Tam yedek | Veri saklama politikasındaki süre kadar |
| Her sürüm yayınından önce | `npm run db:backup` | Bir sonraki sürüme kadar |
| Ayda bir | **Geri yükleme provası** (aşağıda) | — |

Süreler öneridir; kurumun veri saklama kurallarına göre ayarlanmalıdır. Uygulamanın kendi saklama süreleri
`/panel/sistem?sekme=saklama` ekranından yönetilir.

## 6. Geri yükleme provası

Geri yüklenemeyen yedek, yedek değildir. Prova iki düzeyde yapılır:

**Hızlı prova (canlı veritabanında, veriye dokunmadan):**

```powershell
npm run db:restore -- backups\<son yedek>.json.gz --verify
```

Her tablo için ✓ ve "Prova başarılı" çıktısı beklenir.

**Tam prova (ayrı bir veritabanında):**

1. Boş bir test veritabanı aç (Neon'da ayrı bir dal ya da yerel PostgreSQL) ve `DATABASE_URL` değerini
   geçici olarak ona çevir.
2. `npx prisma migrate deploy`
3. `npm run db:restore -- <yedek>`
4. `storage/` kopyasını geçici bir klasöre açıp uygulamayı o klasörle başlat.
5. Denetle: demo hesapla giriş yapılabiliyor mu; bir etkinlik sayfası, bir oyun sayfası (oynatma dahil), bir
   transkript, bir belge PDF'i ve bir galeri görseli açılıyor mu; tablo satır sayıları yedeğin üst bilgisiyle
   aynı mı.
6. Provanın tarihini ve sonucunu kayda geç; test veritabanını ve geçici kopyaları sil (kişisel veri içerir).

## 7. Yedeklerle ilgili bilinen sınırlılıklar

- `db:backup` çıktısı JSON'dur ve belleğe sığacak boyuttaki veritabanları için tasarlanmıştır; çok büyük
  veritabanlarında `pg_dump` tercih edilmelidir.
- Betikler yedeği şifrelemez; şifreleme saklandığı ortamda (şifreli disk, parola korumalı arşiv) sağlanmalıdır.
- Otomatik zamanlama uygulamanın içinde yoktur; barındırma ortamının zamanlayıcısıyla kurulmalıdır.
- Canlı ortamda uçtan uca geri yükleme provası henüz yapılmamıştır.

## Canlı ortamda (Docker)

Canlı sunucuda betikler uygulama kapsayıcısının içinden çalıştırılır; yedekler kalıcı `backups` birimine yazılır:

```bash
cd /srv/gamejam
docker compose -f deploy/compose.yml --env-file deploy/.env exec app npm run db:backup
docker compose -f deploy/compose.yml --env-file deploy/.env exec app sh -c 'ls -la backups'
docker compose -f deploy/compose.yml --env-file deploy/.env exec app npm run db:restore -- backups/<dosya> --verify
```

Sunucudaki `/etc/cron.d/gamejam-yedek` her gece 03:40'ta yedek alacak ve 14 günden eski yedekleri silecek şekilde
ayarlıdır; çıktısı `/var/log/gamejam-yedek.log` dosyasına yazılır. Yüklenen dosyalar `storage` birimindedir
(`docker volume inspect gamejam_storage`) ve veritabanı yedeğine dahil değildir; ayrıca kopyalanmalıdır.
