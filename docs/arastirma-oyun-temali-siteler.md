# Araştırma: oyun temalı siteler ve game jam platformları

Tarih: Aralık 2026. Amaç: benzer sitelerden öğrenip tasarım kararlarını gerekçelendirmek.

> Not: ldjam.com, itch.io, js13kgames.com ve globalgamejam.org araştırma sırasında doğrudan açılamadı
> (bağlantı sıfırlandı). Bu dört site için bilgiler arama sonuçlarından ve ikincil kaynaklardan derlendi;
> Awwwards sayfaları ve makaleler doğrudan okundu.

## Game jam platformlarından çıkarılanlar

| Kaynak | Ne yapıyor | Bizde karşılığı |
| --- | --- | --- |
| Ludum Dare | Etkinlik sitesi tema seçimi, gönderim ve oylamayı tek yerde toplar; oyunlar 8 kategoride puanlanır (Genel, Grafik, Ses, Eğlence, Mizah, Atmosfer, Tema, Yenilik) | Jüri modülünde dinamik kriterler (aşama 13) |
| Ludum Dare | Başkalarını oylayan, kendi oyununa daha çok oy alır ("coolness") | Halkın favorisi oylamasında katılımı teşvik fikri |
| Ludum Dare | Sonuç günü sönük kaldığı için ilk 10 geri sayımla açıklandı | Sonuç sayfasında sıralı açıklama (aşama 13) |
| itch.io jam | Başlangıç/bitiş tarihleri gönderimi kilitler; oylama jüriye özel veya herkese açık olabilir; herkese açık oylama kötüye kullanıma açık | Teslim kilidi ve oy kötüye kullanım engeli (aşama 12–13) |
| itch.io jam | Oylama sürerken yalnızca kaç kişinin oyladığı görünür, sonuç görünmez | Sonuçların planlanan zamanda açıklanması |
| Global Game Jam | Tema, açılış anında topluca açıklanır | Tema `themeRevealAt` gelene kadar hiçbir sorguda dönmez (yapıldı) |
| Genel | "Şu an ne oluyor" bilgisi her sayfada görünür | Menünün altındaki canlı durum şeridi (yapıldı) |

## Ödüllü oyun temalı sitelerden çıkarılanlar

| Kaynak | Teknik | Durum |
| --- | --- | --- |
| MiAO World (Awwwards) | Piksel font, glitch, sınırlı renk paleti | Piksel etiketler + iki renkli tema (yapıldı) |
| DEGACSID (Awwwards) | "Sinyal yok" 404 sayfası, karakter seçimi, arcade form | "GAME OVER" 404, programcı/tasarımcı "karakter sınıfı" seçimi (yapıldı) |
| PUMA RS-0 Play | Arcade tipografi + doku | CRT tarama çizgileri (yapıldı) |
| Webflow: gamification | Puan, rozet, seviye, ilerleme çubuğu | Başarımlar + XP + seviye, başvuru formunda XP çubuğu (yapıldı) |
| Smashing: oyunlardan dersler | Anlatma, yaptırarak öğret; özel imleci az kullan; ikonlara yazı ekle | Oyun içi kısa talimat; özel imleç kullanılmadı |
| "Game feel" yazıları | Ses, parçacık, anında geri bildirim; ama abartma | 8-bit ses (varsayılan kapalı), patlama parçacıkları, basılan butonlar |

## Bu araştırmayla eklenenler

1. **Başarım / XP sistemi** — 12 başarım (2'si gizli), 4 seviye, kupa paneli, bildirimler.
2. **8-bit ses efektleri** — Web Audio ile üretilir, ses dosyası yok; varsayılan kapalı.
3. **Konami kodu** (↑↑↓↓←→←→BA) ve mobil karşılığı (alt bilgideki "Insert coin" yazısına 5 kez bas): renk döngüsü + oyunda 30 can.
4. **Canlı durum şeridi** — öne çıkan etkinliğin aşaması ve sıradaki önemli ana kalan süre.

## Bilinçli olarak yapılmayanlar

- **Açılış ("insert coin") ekranı:** içeriğe erişimi geciktirir.
- **Özel imleç:** kullanılabilirliği düşürür.
- **Otomatik çalan ses/müzik:** tarayıcılar engeller, kullanıcıyı rahatsız eder.
- **Başarımlara bağlı içerik kilidi:** gerekli bilgi asla oyunlaştırmanın arkasına saklanmaz.

## Erişilebilirlik kuralları

- Oyun katmanı tamamen isteğe bağlıdır; hiçbir iş kuralı veya yetki buna bağlı değildir (veri yalnızca tarayıcıda, `localStorage`).
- Bildirimler `role="status"` ile ekran okuyucuya duyurulur, kapatılabilir ve 5 saniyede kaybolur.
- "Hareketi azalt" tercihinde demo animasyonu ve renk döngüsü durur.
- Klavyeyle yapılan her şeyin dokunmatik karşılığı vardır.

## Kaynaklar

- https://www.awwwards.com/sites/miao-world
- https://www.awwwards.com/sites/degacsid
- https://www.awwwards.com/inspiration/retro-arcade-inspired-animation
- https://www.awwwards.com/websites/games-entertainment/
- https://webflow.com/blog/gamification
- https://www.smashingmagazine.com/2011/07/what-web-designers-can-learn-from-video-games/
- https://itch.io/docs/creators/game-jams
- https://en.wikipedia.org/wiki/Ludum_Dare
- https://habr.com/en/articles/806649/
- https://www.superjumpmagazine.com/playing-and-rating-game-jam-games/
- https://arxiv.org/pdf/2011.09201 (oyun hissi üzerine akademik derleme)
