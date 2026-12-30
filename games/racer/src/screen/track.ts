// Pist sistemi: kapalı Catmull-Rom merkez çizgisi, her metrede örneklenir.
// Fizik pist koordinatlarında çalışır: s = pist boyunca mesafe (m), d = sağa yanal sapma (m).
//
// Zemin bölgeleri (`Zone`): s aralığı + yanal aralık; hız şeridi (girişte standart boost), çamur
// (yavaşlatır), buz (kayar). Pist ya da kestirme özelliği olarak tanımlanır, fizik `zoneAt` ile okur.
//
// Kestirme (`Branch`): ana pistten ayrılıp yeniden birleşen ikinci yol. Kendi açık (kapalı olmayan)
// `Track`'idir; araç kestirmedeyken `car.br` dolu ve s/d kestirmenin koordinatıdır. Kestirmenin
// her metresi ana pistteki [sA, sB] aralığına doğrusal eşlenir (`msOf`): ilerleme (`car.dist`),
// tur sayımı, sıralama ve kamera ana pist s'iyle çalışmaya devam eder. Ayrılma/birleşme ağzında iki
// yol üst üste biner ("açık bölge"): orada aradaki bariyer yoktur, araç hangi yolun içine daha
// yakınsa ona geçer (physics.ts `switchPath`).
import * as THREE from 'three';
import type { TrackInfo } from '../protocol';
import { clamp, smoothstep } from './util';
import type { Biome } from './env/biome';

/** Özellik konumu: kontrol noktası indeksi (`at`) + metre kayması (`off`). */
export type Feature =
  /** Atlama rampası: `len` boyunca yükselir, sonunda ani düşüş (dudak). */
  | { kind: 'ramp'; at: number; off?: number; len?: number; h?: number }
  /** Boşluk (dere/yarık): önünde rampa vardır; yeterli hızla atlanmazsa düşülür. `ext`: kanalın yolun
   *  iki yanına uzunluğu (m, varsayılan 70); yakında başka yol kolu varsa kısaltılır. */
  | { kind: 'gap'; at: number; off?: number; len?: number; h?: number; water?: boolean; ext?: number }
  /** Köprü: yol devam eder, altından dere geçer (görsel). */
  | { kind: 'bridge'; at: number; off?: number; len?: number }
  /**
   * Zemin bölgesi: `speed` hız şeridi (yerde parlayan oklar, girişte bir kez standart boost),
   * `mud` çamur (yavaşlatır), `ice` buz (direksiyonla kendiliğinden kayar). `len` boyunca,
   * merkezi `d`, genişliği `w` (verilmezse hız şeridi 4 m, çamur/buz yolun tamamı).
   */
  | { kind: ZoneKind; at: number; off?: number; d?: number; w?: number; len?: number }
  /** Eşya kutusu sırası. */
  | { kind: 'items'; at: number; off?: number };

export type ZoneKind = 'speed' | 'mud' | 'ice';

/** Zemin bölgesi (pist koordinatında). `s0`'dan `len` metre, yanal `d0..d1`. */
export interface Zone {
  kind: ZoneKind;
  s0: number;
  len: number;
  d0: number;
  d1: number;
}

/**
 * Kestirme: ana pistten `from`'da ayrılıp `to`'da birleşen ikinci yol. `d` ana pistte kestirme
 * merkezinin ayrıldığı/birleştiği yanal konum (ör. sağ kenara dayalı: `hw_ana - hw_kestirme`).
 * `via` aradaki kontrol noktaları [x, z, y] (dünya). Kestirme başlangıç çizgisini (s = 0) geçemez.
 * `features` kestirmenin kendi kontrol noktalarına göre (0 = ayrılmadan 10 m önce, 1 = ayrılma,
 * 2.. = via, son-1 = birleşme): rampa, boşluk, zemin bölgesi.
 */
export interface ShortcutDef {
  from: { at: number; off?: number; d: number };
  to: { at: number; off?: number; d: number };
  via: [number, number, number][];
  halfWidth: number;
  features?: Feature[];
}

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
  /** Kestirmeler (her haritada 1; plan #29). */
  shortcuts?: ShortcutDef[];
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
/** Kanal yarı genişliği: yoldan uzaklaştıkça (along, m) daralır, dere ucu yumuşak biter. */
export function channelHalfW(c: Channel, along: number) {
  return c.halfW * (1 - 0.85 * smoothstep(16, c.ext * 0.75, along));
}
/** Kestirmenin ana pistle üst üste başladığı/bittiği giriş-çıkış payı (m). */
const LEAD = 10;

