// Ayaz Geçidi: karlı dağ pisti. Start düzlüğü, sağ U dönüşü, inişin başında buz yarığı atlaması,
// sol viraj, donmuş göletin etrafında 210° dönüş (iç yarısı buz) ve yumuşak çıkışla start'a dönüş.
// Bütün virajlar ARC_R (path.ts) yarıçaplı. Süsler örnekli: karlı köknar, karlı kaya, kar yığını.
import * as THREE from 'three';
import type { DecorCtx, TerrainNear, Track, TrackDef } from '../track';
import { ARC_R, layPath, type Part } from './path';
import { blocksView, inChannel, instanced, merge, rockGeo, scatter, tint, type Placement } from '../props';
import { SNOW } from '../env/biomes';
import { lowKeep } from '../env/decor';
import { toonVC } from '../env/toon';
import { clamp, fbm, lerp, rng, smoothstep } from '../util';

const G = SNOW.ground;
const snowA = new THREE.Color(G.a);
const snowB = new THREE.Color(G.b);
const snowDark = new THREE.Color(G.dark);
const bank = new THREE.Color(G.edge);
const rock = new THREE.Color(G.rock);
const rockDark = new THREE.Color(0x565e6a);
const crevasse = new THREE.Color(G.low);
const pondIce = new THREE.Color(0x6fb0dc);
const pondDeep = new THREE.Color(0x3f86c0);
const pondCrack = new THREE.Color(0xe8f6ff);

/** Başlangıçtan itibaren parçalar (düz m ya da [derece]; + sağ, - sol). */
const PATH: Part[] = [
  136.39, // 0 start düzlüğü
  [150],
  128.88, // 2 buz yarığı
  [-120],
  4,
  [210], // 5 gölet dönüşü
  5.98,
  [-60],
  90.87, // 8
  [90],
  115.47, // 10 çıkış
  [90],
  103.73,
];
const lenOf = (p: Part) => (typeof p === 'number' ? p : (ARC_R * Math.abs(p[0]) * Math.PI) / 180);
/** i. parçanın başladığı metre. */
const sAt = (i: number) => PATH.slice(0, i).reduce<number>((a, p) => a + lenOf(p), 0);

const GAP_PART = 2, TURN_PART = 5, CLIMB_PART = 10;
/** Yarığın start düzlüğünden sonraki parçadaki yeri (m); düzlüğün ortasına denk gelir. */
const GAP_OFF = 59;
const GAP_LEN = 10;
/** Alçak kesimin yüksekliği (m). */
const LOW = -4;

/** Yarıktan sonra gölet dönüşüne kadar iner, çıkış düzlüğünde geri çıkar; gerisi düz. */
function height(s: number) {
  const down = smoothstep(sAt(GAP_PART) + GAP_OFF + GAP_LEN + 6, sAt(TURN_PART), s);
  const up = smoothstep(sAt(CLIMB_PART), sAt(CLIMB_PART + 1), s);
  return lerp(0, LOW, down - up);
}

const { points: POINTS, start: START } = layPath(PATH, height);

/** Donmuş gölet: 210° dönüşünün merkezinde; yarıçap yol omzunun iç kenarına (~12,2 m) değmez. */
const POND = (() => {
  const [x, z] = POINTS[START[TURN_PART]];
  const th = PATH.slice(0, TURN_PART).reduce<number>((a, p) => a + (typeof p === 'number' ? 0 : (p[0] * Math.PI) / 180), 0);
  // Sağa dönüş: merkez, gidiş yönünün sağında ARC_R uzakta.
  return { x: x - Math.sin(th) * ARC_R, z: z + Math.cos(th) * ARC_R, r: 11.5 };
})();
/** Gölet yüzeyi: dönüşün yatık iç kenarının arazi yüksekliği. */
const POND_Y = LOW - 2;
/** Gölet merkezine uzaklık / yarıçap. */
const pondF = (x: number, z: number) => Math.hypot(x - POND.x, z - POND.z) / POND.r;

/**
 * terrainH (track.ts) doğal yüksekliği yol yüzeyiyle harmanlar; gölet düz kalsın diye o harmanın tersi.
 * Yol omzuna yakın halkada (merkezden ~9,7 m dışı) zemin yola uyar: orası kıyı.
 */
