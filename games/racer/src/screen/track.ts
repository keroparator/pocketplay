// Pist sistemi: kapalı Catmull-Rom merkez çizgisi, her metrede örneklenir.
// Fizik pist koordinatlarında çalışır: s = pist boyunca mesafe (m), d = sağa yanal sapma (m).
import * as THREE from 'three';
import type { TrackInfo } from '../protocol';
import { clamp, smoothstep } from './util';
import type { Biome } from './env/biome';

/** Özellik konumu: kontrol noktası indeksi (`at`) + metre kayması (`off`). */
export type Feature =
  /** Atlama rampası: `len` boyunca yükselir, sonunda ani düşüş (dudak). */
  | { kind: 'ramp'; at: number; off?: number; len?: number; h?: number }
  /** Boşluk (dere/yarık): önünde rampa vardır; yeterli hızla atlanmazsa düşülür. */
  | { kind: 'gap'; at: number; off?: number; len?: number; h?: number; water?: boolean }
  /** Köprü: yol devam eder, altından dere geçer (görsel). */
  | { kind: 'bridge'; at: number; off?: number; len?: number }
  /** Hız şeridi: üstünden geçen kısa turbo alır. */
  | { kind: 'boost'; at: number; off?: number; d?: number; len?: number }
  /** Eşya kutusu sırası. */
  | { kind: 'items'; at: number; off?: number };

export interface TerrainNear {
  /** Pist merkezine yatay uzaklık (m). */
  dist: number;
  /** En yakın pist noktası. */
  s: number;
  /** Pistin o noktadaki taban yüksekliği. */
  baseY: number;
}

/** Pistin görsel teması (biyom): env/biome.ts. Eski adıyla da kullanılır. */
export type Env = Biome;

/** Pistin `decorate` işlevine verilen yardımcılar. */
export interface DecorCtx {
  /** Önbellekli arazi yüksekliği (terrainH'den hızlı). */
  groundAt(x: number, z: number): number;
}

export interface TrackDef {
  info: TrackInfo;
  /** [x, z, y] kontrol noktaları, saat yönünde (yukarıdan bakınca). */
  points: [number, number, number][];
  halfWidth: number;
  features: Feature[];
  env: Env;
  /** Pistten uzak arazinin doğal yüksekliği. */
  terrain(x: number, z: number, near: TerrainNear, track: Track): number;
  /** Arazi tepe rengi (r,g,b 0..1) — yükseklik ve eğime göre. */
  terrainColor(x: number, z: number, h: number, slope: number, near: TerrainNear, out: THREE.Color): void;
  /**
   * Piste özgü süs (ağaç, kaya, kaktüs, kemer...). Ortak yol kenarı süsleri (çim, çiçek, tabela,
   * flama) biyomdan otomatik gelir (env/decor.ts). Düşük kalitede seyreltilecek örnekli süsleri
   * `lowKeep(mesh, oran)` ile etiketle; uzak/çok sayıda olanlar gölge atmaz, yola yakın büyükler atar.
   */
  decorate(track: Track, root: THREE.Group, ctx: DecorCtx): void;
}

export const F_GAP = 1;
export const F_RAMP = 2;
export const F_BRIDGE = 4;
export const F_BOOST = 8;

export interface Channel {
  /** Pistin kesiştiği nokta. */
  x: number;
  z: number;
  /** Pist teğeti (kanal buna dik uzanır). */
  tx: number;
  tz: number;
  halfW: number;
  bottom: number;
  ext: number;
  water: boolean;
}

export interface Gap { s0: number; s1: number; rampS: number }
export interface Ramp { s0: number; s1: number; h: number }
export interface Boost { s0: number; s1: number; d: number }

export interface Sample {
  x: number; z: number;
  /** Yol yüksekliği (taban + rampa). */
  y: number;
  base: number;
  tx: number; tz: number;
  k: number;
  bank: number;
  /** Yol eğimi dy/ds (rampa dahil). */
  slope: number;
  flags: number;
}

