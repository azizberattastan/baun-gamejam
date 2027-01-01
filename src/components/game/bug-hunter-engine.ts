/**
 * "Bug Avcısı" — ana sayfa arka planındaki mini oyunun motoru.
 * React'ten bağımsız saf TypeScript: durum + update(dt) + draw(ctx).
 *  - attract: demo modu, gemiyi basit bir yapay zekâ yönetir, can kaybı yok.
 *  - play: oyuncu kontrol eder; aşağı ulaşan veya gemiye çarpan her bug bir can götürür.
 */

export type Mode = "attract" | "play";
export type Colors = { primary: string; accent: string; text: string; font: string };
export type HudState = { score: number; lives: number; over: boolean };
export type GameSfx = "shoot" | "hit" | "explode" | "hurt" | "gameover";

const P = 4; // bir "piksel"in ekran boyutu

// Sprite'lar: "1" ana renk, "2" vurgu rengi, "." boş
const BUG_A = ["..1..1..", "...11...", ".111111.", "11.11.11", ".111111.", "1.1..1.1"];
const BUG_B = ["..1..1..", "...11...", ".111111.", "11.11.11", ".111111.", ".1.11.1."];
const GLITCH_A = [".2....2.", "..2222..", ".222222.", "22.22.22", "22222222", ".2.22.2.", "2......2"];
const GLITCH_B = [".2....2.", "..2222..", ".222222.", "22.22.22", "22222222", "2.2..2.2", ".2....2."];
const SHIP = ["....2.2....", "..1111111..", ".111111111.", "11.1111.211", "1...111.1.1", "11.......11"];

type Rect = { x: number; y: number; c: 1 | 2 };
function compile(rows: string[]): Rect[] {
  const out: Rect[] = [];
  rows.forEach((row, y) => [...row].forEach((ch, x) => ch !== "." && out.push({ x: x * P, y: y * P, c: ch === "2" ? 2 : 1 })));
  return out;
}
const SPRITES = {
  bug: [compile(BUG_A), compile(BUG_B)],
  glitch: [compile(GLITCH_A), compile(GLITCH_B)],
  ship: compile(SHIP),
};

type Bug = { x: number; y: number; vy: number; phase: number; hp: number; kind: 0 | 1; w: number; h: number };
type Bullet = { x: number; y: number };
type Particle = { x: number; y: number; vx: number; vy: number; life: number; c: 1 | 2 };
type Popup = { x: number; y: number; text: string; life: number };

const SHIP_SPEED = 360;
const BULLET_SPEED = 520;

export class BugHunter {
  w = 0;
  h = 0;
  mode: Mode = "attract";
  ship = { x: 0, y: 0, w: SHIP[0].length * P, h: SHIP.length * P };
  input = { left: false, right: false, fire: false };
  /** Dokunmatik/fare hedefi: gemi bu x'e doğru kayar. */
  targetX: number | null = null;
  autoFire = false;

  bugs: Bug[] = [];
  bullets: Bullet[] = [];
  particles: Particle[] = [];
  popups: Popup[] = [];
  score = 0;
  lives = 3;
  over = false;
  time = 0;
  private spawnT = 0;
  private fireT = 0;

  constructor(
    private onHud?: (s: HudState) => void,
    private onSfx?: (name: GameSfx) => void,
  ) {}

  /** Ses yalnızca oyuncu oynarken çalar; demo modu sessizdir. */
  private sfx(name: GameSfx) {
    if (this.mode === "play") this.onSfx?.(name);
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.ship.y = h - this.ship.h - 28;
    if (!this.ship.x) this.ship.x = w / 2 - this.ship.w / 2;
    this.ship.x = Math.min(Math.max(8, this.ship.x), Math.max(8, w - this.ship.w - 8));
  }

  start(mode: Mode, lives = 3) {
    this.mode = mode;
    this.bugs = [];
    this.bullets = [];
    this.popups = [];
    this.score = 0;
    this.lives = lives;
    this.over = false;
    this.time = 0;
    this.spawnT = 0.3;
    this.input = { left: false, right: false, fire: false };
    this.targetX = null;
    this.autoFire = false;
    this.ship.x = this.w / 2 - this.ship.w / 2;
    this.emit();
  }

  private emit() {
    this.onHud?.({ score: this.score, lives: this.lives, over: this.over });
  }

