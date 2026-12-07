// Küçük matematik yardımcıları: sabit tohumlu rastgele, gürültü, yaylar.

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** İki açı arasındaki en kısa fark (b - a), [-π, π]. */
export const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Sabit tohumlu rastgele sayı üreteci (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Değer gürültüsü (2B), arazi tepeleri için yeterli ve ucuz.
function hash2(x: number, y: number) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v) * 2 - 1;
}
/** Katmanlı gürültü, yaklaşık [-1, 1]. */
export function fbm(x: number, y: number, oct = 3) {
  let s = 0, amp = 1, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    s += noise2(x * f, y * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return s / norm;
}

/**
 * Kritik sönümlü yay (aşmadan hedefe yaklaşır). Kamera için: ani sıçrama yok.
 * omega büyüdükçe daha çabuk yetişir.
 */
export class Spring {
  v = 0;
  constructor(public x = 0, public omega = 4) {}
  step(target: number, dt: number) {
    const w = this.omega;
    const x = this.x - target;
    const exp = Math.exp(-w * dt);
    const tmp = (this.v + w * x) * dt;
    this.v = (this.v - w * tmp) * exp;
    this.x = target + (x + tmp) * exp;
    return this.x;
  }
  /** Açı hedefi: en kısa yönden döner. */
  stepAngle(target: number, dt: number) {
    const t = this.x + angDiff(this.x, target);
    return this.step(t, dt);
  }
  snap(x: number) {
    this.x = x;
    this.v = 0;
  }
}

export const fmtTime = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
};
