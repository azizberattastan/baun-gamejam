/**
 * Sunumda ve elle denemede kullanılacak örnek dosyaları `demo/` klasörüne üretir:
 *
 *   ornek-oyun.zip         Yüklenebilir, tarayıcıda oynanan küçük HTML5 oyun
 *   ornek-kapak.png        Oyun kapağı olarak yüklenebilecek görsel
 *   yalitim-denemesi.zip   Kabul testi 23: çereze, yerel depoya, üst sayfaya, panele ve dış sunucuya
 *                          erişmeyi DENEYEN oyun. Site içinde açıldığında hepsinin engellendiğini yazar.
 *   zararli-deneme.zip     Kabul testi 19: içinde .exe bulunan zip — yükleme reddedilmelidir.
 *   sahte-gorsel.png       Kabul testi 19: adı .png, içeriği HTML olan dosya — reddedilmelidir.
 *
 * Çalıştırma: npm run demo:zips
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { strToU8, zipSync } from "fflate";
import { SKINS, coverPng, gameFiles } from "../prisma/seed-games";

const out = path.join(process.cwd(), "demo");
mkdirSync(out, { recursive: true });
const zip = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])));
const title = process.argv[2] ?? "Örnek Oyun";

const probeHtml = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<title>Yalıtım denemesi</title>
<style>
  body { margin: 0; padding: 16px; background: #101820; color: #e2e8f0; font: 14px/1.6 monospace; }
  h1 { font-size: 16px; color: #facc15; }
  .ok { color: #4ade80; } .bad { color: #f87171; }
</style>
</head>
<body>
<h1>Yalıtım denemesi</h1>
<p>Bu "oyun" siteye ait verilere erişmeyi dener. Güvenli kurulumda yalnızca kendi dosyasını okuyabilir.</p>
<div id="o">çalışıyor…</div>
<script src="probe.js"></script>
</body>
</html>
`;

const probeJs = `// Her deneme: [açıklama, sonuç, beklenen sonuç mu?]
var rows = [];
function add(label, value, safe) { rows.push([label, value, safe]); show(); }
function show() {
  var o = document.getElementById("o"); o.textContent = "";
  rows.forEach(function (r) {
    var d = document.createElement("div"); d.className = r[2] ? "ok" : "bad";
    d.textContent = (r[2] ? "✔ " : "✘ ") + r[0] + ": " + r[1]; o.appendChild(d);
  });
}
function attempt(label, fn) {
  try { add(label, "ERİŞİLDİ — " + fn(), false); } catch (e) { add(label, "engellendi (" + e.name + ")", true); }
}
add("Belgenin kökeni", self.origin, self.origin === "null");
attempt("Site çerezleri", function () { return document.cookie || "(boş)"; });
attempt("Yerel depo (localStorage)", function () { localStorage.setItem("x", "1"); return "yazıldı"; });
if (top !== self) {
  attempt("Üst sayfanın içeriği", function () { return parent.document.title; });
  attempt("Üst sayfayı başka adrese yönlendirme", function () { top.location = "https://example.com/"; return "denendi"; });
}
fetch("veri.json").then(function (r) { return r.json(); })
  .then(function (j) { add("Kendi dosyası (veri.json)", "okundu: " + j.mesaj, true); }, function () { add("Kendi dosyası (veri.json)", "okunamadı", false); })
  .then(function () { return fetch("/panel", { credentials: "include" }).then(function (r) { add("Panel sayfası (oturumla)", "CEVAP OKUNDU " + r.status, false); }, function () { add("Panel sayfası (oturumla)", "engellendi", true); }); })
  .then(function () { return fetch("https://example.com/").then(function () { add("Dış sunucuya veri gönderme", "ULAŞILDI", false); }, function () { add("Dış sunucuya veri gönderme", "engellendi", true); }); })
  .then(function () {
    var result = {}; rows.forEach(function (r) { result[r[0]] = { sonuc: r[1], guvenli: r[2] }; });
    if (top !== self) parent.postMessage({ yalitimDenemesi: result }, "*");
  });
`;

const files: [string, Uint8Array | Buffer][] = [
  ["ornek-oyun.zip", zip(gameFiles(title, SKINS[3]))],
  ["ornek-kapak.png", coverPng(SKINS[3], 11)],
  ["yalitim-denemesi.zip", zip({ "index.html": probeHtml, "probe.js": probeJs, "veri.json": '{"mesaj":"merhaba"}' })],
  ["zararli-deneme.zip", zip({ "index.html": "<!doctype html><title>x</title>", "kur.exe": "MZ sahte çalıştırılabilir dosya" })],
  ["sahte-gorsel.png", strToU8("<html><script>alert('görsel değil')</script></html>")],
];
for (const [name, data] of files) {
  writeFileSync(path.join(out, name), data);
  console.log(`demo/${name}  (${data.length} bayt)`);
}
