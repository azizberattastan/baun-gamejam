import { describe, expect, it } from "vitest";
import { BUILD_LIMITS, IMAGE_MAX_BYTES, detectImageType, looksLikeZip, planBuild, safePlayPath, unsafePathReason, validateImage } from "@/lib/file-rules";

const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPG = bytes(0xff, 0xd8, 0xff, 0xe0);
const GIF = bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61);
const WEBP = bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50);
const text = (s: string) => new TextEncoder().encode(s);

describe("görsel türü içerikten (imza baytlarından) belirlenir", () => {
  it("PNG, JPEG, GIF ve WebP tanınır", () => {
    expect(detectImageType(PNG)?.ext).toBe("png");
    expect(detectImageType(JPG)?.ext).toBe("jpg");
    expect(detectImageType(GIF)?.ext).toBe("gif");
    expect(detectImageType(WEBP)?.ext).toBe("webp");
  });
  it("19 — görsel gibi adlandırılmış zararlı içerik reddedilir", () => {
    expect(validateImage(text("<script>alert(1)</script>")).ok).toBe(false);
    expect(validateImage(text("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'/>")).ok).toBe(false);
    expect(validateImage(text("MZ\x90\x00 bu aslında bir exe")).ok).toBe(false);
    expect(validateImage(text("%PDF-1.4")).ok).toBe(false);
    expect(validateImage(new Uint8Array(0)).ok).toBe(false);
  });
  it("boyut sınırını aşan görsel reddedilir", () => {
    const big = new Uint8Array(IMAGE_MAX_BYTES + 1);
    big.set(PNG);
    expect(validateImage(big)).toMatchObject({ ok: false, error: expect.stringMatching(/5 MB/) });
  });
  it("geçerli görsel için uzantı sunucuda belirlenir", () => {
    expect(validateImage(JPG)).toMatchObject({ ok: true, type: { ext: "jpg", mime: "image/jpeg" } });
  });
});

describe("unsafePathReason — zip slip koruması", () => {
  it.each(["../../etc/passwd", "oyun/../../x.js", "/etc/passwd", "C:/Windows/x.js", "a\\b.js", "a/./b.js", ".env", "oyun/.git/config", "a\0.js", ""])(
    "%s reddedilir",
    (p) => expect(unsafePathReason(p)).not.toBeNull(),
  );
  it("çok uzun yol reddedilir", () => {
    expect(unsafePathReason("a/".repeat(120) + "x.js")).not.toBeNull();
  });
  it.each(["index.html", "assets/sprites/kahraman 1.png", "Build/oyun.wasm", "ses/müzik-1.ogg", "js/game.min.js"])("%s kabul edilir", (p) =>
    expect(unsafePathReason(p)).toBeNull(),
  );
});

