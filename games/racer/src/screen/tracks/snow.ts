// Ayaz Geçidi: karlı dağ pisti. Uzun kuzey düzlüğü (rüzgâr tüneli), buzlu dik virajlar (fren basmadan
// kayar; drifte çevirince boost), inişte buz yarığı atlaması, kar tümseği, buzlu şikan ve donmuş göl
// kestirmesi (ana yol göl kıyısını dolanır; dar buz yol gölün üstünden düz geçer).
// Süsler örnekli: karlı köknar, karlı kaya, kar yığını, göl kıyısında kulübeler (tür başına tek çizim).
import * as THREE from 'three';
import type { DecorCtx, Track, TrackDef } from '../track';
import { blocksView, inChannel, instanced, merge, rockGeo, scatter, tint, type Placement } from '../props';
import { SNOW } from '../env/biomes';
import { lowKeep } from '../env/decor';
import { toonVC } from '../env/toon';
import { fbm, rng, smoothstep } from '../util';

const G = SNOW.ground;
const snowA = new THREE.Color(G.a);
const snowB = new THREE.Color(G.b);
const snowDark = new THREE.Color(G.dark);
const bank = new THREE.Color(G.edge);
const rock = new THREE.Color(G.rock);
const rockDark = new THREE.Color(0x565e6a);
const crevasse = new THREE.Color(G.low);
const lakeIce = new THREE.Color(0x9fd2ec);
const lakeDeep = new THREE.Color(0x6aaed4);
const lakeCrack = new THREE.Color(0xe8f6ff);

/**
 * Göl kıyısı yolu: ağızdan (x0, z0) batıya giderken sabit eğrilikli yaylar: sol 0,8 rad / 52 m, 4 m düz,
 * sağ 1,6 rad / 100 m, 4 m düz, sol 0,8 rad / 52 m (eğrilik ≤ 0,016: bot drift eşiği 0,02'nin altında,
 * botlar kıyıda drift edip sürünmesin). ~18 m aralıklı noktalar; sonuncusu birleşme noktası.
 */
function shore(x0: number, z0: number, y: number): [number, number, number][] {
  const segs: [len: number, k: number][] = [[52, 0.8 / 52], [4, 0], [100, -1.6 / 100], [4, 0], [52, 0.8 / 52]];
  const total = segs.reduce((a, [l]) => a + l, 0);
  const n = Math.round(total / 18);
  const out: [number, number, number][] = [];
  let x = x0, z = z0, t = 0, u = 0, next = total / n;
  for (const [len, k] of segs) {
    for (let m = 0; m < len - 1e-6; m += 0.5) {
      t += k * 0.5;
      x -= Math.cos(t) * 0.5;
      z += Math.sin(t) * 0.5;
      u += 0.5;
      if (u >= next - 1e-6) {
        out.push([Math.round(x * 10) / 10, Math.round(z * 10) / 10, y]);
        next += total / n;
      }
    }
  }
  return out;
}

const NORTH_EAST: [number, number, number][] = [
  [0, 0, 0], // 0 başlangıç, kuzey düzlüğü (doğu)
  [80, 0, 0],
  [150, 0, 1],
  [182, 0, 1], // 3 buzlu sağ viraj (güney)
  [204, 8, 1],
  [212, 30, 1],
  [212, 75, 0], // 6 iniş: buz yarığı atlaması
  [214, 120, -3],
  [212, 150, -4], // 8 sağ viraj (batı), iç yarısı buzlu
  [205, 172, -4],
  [184, 180, -4],
  [152, 180, -4],
  [127, 180, -4], // MOUTH: ana yol sola kıvrılıp gölü dolanır; kestirme göl üstünden düz gider
];
const SHORE = shore(127, 180, -4);
/** Kıyı yolunun başı (kestirme ağzı) ve sonu (birleşme) kontrol noktası indeksleri. */
const MOUTH = NORTH_EAST.length - 1;
const JOIN = MOUTH + SHORE.length;
const WEST: [number, number, number][] = [
  [-94, 180, -3], // JOIN+1 sağ viraj (kuzey)
  [-115, 172, -3],
  [-123, 150, -2],
  [-123, 118, 0], // JOIN+4 buzlu şikan
  [-105, 95, 1],
  [-105, 72, 2],
  [-123, 48, 2],
  [-123, 26, 2], // sağ viraj (doğu)
  [-115, 7, 1],
  [-94, 0, 0],
];
/** Ana pist kontrol noktaları [x, z, y]: saat yönünde (x doğu, z güney). */
const POINTS: [number, number, number][] = [...NORTH_EAST, ...SHORE, ...WEST];