/** Shoulder: yol kenarından bariyere kadar olan şerit. */
export const SHOULDER = 1.8;
const PIT = -60;

export class Track {
  readonly def: TrackDef;
  readonly L: number;
  readonly n: number;
  readonly ds: number;
  readonly hw: number;
  /** Bariyer çizgisi (merkezden). */
  readonly wallD: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly base: Float32Array;
  readonly feat: Float32Array;
  readonly tx: Float32Array;
  readonly tz: Float32Array;
  readonly k: Float32Array;
  readonly bank: Float32Array;
  readonly flags: Uint8Array;
  readonly cps: number[] = [];
  readonly gaps: Gap[] = [];
  readonly ramps: Ramp[] = [];
  readonly bridges: { s0: number; s1: number }[] = [];
  readonly boosts: Boost[] = [];
  readonly itemRows: number[] = [];
  readonly channels: Channel[] = [];
  readonly bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, minY: Infinity, maxY: -Infinity };

  constructor(def: TrackDef) {
    this.def = def;
    this.hw = def.halfWidth;
    this.wallD = def.halfWidth + SHOULDER;
    const curve = new THREE.CatmullRomCurve3(
      def.points.map(([x, z, y]) => new THREE.Vector3(x, y, z)),
      true,
      'centripetal',
    );
    // Yatay uzunluğa göre örnekle (yaklaşık 1 m).
    const L3 = curve.getLength();
    const n = Math.round(L3);
    const pts = curve.getSpacedPoints(n).slice(0, n);
    let L = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      L += Math.hypot(b.x - a.x, b.z - a.z);
    }
    this.L = L;
    this.n = n;
    this.ds = L / n;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.base = new Float32Array(n);
    this.feat = new Float32Array(n);
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    this.k = new Float32Array(n);
    this.bank = new Float32Array(n);
    this.flags = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      this.x[i] = p.x;
      this.z[i] = p.z;
      this.base[i] = p.y;
    }
    const th = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = pts[(i - 1 + n) % n], b = pts[(i + 1) % n];
      const dx = b.x - a.x, dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
      th[i] = Math.atan2(dz, dx);
    }
    // Eğrilik (yumuşatılmış): pozitif = sağa dönüş.
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = th[(i - 2 + n) % n], b = th[(i + 2) % n];
      raw[i] = Math.atan2(Math.sin(b - a), Math.cos(b - a)) / (4 * this.ds);
    }
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -4; j <= 4; j++) s += raw[(i + j + n) % n];
      this.k[i] = s / 9;
    }
    // Viraj eğimi (banking): iç taraf alçak, hafif.
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -10; j <= 10; j++) s += this.k[(i + j + n) % n];
      this.bank[i] = -clamp((s / 21) * 3.2, -0.09, 0.09);
    }
    for (let i = 0; i < n; i++) {
      const b = this.bounds;
      b.minX = Math.min(b.minX, this.x[i]); b.maxX = Math.max(b.maxX, this.x[i]);
      b.minZ = Math.min(b.minZ, this.z[i]); b.maxZ = Math.max(b.maxZ, this.z[i]);
      b.minY = Math.min(b.minY, this.base[i]); b.maxY = Math.max(b.maxY, this.base[i]);
    }
    // Kontrol noktalarının s değerleri.
    for (const [x, z] of def.points) this.cps.push(this.nearestBrute(x, z));
    this.applyFeatures();
  }

  /** Kontrol noktası aralığında mı (a..b, sarmal)? */
  inCp(s: number, a: number, b: number) {
    const s0 = this.cps[a % this.cps.length], s1 = this.cps[b % this.cps.length];
    return s0 <= s1 ? s >= s0 && s <= s1 : s >= s0 || s <= s1;
  }

  sOf(at: number, off = 0) {
    return this.wrap(this.cps[at % this.cps.length] + off);
  }

  private applyFeatures() {
    const setRamp = (s0: number, len: number, h: number) => {
      this.ramps.push({ s0, s1: s0 + len, h });
      for (let m = 0; m <= len; m += this.ds * 0.5) {
        const i = this.idx(s0 + m);
        const t = m / len;
        this.feat[i] = Math.max(this.feat[i], h * Math.pow(t, 1.35));
        this.flags[i] |= F_RAMP;
      }
    };
    for (const f of this.def.features) {
      const s = this.sOf(f.at, f.off);
      if (f.kind === 'ramp') setRamp(s, f.len ?? 11, f.h ?? 2.2);
      else if (f.kind === 'gap') {
        const len = f.len ?? 13;
        const rampLen = 12;
        setRamp(s - rampLen, rampLen, f.h ?? 2.2);
        this.gaps.push({ s0: s, s1: s + len, rampS: s - rampLen });
        for (let m = 0; m < len; m += this.ds * 0.5) this.flags[this.idx(s + m)] |= F_GAP;
        const c = this.at(s + len / 2);
        this.channels.push({ x: c.x, z: c.z, tx: c.tx, tz: c.tz, halfW: len / 2 + 1.5, bottom: c.base - (f.water ? 7 : 11), ext: 70, water: !!f.water });
      } else if (f.kind === 'bridge') {
        const len = f.len ?? 24;
        this.bridges.push({ s0: s, s1: s + len });
        for (let m = 0; m < len; m += this.ds * 0.5) this.flags[this.idx(s + m)] |= F_BRIDGE;
        const c = this.at(s + len / 2);
        this.channels.push({ x: c.x, z: c.z, tx: c.tx, tz: c.tz, halfW: len / 2 - 3, bottom: c.base - 6, ext: 80, water: true });
      } else if (f.kind === 'boost') {
        const len = f.len ?? 7;
        this.boosts.push({ s0: s, s1: s + len, d: f.d ?? 0 });
        for (let m = 0; m < len; m += this.ds * 0.5) this.flags[this.idx(s + m)] |= F_BOOST;
      } else if (f.kind === 'items') this.itemRows.push(s);
    }
  }

  wrap(s: number) {
    const L = this.L;
    return ((s % L) + L) % L;
  }
  idx(s: number) {
    return Math.floor(this.wrap(s) / this.ds) % this.n;
  }

  private tmp: Sample = { x: 0, z: 0, y: 0, base: 0, tx: 1, tz: 0, k: 0, bank: 0, slope: 0, flags: 0 };
  /** s noktasındaki pist örneği (doğrusal ara değer). Dönen nesne paylaşılır; kopyalanmalı. */
  at(s: number, out: Sample = this.tmp): Sample {
    const u = this.wrap(s) / this.ds;
    const i = Math.floor(u) % this.n;
    const j = (i + 1) % this.n;
    const f = u - Math.floor(u);
    const g = 1 - f;
    out.x = this.x[i] * g + this.x[j] * f;
    out.z = this.z[i] * g + this.z[j] * f;
    out.base = this.base[i] * g + this.base[j] * f;
    out.y = out.base + this.feat[i] * g + this.feat[j] * f;
    let tx = this.tx[i] * g + this.tx[j] * f, tz = this.tz[i] * g + this.tz[j] * f;
    const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l;
    out.tz = tz / l;
    out.k = this.k[i] * g + this.k[j] * f;
    out.bank = this.bank[i] * g + this.bank[j] * f;
    out.slope = (this.base[j] + this.feat[j] - this.base[i] - this.feat[i]) / this.ds;
    out.flags = this.flags[i] | this.flags[j];
    return out;
  }

  isGap(s: number) {
    const i = this.idx(s);
    return (this.flags[i] & F_GAP) !== 0;
  }

  /** (s, d) noktasında yol yüzeyi yüksekliği; boşlukta derin çukur. */
  roadY(s: number, d: number) {
    const p = this.at(s);
    if (p.flags & F_GAP) return p.base + PIT;
    return p.y + p.bank * d;
  }

  /** Pist koordinatından dünya konumu (y = yol yüzeyi, boşlukta taban). */
  world(s: number, d: number, out: THREE.Vector3) {
    const p = this.at(s);
    out.set(p.x - p.tz * d, p.y + p.bank * d, p.z + p.tx * d);
    return out;
  }

  /** Pist başı açısı (dünya, xz düzleminde). */
  heading(s: number) {
    const p = this.at(s);
    return Math.atan2(p.tz, p.tx);
  }

  private nearestBrute(x: number, z: number) {
    let best = 0, bd = Infinity;
    for (let i = 0; i < this.n; i++) {
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best * this.ds;
  }

  /**
   * Dünya noktasına en yakın pist noktası. `hint` verilirse yalnız çevresine bakar.
   * Dönüş: s, d (işaretli yanal), dist (|d|).
   */
  nearest(x: number, z: number, hint = -1) {
    let best = 0, bd = Infinity;
    if (hint >= 0) {
      const c = this.idx(hint);
      for (let k = -40; k <= 40; k++) {
        const i = (c + k + this.n) % this.n;
        const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    } else {
      for (let i = 0; i < this.n; i += 6) {
        const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      const c = best;
      for (let k = -6; k <= 6; k++) {
        const i = (c + k + this.n) % this.n;
        const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
    }
    // Teğete izdüşümle ince ayar.
    const dx = x - this.x[best], dz = z - this.z[best];
    const along = clamp(dx * this.tx[best] + dz * this.tz[best], -this.ds, this.ds);
    const s = this.wrap(best * this.ds + along);
    const d = -dx * this.tz[best] + dz * this.tx[best];
    return { s, d, dist: Math.abs(d) };
  }

  /** Arazi yüksekliği (görsel zemin ve kamera çarpışması için). */
  terrainH(x: number, z: number, out?: TerrainNear) {
    const nr = this.nearest(x, z);
    const p = this.at(nr.s);
    const near: TerrainNear = out ?? { dist: 0, s: 0, baseY: 0 };
    near.dist = nr.dist;
    near.s = nr.s;
    near.baseY = p.base;
    const edge = this.wallD + 2.5;
    const roadSurf = p.base + p.bank * clamp(nr.d, -edge, edge) - 0.9;
    const natural = this.def.terrain(x, z, near, this);
    let h = roadSurf + (natural - roadSurf) * smoothstep(edge, edge + 26, nr.dist);
    for (const c of this.channels) {
      const dx = x - c.x, dz = z - c.z;
      const across = Math.abs(dx * c.tx + dz * c.tz);
      const along = Math.abs(-dx * c.tz + dz * c.tx);
      if (across > c.halfW + 8 || along > c.ext) continue;
      const f = smoothstep(c.halfW + 8, c.halfW, across) * (1 - smoothstep(c.ext * 0.6, c.ext, along));
      h = h + (c.bottom - h) * f;
    }
    return h;
  }

  /** Kuşbakışı SVG yolu (seçim kartı ve mini harita). */
  outline(w: number, h: number, pad: number) {
    const b = this.bounds;
    const sc = Math.min((w - pad * 2) / (b.maxX - b.minX), (h - pad * 2) / (b.maxZ - b.minZ));
    const ox = (w - (b.maxX - b.minX) * sc) / 2, oz = (h - (b.maxZ - b.minZ) * sc) / 2;
    const map = (x: number, z: number): [number, number] => [ox + (x - b.minX) * sc, oz + (z - b.minZ) * sc];
    let d = '';
    for (let i = 0; i < this.n; i += 4) {
      const [px, pz] = map(this.x[i], this.z[i]);
      d += `${i ? 'L' : 'M'}${px.toFixed(1)} ${pz.toFixed(1)}`;
    }
    return { d: d + 'Z', map };
  }
}