export class Track {
  readonly def: TrackDef;
  /** Kapalı döngü (ana pist) mi, açık yol (kestirme) mu. */
  readonly closed: boolean;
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
  /** Örnek başına açık bariyer tarafı (kestirme ağzı): 0 yok, 1 sağ, -1 sol. */
  readonly openSide: Int8Array;
  readonly cps: number[] = [];
  readonly gaps: Gap[] = [];
  readonly ramps: Ramp[] = [];
  readonly bridges: { s0: number; s1: number }[] = [];
  readonly zones: Zone[] = [];
  readonly itemRows: number[] = [];
  /** Dere/yarık kanalları (kestirmelerinkiler dahil; arazi bunlara göre oyulur). */
  readonly channels: Channel[] = [];
  readonly branches: Branch[] = [];
  readonly bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity, minY: Infinity, maxY: -Infinity };

  constructor(def: TrackDef, closed = true) {
    this.def = def;
    this.closed = closed;
    this.hw = def.halfWidth;
    this.wallD = def.halfWidth + SHOULDER;
    const curve = new THREE.CatmullRomCurve3(
      def.points.map(([x, z, y]) => new THREE.Vector3(x, y, z)),
      closed,
      'centripetal',
    );
    // Yatay uzunluğa göre örnekle (yaklaşık 1 m). Kapalıda son nokta ilkinin tekrarıdır.
    const L3 = curve.getLength();
    const seg = Math.max(2, Math.round(L3));
    const pts = closed ? curve.getSpacedPoints(seg).slice(0, seg) : curve.getSpacedPoints(seg);
    const n = pts.length;
    let L = 0;
    for (let i = 0; i < seg; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      L += Math.hypot(b.x - a.x, b.z - a.z);
    }
    this.L = L;
    this.n = n;
    this.ds = L / seg;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.base = new Float32Array(n);
    this.feat = new Float32Array(n);
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    this.k = new Float32Array(n);
    this.bank = new Float32Array(n);
    this.flags = new Uint8Array(n);
    this.openSide = new Int8Array(n);
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      this.x[i] = p.x;
      this.z[i] = p.z;
      this.base[i] = p.y;
    }
    const ix = (i: number) => this.ix(i);
    const th = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = pts[ix(i - 1)], b = pts[ix(i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
      th[i] = Math.atan2(dz, dx);
    }
    // Eğrilik (yumuşatılmış): pozitif = sağa dönüş.
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = th[ix(i - 2)], b = th[ix(i + 2)];
      raw[i] = Math.atan2(Math.sin(b - a), Math.cos(b - a)) / ((ix(i + 2) - ix(i - 2)) * this.ds || 1);
    }
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -4; j <= 4; j++) s += raw[ix(i + j)];
      this.k[i] = s / 9;
    }
    // Viraj eğimi (banking): iç taraf alçak, hafif.
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = -10; j <= 10; j++) s += this.k[ix(i + j)];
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
    if (closed) for (const sc of def.shortcuts ?? []) this.addBranch(sc);
  }

  /** Örnek indeksi: kapalıda sarmal, açıkta uçlara kenetli. */
  ix(i: number) {
    const n = this.n;
    return this.closed ? ((i % n) + n) % n : i < 0 ? 0 : i >= n ? n - 1 : i;
  }

  /** Kontrol noktası aralığında mı (a..b, sarmal)? */
  inCp(s: number, a: number, b: number) {
    const s0 = this.cps[a % this.cps.length], s1 = this.cps[b % this.cps.length];
    return s0 <= s1 ? s >= s0 && s <= s1 : s >= s0 || s <= s1;
  }

  sOf(at: number, off = 0) {
    return this.wrap(this.cps[at % this.cps.length] + off);
  }

  /** Aracın/roketin bulunduğu yol: -1 ana pist, 0.. kestirme. */
  path(br: number): Track {
    return br < 0 ? this : this.branches[br].path;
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
        this.channels.push({ x: c.x, z: c.z, tx: c.tx, tz: c.tz, halfW: len / 2 + 1.5, bottom: c.base - (f.water ? 7 : 11), ext: f.ext ?? 70, water: !!f.water });
      } else if (f.kind === 'bridge') {
        const len = f.len ?? 24;
        this.bridges.push({ s0: s, s1: s + len });
        for (let m = 0; m < len; m += this.ds * 0.5) this.flags[this.idx(s + m)] |= F_BRIDGE;
        const c = this.at(s + len / 2);
        this.channels.push({ x: c.x, z: c.z, tx: c.tx, tz: c.tz, halfW: len / 2 - 3, bottom: c.base - 6, ext: 80, water: true });
      } else if (f.kind === 'items') this.itemRows.push(s);
      else {
        const speed = f.kind === 'speed';
        const w = f.w ?? (speed ? 4 : this.wallD * 2);
        const d = f.d ?? 0;
        this.zones.push({ kind: f.kind, s0: s, len: f.len ?? (speed ? 7 : 20), d0: d - w / 2, d1: d + w / 2 });
      }
    }
  }

  /** Kestirmeyi kur: yol, ana pistle eşleme, ağızlardaki açık bariyer. */
  private addBranch(sc: ShortcutDef) {
    const sA = this.sOf(sc.from.at, sc.from.off), sB = this.sOf(sc.to.at, sc.to.off);
    if (!(sA > LEAD && sB > sA && sB < this.L - LEAD)) throw new Error(`Kestirme başlangıç çizgisini geçemez (${this.def.info.id})`);
    const on = (s: number, d: number): [number, number, number] => {
      const p = this.at(s);
      return [p.x - p.tz * d, p.z + p.tx * d, p.base];
    };
    const points = [on(sA - LEAD, sc.from.d), on(sA, sc.from.d), ...sc.via, on(sB, sc.to.d), on(sB + LEAD, sc.to.d)];
    const path = new Track({ ...this.def, points, halfWidth: sc.halfWidth, features: sc.features ?? [], shortcuts: undefined }, false);
    const br = new Branch(this, path, sA, sB, sc.from.d);
    this.branches.push(br);
    this.channels.push(...path.channels);
    const touch = this.wallD + path.wallD + 0.3;
    // Ağızda iki yolun yüzeyi aynı olsun: kestirmenin kendi eğrisi (Catmull-Rom tabanı) ve viraj
    // eğimi ana pistinkinden 0,1–0,4 m sapıyordu; araç öbür yola geçince bu basamak dikey hıza
    // (Δy/dt, 25 m/s'ye kadar) dönüp aracı fırlatıyordu (D11, 15 Aralık 2026). Üst üste bölgede
    // kestirmenin tabanı ve eğimi ana pist yüzeyine eşitlenir, ayrıldıkça (touch + BLEND m) kendi
    // profiline yumuşakça döner. Fizik ayrıca geçişte yüksekliği yeni yola oturtur (physics.ts moveTo).
    const BLEND = 16;
    for (let i = 0; i < path.n; i++) {
      if (path.flags[i] & F_GAP) continue;
      const nr = this.nearest(path.x[i], path.z[i], br.msOf(i * path.ds));
      const w = 1 - smoothstep(touch, touch + BLEND, nr.dist);
      if (w <= 0) continue;
      const m = this.at(nr.s);
      if (m.flags & F_GAP) continue;
      path.base[i] += (m.y + m.bank * nr.d - path.feat[i] - path.base[i]) * w;
      path.bank[i] += (m.bank - path.bank[i]) * w;
    }
    // Açık bölge: iki yolun koridorları (bariyer içi) üst üste biniyorsa aradaki bariyer yok.
    for (let i = 0; i < path.n; i++) {
      const u = i * path.ds;
      const nr = this.nearest(path.x[i], path.z[i], br.msOf(u));
      if (nr.dist >= touch) continue;
      const side = nr.d >= 0 ? 1 : -1;
      path.openSide[i] = -side;
      const c = this.idx(nr.s);
      for (let k = -2; k <= 2; k++) this.openSide[this.ix(c + k)] = side;
    }
  }

  wrap(s: number) {
    const L = this.L;
    return this.closed ? ((s % L) + L) % L : s < 0 ? 0 : s > L ? L : s;
  }
  idx(s: number) {
    return Math.min(this.n - 1, Math.floor(this.wrap(s) / this.ds) % this.n);
  }

  /** (s, d) noktasındaki zemin bölgesi (yoksa null). */
  zoneAt(s: number, d: number): Zone | null {
    for (const z of this.zones) {
      if (d < z.d0 || d > z.d1) continue;
      const u = this.closed ? this.wrap(s - z.s0) : s - z.s0;
      if (u >= 0 && u <= z.len) return z;
    }
    return null;
  }

  private tmp: Sample = { x: 0, z: 0, y: 0, base: 0, tx: 1, tz: 0, k: 0, bank: 0, slope: 0, flags: 0 };
  /** s noktasındaki pist örneği (doğrusal ara değer). Dönen nesne paylaşılır; kopyalanmalı. */
  at(s: number, out: Sample = this.tmp): Sample {
    const u = this.wrap(s) / this.ds;
    const i = this.ix(Math.floor(u));
    const j = this.ix(i + 1);
    const f = j === i ? 0 : u - Math.floor(u);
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
    out.slope = j === i ? 0 : (this.base[j] + this.feat[j] - this.base[i] - this.feat[i]) / this.ds;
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
        const i = this.ix(c + k);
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
        const i = this.ix(c + k);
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

  /** Nokta bütün kestirmelerin bariyerinden `margin` kadar uzakta mı (süs yerleştirme)? */
  clearOfBranches(x: number, z: number, margin = 0.5) {
    for (const b of this.branches) {
      const nr = b.path.nearest(x, z);
      const p = b.path;
      // Uçların ötesi (ana pistle üst üste bölge) ana pistin işidir.
      if (nr.s > 0.5 && nr.s < p.L - 0.5 && nr.dist < p.wallD + margin) return false;
    }
    return true;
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
    // Kestirmelerin yolu da araziye oturur (yakınındaki zemin yol yüzeyinin biraz altında).
    for (const b of this.branches) {
      const bp = b.path;
      const bn = bp.nearest(x, z);
      const bEdge = bp.wallD + 2.5;
      if (bn.dist > bEdge + 14 || bn.s <= 0 || bn.s >= bp.L) continue;
      const q = bp.at(bn.s);
      const surf = q.base + q.bank * clamp(bn.d, -bEdge, bEdge) - 0.9;
      h = surf + (h - surf) * smoothstep(bEdge, bEdge + 14, bn.dist);
      near.dist = Math.min(near.dist, bn.dist);
    }
    for (const c of this.channels) {
      const dx = x - c.x, dz = z - c.z;
      const across = Math.abs(dx * c.tx + dz * c.tz);
      const along = Math.abs(-dx * c.tz + dz * c.tx);
      const w = channelHalfW(c, along);
      if (across > w + 8 || along > c.ext) continue;
      const f = smoothstep(w + 8, w, across) * (1 - smoothstep(c.ext * 0.6, c.ext, along));
      h = h + (c.bottom - h) * f;
    }
    return h;
  }

  /** Kuşbakışı SVG yolu (seçim kartı ve mini harita); kestirmeler açık alt yol olarak eklenir. */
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
    d += 'Z';
    for (const br of this.branches) {
      const p = br.path;
      for (let i = 0; i < p.n; i += 4) {
        const [px, pz] = map(p.x[i], p.z[i]);
        d += `${i ? 'L' : 'M'}${px.toFixed(1)} ${pz.toFixed(1)}`;
      }
      const [px, pz] = map(p.x[p.n - 1], p.z[p.n - 1]);
      d += `L${px.toFixed(1)} ${pz.toFixed(1)}`;
    }
    return { d, map };
  }
}