/** Donmuş göl (elips): ana yolun dolandığı koyun içi ve kuzeye taşan kısmı. */
const LAKE = { x: 38, z: 186, rx: 84, rz: 31 };
const LAKE_Y = -5.05;
const lakeF = (x: number, z: number) => ((x - LAKE.x) / LAKE.rx) ** 2 + ((z - LAKE.z) / LAKE.rz) ** 2;

/** Nokta pist döngüsünün içinde mi (iç arazi alçak tutulur; kamera görüşü ve göl manzarası). */
function inside(x: number, z: number) {
  let c = false;
  for (let i = 0, j = POINTS.length - 1; i < POINTS.length; j = i++) {
    const [xi, zi] = POINTS[i], [xj, zj] = POINTS[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

export const snow: TrackDef = {
  info: { id: 'snow', title: 'Ayaz Geçidi', sub: 'Karlı dağ · buzlu virajlar, buz yarığı atlaması, donmuş göl' },
  halfWidth: 8,
  points: POINTS,
  features: [
    { kind: 'items', at: 1, off: 0 },
    // Kuzeydoğu virajı: yolun tamamı buz (girişten çıkışa).
    { kind: 'ice', at: 3, off: -16, len: 58 },
    { kind: 'gap', at: 6, off: 22, len: 10, h: 2.1 },
    { kind: 'items', at: 7, off: 8 },
    // Güneydoğu virajı: iç yarısı buz (iç çizgi kısa ama kaygan; dış çizgi temiz).
    { kind: 'ice', at: 8, off: -12, len: 52, d: 4, w: 8 },
    { kind: 'items', at: JOIN, off: 14 },
    { kind: 'ramp', at: JOIN + 3, off: 8, len: 10, h: 1.7 },
    // Şikan: yolun tamamı buz.
    { kind: 'ice', at: JOIN + 4, off: -6, len: 62 },
  ],
  // Donmuş göl: ana yol kıyıyı dolanırken (sola kıvrılıp geri döner) dar buz yol göl üstünden düz geçer.
  // Bütünü buz: fren basmadan da kayar, dar (ana yolun %44'ü). Kazanç ölçümü notes.md'de.
  shortcuts: [
    {
      from: { at: MOUTH, off: -4, d: 4.5 },
      to: { at: JOIN, off: 6, d: 4.5 },
      via: [
        [92, 175, -4],
        [38, 173, -4],
        [-16, 175, -4],
      ],
      halfWidth: 3.5,
      features: [{ kind: 'ice', at: 1, off: -2, len: 185 }],
    },
  ],
  env: SNOW,

  terrain(x, z, near) {
    // Pistten uzaklaştıkça yükselen karlı yamaçlar (dış tarafta dik, iç tarafta alçak tepecikler).
    const out = Math.max(0, near.dist - 14);
    const ridge = 1 - Math.abs(fbm(x / 70 + 3, z / 70 - 1));
    if (inside(x, z)) {
      const lf = lakeF(x, z);
      const hill = near.baseY + Math.min(out * 0.05, 4) + ridge * 2.5 * smoothstep(14, 50, near.dist);
      // Göl düz buz; kıyıda yumuşak geçiş.
      return lf < 1 ? LAKE_Y : hill + (LAKE_Y - hill) * (1 - smoothstep(1, 1.6, lf));
    }
    const slope = Math.min(out * 0.16, 24) + ridge * ridge * 14 * smoothstep(20, 80, near.dist);
    return near.baseY + slope + fbm(x / 16, z / 16) * 1.2;
  },
  terrainColor(x, z, h, slope, near, out) {
    out.copy(snowA).lerp(snowB, fbm(x / 34, z / 34) * 0.5 + 0.5);
    if (fbm(x / 9, z / 9) > 0.32) out.lerp(snowDark, 0.35);
    if (near.dist < 12.5) out.copy(bank).lerp(snowDark, fbm(x / 5, z / 5) > 0.35 ? 0.3 : 0);
    if (slope > 0.6) out.copy(rock).lerp(rockDark, fbm(x / 6, z / 6) * 0.5 + 0.5);
    else if (slope > 0.42) out.lerp(rock, 0.45);
    // Göl: açık mavi buz, koyu lekeler ve beyaz çatlaklar (kıyı ve yol bandı hariç).
    if (lakeF(x, z) < 1.05 && near.dist > 11) {
      out.copy(lakeIce).lerp(lakeDeep, smoothstep(0.1, 0.6, fbm(x / 22 + 5, z / 22)));
      if (Math.abs(fbm(x / 13 - 2, z / 13 + 4)) < 0.05) out.copy(lakeCrack);
    }
    if (h < near.baseY - 2.5) out.lerp(crevasse, smoothstep(-2.5, -7, h - near.baseY));
  },
  decorate(track, root, ctx) {
    trees(track, root, ctx);
    rocksAndBanks(track, root, ctx);
    cabins(track, root, ctx);
  },
};

// ------------------------------------------------------------------ karlı köknar

/** Üç kat koni; her katın üstünde biraz küçük beyaz kar şapkası. Alt kapaklar yok (yukarıdan görünmez): 94 üçgen. */
function snowPineGeo() {
  const parts = [tint(new THREE.CylinderGeometry(0.3, 0.42, 2.2, 5, 1, true).translate(0, 1.1, 0), '#6a4a32')];
  const tiers: [r: number, h: number, y: number, c: string][] = [
    [2.6, 4.2, 4.0, '#24563f'],
    [2.0, 3.4, 6.0, '#2b6347'],
    [1.3, 2.7, 7.9, '#33704f'],
  ];
  for (const [r, h, y, c] of tiers) {
    parts.push(tint(new THREE.ConeGeometry(r, h, 7, 1, true).translate(0, y, 0), c));
    // Kar şapkası: aynı koninin üst yarısı, biraz şişkin (yeşil kenar altta görünür kalır).
    parts.push(tint(new THREE.ConeGeometry(r * 0.62, h * 0.55, 7, 1, true).translate(0, y + h * 0.26, 0).scale(1.04, 1, 1.04), '#f4f8fc'));
  }
  return merge(parts);
}

function trees(track: Track, root: THREE.Group, _ctx: DecorCtx) {
  const r = rng(61);
  const shade = (p: Placement) => {
    const g = 0.9 + r() * 0.14;
    p.color = new THREE.Color(g, g, g);
  };
  // Yol kenarı sıra (iç virajda yok; gölde yok).
  const near = scatter(track, r, 220, track.wallD + 3.5, 30, (x, z, nr) => !blocksView(track, nr) && lakeF(x, z) > 1.3);
  // Uzak orman (yamaçlarda kümeler).
  const far = scatter(track, r, 280, 30, 190, (x, z, nr) => !blocksView(track, nr) && lakeF(x, z) > 1.4 && fbm(x / 45, z / 45) > -0.15);
  for (const t of near) {
    t.s = 0.75 + r() * 0.45;
    t.ry = r() * 6.3;
    shade(t);
  }
  for (const t of far) {
    t.s = 0.8 + r() * 0.7;
    t.ry = r() * 6.3;
    shade(t);
  }
  const mat = toonVC('vc', 'tree');
  const geo = snowPineGeo();
  const nm = instanced(geo, near, mat);
  nm.castShadow = true;
  root.add(lowKeep(nm, 0.6));
  root.add(lowKeep(instanced(geo, far, mat), 0.4));
}

// ------------------------------------------------------------------ kaya ve kar yığını

function rocksAndBanks(track: Track, root: THREE.Group, _ctx: DecorCtx) {
  const r = rng(73);
  // Karlı kaya: gri gövde, üstte beyaz şapka (tek geometri).
  const rockG = merge([
    tint(rockGeo(5), '#6f7784'),
    tint(rockGeo(5).scale(0.92, 0.5, 0.92).translate(0, 0.42, 0), '#f2f6fb'),
  ]);
  const rocks = scatter(track, r, 160, track.wallD + 3, 140, (x, z, nr) => lakeF(x, z) > 1.2 && !(blocksView(track, nr) && nr.dist < 25));
  for (const t of rocks) {
    t.s = 0.8 + r() * 2.4;
    t.ry = r() * 6.3;
    t.y -= 0.35 * t.s;
  }
  const rm = instanced(rockG, rocks);
  rm.castShadow = true;
  root.add(lowKeep(rm, 0.5));
  // Kar yığınları: bariyerin hemen dışında (kürüyle yığılmış kar), viraj dışında sık.
  const banks: Placement[] = [];
  for (let s = 0; s < track.L; s += 5 + r() * 6) {
    const p = track.at(s);
    const sg = Math.abs(p.k) > 0.012 ? -Math.sign(p.k) : r() < 0.5 ? -1 : 1;
    const d = sg * (track.wallD + 1.4 + r() * 2.2);
    const x = p.x - p.tz * d, z = p.z + p.tx * d;
    if (inChannel(track, x, z, 2) || !track.clearOfBranches(x, z, 1.5) || track.nearest(x, z).dist < track.wallD + 0.8) continue;
    if (track.openSide[track.idx(s)] === sg) continue;
    banks.push({ x, z, y: track.terrainH(x, z) - 0.3, s: 1.2 + r() * 1.2, sy: 0.45 + r() * 0.25, ry: r() * 6.3 });
  }
  root.add(lowKeep(instanced(tint(rockGeo(9), '#f4f8fd'), banks), 0.5));
}

// ------------------------------------------------------------------ göl kıyısı kulübeleri

function cabinGeo() {
  const walls = tint(new THREE.BoxGeometry(6, 3.2, 4.6).translate(0, 1.6, 0), '#8a5a3a');
  // Çatı: üçgen prizma (3 kenarlı silindir), üstü karlı.
  const roof = tint(new THREE.CylinderGeometry(3.4, 3.4, 7, 3).rotateZ(Math.PI / 2).rotateX(Math.PI / 2).rotateY(Math.PI / 2).scale(1, 0.62, 1).translate(0, 4.1, 0), '#f6f9fd');
  const door = tint(new THREE.BoxGeometry(1.1, 2, 0.1).translate(0.8, 1, 2.32), '#4a2e1c');
  const win = tint(new THREE.BoxGeometry(1, 0.9, 0.1).translate(-1.6, 1.9, 2.32), '#ffd77a');
  const chimney = tint(new THREE.BoxGeometry(0.7, 2, 0.7).translate(1.8, 5, -0.6), '#6c6a70');
  return merge([walls, roof, door, win, chimney]);
}

function cabins(track: Track, root: THREE.Group, ctx: DecorCtx) {
  // Gölün kuzey kıyısında (iç arazi, kestirme ve ana yoldan uzak) ve kuzey düzlüğünün dışında.
  const spots: [number, number, number][] = [
    [8, 140, 0.3],
    [40, 136, -0.1],
    [78, 142, -0.4],
    [120, -40, 3.0],
    [-60, -42, 3.3],
  ];
  const items: Placement[] = [];
  for (const [x, z, ry] of spots) {
    if (track.nearest(x, z).dist < track.wallD + 10 || !track.clearOfBranches(x, z, 8)) continue;
    items.push({ x, z, y: ctx.groundAt(x, z) - 0.2, s: 1, ry });
  }
  const m = instanced(cabinGeo(), items);
  m.castShadow = true;
  root.add(m);
}
