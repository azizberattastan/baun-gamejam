/**
 * 8-bit ses efektleri — ses dosyası yok, hepsi Web Audio ile üretilir.
 * Varsayılan olarak KAPALI; kullanıcı ses düğmesiyle açar (tarayıcılar da
 * kullanıcı etkileşimi olmadan ses çalmaya izin vermez).
 */

export type Sfx = "click" | "coin" | "start" | "shoot" | "hit" | "explode" | "hurt" | "gameover" | "achievement" | "cheat";

let ctx: AudioContext | null = null;
let enabled = false;

export function setSfxEnabled(v: boolean) {
  enabled = v;
  if (v) audio()?.resume().catch(() => {});
}

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  return ctx;
}

type Wave = "square" | "triangle" | "sawtooth";

/** Tek nota: frekans (isteğe bağlı kayma), başlangıç gecikmesi, süre. */
function tone(ac: AudioContext, freq: number, at: number, dur: number, opts: { wave?: Wave; vol?: number; to?: number } = {}) {
  const t = ac.currentTime + at;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = opts.wave ?? "square";
  osc.frequency.setValueAtTime(freq, t);
  if (opts.to) osc.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  gain.gain.setValueAtTime(opts.vol ?? 0.045, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

/** Patlama için kısa gürültü. */
function noise(ac: AudioContext, at: number, dur: number, vol = 0.06) {
  const t = ac.currentTime + at;
  const buf = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = ac.createBufferSource();
  const gain = ac.createGain();
  src.buffer = buf;
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(gain).connect(ac.destination);
  src.start(t);
}

const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5;

export function playSfx(name: Sfx) {
  if (!enabled) return;
  const ac = audio();
  if (!ac || ac.state !== "running") return;
  switch (name) {
    case "click":
      return tone(ac, 660, 0, 0.05, { vol: 0.03 });
    case "coin":
      tone(ac, 988, 0, 0.07);
      return tone(ac, 1319, 0.07, 0.22);
    case "start":
      return [C5, E5, G5, C6].forEach((f, i) => tone(ac, f, i * 0.08, 0.12));
    case "shoot":
      return tone(ac, 880, 0, 0.09, { to: 220, vol: 0.025 });
    case "hit":
      return tone(ac, 320, 0, 0.06, { wave: "triangle", vol: 0.06 });
    case "explode":
      noise(ac, 0, 0.18);
      return tone(ac, 180, 0, 0.16, { to: 50, wave: "sawtooth", vol: 0.04 });
    case "hurt":
      noise(ac, 0, 0.25, 0.08);
      return tone(ac, 220, 0, 0.3, { to: 60, wave: "sawtooth", vol: 0.06 });
    case "gameover":
      return [G5, E5, C5, 392, 261.6].forEach((f, i) => tone(ac, f, i * 0.16, 0.22, { wave: "triangle", vol: 0.07 }));
    case "achievement":
      return [E5, G5, C6, E6].forEach((f, i) => tone(ac, f, i * 0.07, i === 3 ? 0.35 : 0.1));
    case "cheat":
      return [C5, E5, G5, C6, G5, C6, E6].forEach((f, i) => tone(ac, f, i * 0.06, 0.1, { wave: "sawtooth", vol: 0.035 }));
  }
}