  private explode(x: number, y: number, c: 1 | 2, n = 14) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 60 + Math.random() * 160;
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 0.5 + Math.random() * 0.4, c });
    }
  }

  private spawn() {
    const play = this.mode === "play";
    const glitchChance = play ? Math.min(0.35, 0.1 + this.time * 0.004) : 0.15;
    const kind: 0 | 1 = Math.random() < glitchChance ? 1 : 0;
    const rows = kind ? GLITCH_A : BUG_A;
    const w = rows[0].length * P;
    const h = rows.length * P;
    const base = kind ? 75 + Math.random() * 30 : 40 + Math.random() * 30;
    this.bugs.push({
      x: 12 + Math.random() * Math.max(1, this.w - w - 24),
      y: -h,
      vy: base + (play ? Math.min(90, this.time * 0.8) : 0),
      phase: Math.random() * Math.PI * 2,
      hp: kind ? 2 : 1,
      kind,
      w,
      h,
    });
  }

  update(dt: number) {
    dt = Math.min(dt, 0.05); // sekme geri gelince büyük sıçrama olmasın
    this.time += dt;
    const play = this.mode === "play";
    const s = this.ship;

    // Parçacıklar ve puan yazıları her durumda akar
    for (const p of this.particles) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 220 * dt;
      p.life -= dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.popups) {
      t.y -= 30 * dt;
      t.life -= dt;
    }
    this.popups = this.popups.filter((t) => t.life > 0);
    if (this.over) return;

    // ── Gemi kontrolü ──
    let fire = this.input.fire || this.autoFire;
    if (play) {
      const dir = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
      if (dir) {
        this.targetX = null;
        s.x += dir * SHIP_SPEED * dt;
      } else if (this.targetX !== null) {
        const d = this.targetX - s.x;
        s.x += Math.sign(d) * Math.min(Math.abs(d), SHIP_SPEED * 1.4 * dt);
      }
    } else {
      // Demo yapay zekâsı: en alttaki bug'ın altına git ve ateş et
      const target = this.bugs.filter((b) => b.y < s.y - 40).sort((a, b) => b.y - a.y)[0];
      if (target) {
        const cx = target.x + target.w / 2 - s.w / 2;
        const d = cx - s.x;
        s.x += Math.sign(d) * Math.min(Math.abs(d), SHIP_SPEED * 0.7 * dt);
        fire = Math.abs(d) < 10;
      }
    }
    s.x = Math.min(Math.max(8, s.x), this.w - s.w - 8);

    // ── Ateş ──
    this.fireT -= dt;
    if (fire && this.fireT <= 0) {
      this.bullets.push({ x: s.x + s.w / 2 - 1.5, y: s.y - 6 });
      this.fireT = play ? 0.2 : 0.4;
      this.sfx("shoot");
    }
    for (const b of this.bullets) b.y -= BULLET_SPEED * dt;
    this.bullets = this.bullets.filter((b) => b.y > -12);

    // ── Bug üretimi: oyunda zamanla hızlanır ──
    this.spawnT -= dt;
    const maxBugs = play ? 40 : 7;
    if (this.spawnT <= 0 && this.bugs.length < maxBugs) {
      this.spawn();
      this.spawnT = play ? Math.max(0.32, 1.05 - this.time * 0.012) : 1.3;
    }

    // ── Bug hareketi ve çarpışmalar ──
    let changed = false;
    for (const bug of this.bugs) {
      bug.y += bug.vy * dt;
      bug.x += Math.sin(this.time * 2 + bug.phase) * 24 * dt;
      bug.x = Math.min(Math.max(4, bug.x), this.w - bug.w - 4);

      for (const bl of this.bullets) {
        if (bl.y < 0 || bug.hp <= 0) continue;
        if (bl.x + 3 > bug.x && bl.x < bug.x + bug.w && bl.y < bug.y + bug.h && bl.y + 10 > bug.y) {
          bl.y = -100; // mermi tüketildi
          bug.hp--;
          if (bug.hp <= 0) {
            const pts = bug.kind ? 25 : 10;
            this.explode(bug.x + bug.w / 2, bug.y + bug.h / 2, bug.kind ? 2 : 1);
            this.sfx("explode");
            if (play) {
              this.score += pts;
              this.popups.push({ x: bug.x + bug.w / 2, y: bug.y, text: `+${pts}`, life: 0.8 });
              changed = true;
            }
          } else {
            this.explode(bug.x + bug.w / 2, bug.y + bug.h / 2, 2, 5);
            this.sfx("hit");
          }
        }
      }

      if (play && bug.hp > 0) {
        const hitShip = bug.x < s.x + s.w && bug.x + bug.w > s.x && bug.y + bug.h > s.y && bug.y < s.y + s.h;
        const escaped = bug.y > this.h;
        if (hitShip || escaped) {
          bug.hp = 0;
          this.lives--;
          changed = true;
          this.sfx("hurt");
          this.explode(hitShip ? s.x + s.w / 2 : bug.x + bug.w / 2, hitShip ? s.y : this.h - 6, 2, 18);
        }
      }
    }
    this.bullets = this.bullets.filter((b) => b.y > -12);
    this.bugs = this.bugs.filter((b) => b.hp > 0 && b.y < this.h + 40);

    if (play && this.lives <= 0) {
      this.lives = 0;
      this.over = true;
      this.explode(s.x + s.w / 2, s.y + s.h / 2, 1, 40);
      this.sfx("gameover");
      changed = true;
    }
    if (changed) this.emit();
  }

  draw(ctx: CanvasRenderingContext2D, c: Colors) {
    ctx.clearRect(0, 0, this.w, this.h);
    const color = (k: 1 | 2) => (k === 2 ? c.accent : c.primary);
    const frame = Math.floor(this.time * 4) % 2;

    for (const bug of this.bugs) {
      const spr = (bug.kind ? SPRITES.glitch : SPRITES.bug)[(frame + (bug.phase > Math.PI ? 1 : 0)) % 2];
      for (const r of spr) {
        ctx.fillStyle = color(bug.kind ? 2 : r.c);
        ctx.fillRect(Math.round(bug.x + r.x), Math.round(bug.y + r.y), P, P);
      }
    }

    ctx.fillStyle = c.accent;
    for (const b of this.bullets) ctx.fillRect(Math.round(b.x), Math.round(b.y), 3, 10);

    if (!this.over) {
      for (const r of SPRITES.ship) {
        ctx.fillStyle = color(r.c);
        ctx.fillRect(Math.round(this.ship.x + r.x), Math.round(this.ship.y + r.y), P, P);
      }
    }

    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
      ctx.fillStyle = color(p.c);
      ctx.fillRect(Math.round(p.x), Math.round(p.y), P, P);
    }
    ctx.globalAlpha = 1;

    if (this.popups.length) {
      ctx.font = `10px ${c.font}`;
      ctx.textAlign = "center";
      for (const t of this.popups) {
        ctx.globalAlpha = Math.min(1, t.life * 2);
        ctx.fillStyle = c.text;
        ctx.fillText(t.text, t.x, t.y);
      }
      ctx.globalAlpha = 1;
    }
  }
}