function pondNatural(x: number, z: number, near: TerrainNear, track: Track) {
  const p = track.at(near.s);
  const edge = track.wallD + 2.5;
  const d = -(x - p.x) * p.tz + (z - p.z) * p.tx;
  const road = near.baseY + p.bank * clamp(d, -edge, edge) - 0.9;
  const w = smoothstep(edge, edge + 26, near.dist);
  return w > 0 ? road + (POND_Y - road) / w : POND_Y;
}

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
  info: { id: 'snow', title: 'Ayaz Geçidi', sub: 'Buz yarığı, donmuş gölet' },
  halfWidth: 8,
  points: POINTS,
  features: [
    { kind: 'items', at: START[0], off: lenOf(PATH[0]) * 0.4 },
    { kind: 'gap', at: START[GAP_PART], off: GAP_OFF, len: GAP_LEN, h: 2.1, ext: 60 }, // ext: kanal start düzlüğüne uzanmasın
    // Gölet dönüşü: iç (sağ) yarı buz, dış yarı temiz kar.
    { kind: 'ice', at: START[TURN_PART], len: lenOf(PATH[TURN_PART]), d: 4, w: 8 },
    { kind: 'items', at: START[8], off: lenOf(PATH[8]) / 2 },
    { kind: 'items', at: START[CLIMB_PART], off: lenOf(PATH[CLIMB_PART]) / 2 },
  ],
  env: SNOW,

  terrain(x, z, near, track) {
    // Pistten uzaklaştıkça yükselen karlı yamaçlar (dış tarafta dik, iç tarafta alçak tepecikler).
    const out = Math.max(0, near.dist - 14);
    const ridge = 1 - Math.abs(fbm(x / 70 + 3, z / 70 - 1));
    if (pondF(x, z) < 1) return pondNatural(x, z, near, track);
    if (inside(x, z)) return near.baseY + Math.min(out * 0.05, 4) + ridge * 2.5 * smoothstep(14, 50, near.dist);
    const slope = Math.min(out * 0.16, 24) + ridge * ridge * 14 * smoothstep(20, 80, near.dist);
    return near.baseY + slope + fbm(x / 16, z / 16) * 1.2;
  },
  terrainColor(x, z, h, slope, near, out) {
    out.copy(snowA).lerp(snowB, fbm(x / 34, z / 34) * 0.5 + 0.5);
    if (fbm(x / 9, z / 9) > 0.32) out.lerp(snowDark, 0.35);
    if (near.dist < 12.5) out.copy(bank).lerp(snowDark, fbm(x / 5, z / 5) > 0.35 ? 0.3 : 0);
    if (slope > 0.6) out.copy(rock).lerp(rockDark, fbm(x / 6, z / 6) * 0.5 + 0.5);
    else if (slope > 0.42) out.lerp(rock, 0.45);
    // Gölet: açık mavi buz, koyu lekeler ve beyaz çatlaklar. Yarık dibi rengine boyanmaz.
    if (pondF(x, z) < 1 && h < POND_Y + 0.4) {
      out.copy(pondIce).lerp(pondDeep, smoothstep(0.1, 0.6, fbm(x / 9 + 5, z / 9)));
      if (Math.abs(fbm(x / 6 - 2, z / 6 + 4)) < 0.05) out.copy(pondCrack);
      return;
    }
    if (h < near.baseY - 2.5) out.lerp(crevasse, smoothstep(-2.5, -7, h - near.baseY));
  },
  decorate(track, root, ctx) {
    trees(track, root, ctx);
    rocksAndBanks(track, root, ctx);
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
  // Yol kenarı sıra (iç virajda yok; gölette yok).
  const near = scatter(track, r, 220, track.wallD + 3.5, 30, (x, z, nr) => !blocksView(track, nr) && pondF(x, z) > 1.3 && !inChannel(track, x, z, 8));
  // Uzak orman (yamaçlarda kümeler).
  const far = scatter(track, r, 280, 30, 190, (x, z, nr) => !blocksView(track, nr) && pondF(x, z) > 1.4 && !inChannel(track, x, z, 8) && fbm(x / 45, z / 45) > -0.15);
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
  const rocks = scatter(track, r, 160, track.wallD + 3, 140, (x, z, nr) => pondF(x, z) > 1.3 && !inChannel(track, x, z, 8) && !(blocksView(track, nr) && nr.dist < 25));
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
    if (inChannel(track, x, z, 8) || !track.clearOfBranches(x, z, 1.5) || track.nearest(x, z).dist < track.wallD + 0.8) continue;
    if (track.openSide[track.idx(s)] === sg) continue;
    banks.push({ x, z, y: track.terrainH(x, z) - 0.3, s: 1.2 + r() * 1.2, sy: 0.45 + r() * 0.25, ry: r() * 6.3 });
  }
  root.add(lowKeep(instanced(tint(rockGeo(9), '#f4f8fd'), banks), 0.5));
}