/**
 * Kestirme yolu ve ana pistle eşlemesi. Kestirme s'i (u) ana pist s'ine parça parça doğrusal
 * eşlenir: giriş/çıkış payında 1:1, ayrılma–birleşme arasında `prog` (= ana yol boyu / kestirme
 * boyu; kestirme kısaysa > 1). Araç kestirmede metre başına `progAt` kadar ilerleme kazanır.
 */
export class Branch {
  /** Kestirmenin ayrılma/birleşme noktalarının kendi s değerleri. */
  readonly uA: number;
  readonly uB: number;
  readonly prog: number;
  /** `dA`: ayrılma ağzında kestirme merkezinin ana pistteki yanal konumu (botlar buraya yönelir). */
  constructor(readonly main: Track, readonly path: Track, readonly sA: number, readonly sB: number, readonly dA: number) {
    this.uA = path.cps[1];
    this.uB = path.cps[path.cps.length - 2];
    this.prog = (sB - sA) / Math.max(1, this.uB - this.uA);
  }
  /** Kestirme s'i → ana pist s'i. */
  msOf(u: number) {
    if (u <= this.uA) return this.main.wrap(this.sA - (this.uA - u));
    if (u >= this.uB) return this.main.wrap(this.sB + (u - this.uB));
    return this.sA + (u - this.uA) * this.prog;
  }
  /** Ana pist s'i → kestirme s'i (yakın nokta araması için ipucu). */
  uOf(s: number) {
    if (s <= this.sA) return Math.max(0, this.uA - (this.sA - s));
    if (s >= this.sB) return Math.min(this.path.L, this.uB + (s - this.sB));
    return this.uA + (s - this.sA) / this.prog;
  }
  /** Kestirmede metre başına ana pist ilerlemesi. */
  progAt(u: number) {
    return u > this.uA && u < this.uB ? this.prog : 1;
  }
  /** Ana pistin bu s'i kestirmenin ağız bölgelerine yakın mı (geçiş denetimi için)? */
  nearMain(s: number) {
    return s > this.sA - LEAD - 4 && s < this.sB + LEAD + 4;
  }
}