describe("planBuild — HTML5 derlemesi", () => {
  const ok = [
    { name: "index.html", size: 500 },
    { name: "js/game.js", size: 2000 },
    { name: "assets/hero.png", size: 3000 },
  ];
  it("geçerli derlemeyi planlar", () => {
    const plan = planBuild(ok);
    expect(plan).toMatchObject({ ok: true, root: "", totalBytes: 5500 });
    if (plan.ok) expect(plan.files.map((f) => f.path)).toEqual(["index.html", "js/game.js", "assets/hero.png"]);
  });
  it("ortak üst klasörü atar; klasör kayıtlarını ve işletim sistemi artıklarını yok sayar", () => {
    const plan = planBuild([
      { name: "oyun/", size: 0 },
      { name: "oyun/index.html", size: 10 },
      { name: "oyun/js/a.js", size: 10 },
      { name: "__MACOSX/oyun/._index.html", size: 5 },
      { name: "oyun/.DS_Store", size: 5 },
    ]);
    expect(plan).toMatchObject({ ok: true, root: "oyun/" });
    if (plan.ok) expect(plan.files.map((f) => f.path)).toEqual(["index.html", "js/a.js"]);
  });
  it("19 — izinsiz dosya türü içeren derlemenin tamamı reddedilir", () => {
    for (const bad of ["kur.exe", "arka-kapi.php", "calistir.sh", "a.bat", "lib.dll", "uygulama.jar", "betik.py", "uzantisiz"]) {
      const plan = planBuild([...ok, { name: bad, size: 10 }]);
      expect(plan, bad).toMatchObject({ ok: false, error: expect.stringMatching(/İzin verilmeyen dosya türü/) });
    }
  });
  it("dizin dışına çıkan yol içeren derleme reddedilir", () => {
    expect(planBuild([...ok, { name: "../../../kotu.js", size: 10 }])).toMatchObject({ ok: false, error: expect.stringMatching(/Güvenli olmayan/) });
    expect(planBuild([...ok, { name: ".htaccess", size: 10 }]).ok).toBe(false);
  });
  it("kökte index.html yoksa reddedilir", () => {
    expect(planBuild([{ name: "oyun.html", size: 10 }])).toMatchObject({ ok: false, error: expect.stringMatching(/index\.html/) });
    expect(planBuild([{ name: "a/index.html", size: 10 }, { name: "b/x.js", size: 10 }])).toMatchObject({ ok: false, error: expect.stringMatching(/index\.html/) });
  });
  it("zip bombası: açılmış boyut ve dosya sayısı sınırları uygulanır", () => {
    const huge = Array.from({ length: 4 }, (_, i) => ({ name: `veri${i}.data`, size: 50 * 1024 * 1024 }));
    expect(planBuild([{ name: "index.html", size: 10 }, ...huge])).toMatchObject({ ok: false, error: expect.stringMatching(/150 MB/) });
    expect(planBuild([{ name: "index.html", size: 10 }, { name: "tek.data", size: BUILD_LIMITS.fileBytes + 1 }])).toMatchObject({ ok: false, error: expect.stringMatching(/çok büyük/) });
    const many = Array.from({ length: BUILD_LIMITS.files + 1 }, (_, i) => ({ name: `f${i}.js`, size: 1 }));
    expect(planBuild(many)).toMatchObject({ ok: false, error: expect.stringMatching(/en fazla/) });
  });
  it("boş zip ve büyük/küçük harf farkıyla çakışan adlar reddedilir", () => {
    expect(planBuild([]).ok).toBe(false);
    expect(planBuild([{ name: "index.html", size: 1 }, { name: "A.js", size: 1 }, { name: "a.js", size: 1 }]).ok).toBe(false);
  });
});

describe("safePlayPath — oynatma adresi", () => {
  it("geçerli yolu döndürür, URL kodlamasını çözer", () => {
    expect(safePlayPath(["index.html"])).toBe("index.html");
    expect(safePlayPath(["assets", "kahraman%201.png"])).toBe("assets/kahraman 1.png");
  });
  it("kodlanmış dizin dışına çıkma denemelerini reddeder", () => {
    expect(safePlayPath(["..", "..", "private", "x.pdf"])).toBeNull();
    expect(safePlayPath(["%2e%2e", "gizli.js"])).toBeNull();
    expect(safePlayPath(["a%2f..%2f..%2fb.js"])).toBeNull();
    expect(safePlayPath(["a%5cb.js"])).toBeNull();
    expect(safePlayPath(["%E0%A4%A"])).toBeNull();
  });
  it("izinli olmayan uzantıyı sunmaz", () => {
    expect(safePlayPath(["x.exe"])).toBeNull();
    expect(safePlayPath(["klasor"])).toBeNull();
  });
});

describe("looksLikeZip", () => {
  it("zip imzasını tanır", () => {
    expect(looksLikeZip(bytes(0x50, 0x4b, 0x03, 0x04))).toBe(true);
    expect(looksLikeZip(text("bu bir zip değil"))).toBe(false);
  });
});
