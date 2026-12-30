// Ayaz Geçidi: karlı dağ pisti. Start düzlüğü, sağ U dönüşü, inişin başında buz yarığı atlaması,
// sol viraj, donmuş göletin etrafında 210° dönüş (iç yarısı buz) ve yumuşak çıkışla start'a dönüş.
// Bütün virajlar ARC_R (path.ts) yarıçaplı. Süsler: dağ köyü (ana simge), gölet sahnesi, yarık kristalleri,
// kayak yamacı ve teleferik; aralarda karlı köknar, kaya ve kar yığını.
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
const blueShade = new THREE.Color(0xa9c4e6);
const trodden = new THREE.Color(0xd3cbc4);
const piste = new THREE.Color(0xfdfeff);
const pisteEdge = new THREE.Color(0x8fb4e2);

/** Dağ köyü meydanı (start düzlüğü ile dönüşlerin arasındaki geniş iç alan). */
const VILLAGE = { x: 36, z: 44 };
/** Sol düzlükten görünen üç evlik küçük mahalle. */
const HAMLET = { x: -84, z: 102 };
/** Köyden mahalleye küreklenmiş patika. */
const PATH_TRAIL = new THREE.CatmullRomCurve3(
  [[28, 48], [8, 66], [-24, 70], [-48, 90], [-80, 102]].map(([x, z]) => new THREE.Vector3(x, 0, z)),
).getSpacedPoints(80);
/** Kayak yamacı ve teleferik: kuzeybatıda, pistin dışında (alt istasyon → tepe). */
const LIFT = { x0: -112, z0: -46, x1: -236, z1: -138 };
/** Noktanın teleferik hattına uzaklığı (m). */
function liftDist(x: number, z: number) {
  const dx = LIFT.x1 - LIFT.x0, dz = LIFT.z1 - LIFT.z0;
  const t = clamp(((x - LIFT.x0) * dx + (z - LIFT.z0) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - LIFT.x0 - dx * t, z - LIFT.z0 - dz * t);
}
const villageDist = (x: number, z: number) => Math.hypot(x - VILLAGE.x, z - VILLAGE.z);
/** Ağaç ve kayaların girmediği alanlar: köy (start'tan görünsün), patika, mahalle, kayak pisti, yarık kenarı. */
function reserved(track: Track, x: number, z: number) {
  if (villageDist(x, z) < 27 || Math.hypot(x - HAMLET.x, z - HAMLET.z) < 18 || liftDist(x, z) < 21) return true;
  if (x > -35 && x < 70 && z > 0 && z < 44) return true;
  if (PATH_TRAIL.some((p) => Math.hypot(x - p.x, z - p.z) < 6)) return true;
  return inChannel(track, x, z, 15);
}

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
    if (inside(x, z)) {
      const h = near.baseY + Math.min(out * 0.05, 4) + ridge * 2.5 * smoothstep(14, 50, near.dist);
      // Köy düz zemine oturur.
      return lerp(h, near.baseY + 0.4, smoothstep(34, 20, villageDist(x, z)));
    }
    const slope = Math.min(out * 0.16, 24) + ridge * ridge * 14 * smoothstep(20, 80, near.dist);
    return near.baseY + slope + fbm(x / 16, z / 16) * 1.2;
  },
  terrainColor(x, z, h, slope, near, out) {
    out.copy(snowA).lerp(snowB, fbm(x / 34, z / 34) * 0.5 + 0.5);
    // Rüzgârın savurduğu uzun mavi gölgeler beyazı böler.
    out.lerp(blueShade, smoothstep(0.02, 0.3, fbm((x + z) / 38 - 4, (z - x) / 17 + 2)) * 0.75);
    if (fbm(x / 9, z / 9) > 0.32) out.lerp(snowDark, 0.35);
    // Köyde çiğnenmiş kar, kayak pistinde ezilmiş parlak şerit (mavi kenarlı).
    out.lerp(trodden, smoothstep(27, 14, villageDist(x, z) + fbm(x / 7, z / 7) * 5));
    out.lerp(trodden, smoothstep(15, 8, Math.hypot(x - HAMLET.x, z - HAMLET.z)) * 0.8);
    const ld = liftDist(x, z);
    if (ld < 20) out.copy(ld < 13 ? piste : pisteEdge);
    // Yol kenarı: kürünmüş açık set, arkasında küreğin bıraktığı mavi gölge.
    if (near.dist < 12.5) out.copy(bank).lerp(snowDark, fbm(x / 5, z / 5) > 0.35 ? 0.3 : 0);
    else if (near.dist < 18) out.lerp(blueShade, 0.5 * smoothstep(18, 14, near.dist));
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
    trees(track, root);
    rocksAndBanks(track, root);
    // Tekil süsler tek geometride (tek çizim).
    const props: Geo[] = [];
    village(root, ctx, props);
    pondScene(ctx, props);
    crystals(track, ctx, props);
    solid(root, props);
    skiLift(root, ctx);
  },
};

// ------------------------------------------------------------------ karlı köknar

/** Üç kat koni; her katın üstünde biraz küçük beyaz kar şapkası. Alt kapaklar yok (yukarıdan görünmez): 94 üçgen. */
export function snowPineGeo() {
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

function trees(track: Track, root: THREE.Group) {
  const r = rng(61);
  const shade = (p: Placement) => {
    const g = 0.9 + r() * 0.14;
    p.color = new THREE.Color(g, g, g);
  };
  // Yol kenarı sıra (iç virajda yok; gölette yok).
  const near = scatter(track, r, 220, track.wallD + 3.5, 30, (x, z, nr) => !blocksView(track, nr) && pondF(x, z) > 1.3 && !reserved(track, x, z));
  // Uzak orman (yamaçlarda kümeler).
  const far = scatter(track, r, 280, 30, 190, (x, z, nr) => !blocksView(track, nr) && pondF(x, z) > 1.4 && !reserved(track, x, z) && fbm(x / 45, z / 45) > -0.15);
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

function rocksAndBanks(track: Track, root: THREE.Group) {
  const r = rng(73);
  // Karlı kaya: gri gövde, üstte beyaz şapka (tek geometri).
  const rockG = merge([
    tint(rockGeo(5), '#6f7784'),
    tint(rockGeo(5).scale(0.92, 0.5, 0.92).translate(0, 0.42, 0), '#f2f6fb'),
  ]);
  const rocks = scatter(track, r, 160, track.wallD + 3, 140, (x, z, nr) => pondF(x, z) > 1.3 && !reserved(track, x, z) && !(blocksView(track, nr) && nr.dist < 25));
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
    if (reserved(track, x, z) || !track.clearOfBranches(x, z, 1.5) || track.nearest(x, z).dist < track.wallD + 0.8) continue;
    if (track.openSide[track.idx(s)] === sg) continue;
    banks.push({ x, z, y: track.terrainH(x, z) - 0.3, s: 1.2 + r() * 1.2, sy: 0.45 + r() * 0.25, ry: r() * 6.3 });
  }
  root.add(lowKeep(instanced(tint(rockGeo(9), '#f4f8fd'), banks), 0.5));
}

// ------------------------------------------------------------------ ortak parçalar

type Geo = THREE.BufferGeometry;
/** Renkli kutu; y tabandır. */
const box = (w: number, h: number, d: number, c: THREE.ColorRepresentation, x = 0, y = 0, z = 0) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), c);
/** Renkli dikey silindir/koni; y tabandır. */
const cyl = (rTop: number, rBot: number, h: number, seg: number, c: THREE.ColorRepresentation, x = 0, y = 0, z = 0) =>
  tint(new THREE.CylinderGeometry(rTop, rBot, h, seg).translate(x, y + h / 2, z), c);
const ball = (r: number, c: THREE.ColorRepresentation, x: number, y: number, z: number, detail = 0) => tint(new THREE.IcosahedronGeometry(r, detail).translate(x, y, z), c);
/** Parçaları yerine taşı: döndür (y), sonra ötele. */
const place = (parts: Geo[], x: number, y: number, z: number, ry = 0) => parts.map((g) => g.rotateY(ry).translate(x, y, z));
function solid(root: THREE.Group, parts: Geo[], shadow = true) {
  const m = new THREE.Mesh(merge(parts), toonVC());
  m.castShadow = shadow;
  m.receiveShadow = true;
  root.add(m);
}
/** Aşırı parlak sarı: gölge yüzünde de sıcak kalır (ışık değil, boya). */
const WINDOW = new THREE.Color(2.4, 1.5, 0.1);
const SNOWCAP = '#f7fbff';
const WOOD_DARK = '#4a2e1f';

// ------------------------------------------------------------------ dağ köyü

/** Ahşap kulübe: beşgen gövde, koyu saçaklı karlı çatı, sarı pencereler, baca. Kapı +z yüzünde. */
export function cabinGeo(wall: string) {
  const W = 3, H = 3, RISE = 2.4, L = 3.4; // yarı genişlik, duvar, çatı, yarı boy
  const shape = new THREE.Shape([[-W, 0], [W, 0], [W, H], [0, H + RISE], [-W, H]].map(([x, y]) => new THREE.Vector2(x, y)));
  const parts: Geo[] = [tint(new THREE.ExtrudeGeometry(shape, { depth: L * 2, bevelEnabled: false }).translate(0, 0, -L), wall)];
  const slope = Math.atan2(RISE, W), len = Math.hypot(W, RISE) + 0.7;
  for (const sg of [-1, 1]) {
    const slab = (t: number, l: number, d: number, up: number, c: string) =>
      tint(new THREE.BoxGeometry(l, t, d).translate((sg * l) / 2, up, 0).rotateZ(-sg * slope).translate(0, H + RISE, 0), c);
    parts.push(slab(0.24, len, L * 2 + 1, 0.1, WOOD_DARK), slab(0.4, len - 0.45, L * 2 + 0.55, 0.4, SNOWCAP));
  }
  const win = (x: number, y: number, z: number, ry: number) =>
    parts.push(...place([box(1.45, 1.35, 0.12, WOOD_DARK, 0, -0.12, 0), box(1.15, 1.1, 0.2, WINDOW), box(0.12, 1.1, 0.24, WOOD_DARK)], x, y, z, ry));
  for (const sg of [-1, 1]) {
    for (const z of [-1.7, 1.5]) win(sg * W, 0.9, z, Math.PI / 2);
    win(sg * 1.75, 0.9, sg * L, 0);
    win(0, 3.2, sg * L, 0);
  }
  parts.push(box(1.3, 2.2, 0.18, WOOD_DARK, 0, 0, L), box(0.9, 2.6, 0.9, '#8d8f98', 1.7, 3.6, -1.6), box(1.1, 0.25, 1.1, SNOWCAP, 1.7, 6.2, -1.6));
  return merge(parts);
}

/** Meydan çamı: büyük, süslü, tepesinde yıldız (~7 m). */
export function xmasTree() {
  const parts: Geo[] = [cyl(1.5, 1.7, 0.7, 8, '#8d8f98'), cyl(0.3, 0.4, 1.4, 6, '#6a4a32', 0, 0.5)];
  const tiers = [[2.4, 2.6, 1.5], [1.9, 2.3, 3], [1.3, 2, 4.5]];
  const balls = ['#e0352f', '#ffc21f', '#2f8fe0'];
  tiers.forEach(([rad, h, y], k) => {
    parts.push(tint(new THREE.ConeGeometry(rad, h, 8).translate(0, y + h / 2, 0), k % 2 ? '#2b6347' : '#24563f'));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + k;
      parts.push(ball(0.3, balls[(i + k) % 3], Math.cos(a) * rad * 0.85, y + 0.35, Math.sin(a) * rad * 0.85));
    }
  });
  parts.push(tint(new THREE.OctahedronGeometry(0.7).scale(1, 1.2, 0.5).translate(0, 7, 0), WINDOW));
  return parts;
}

/** Kardan adam (~2,8 m), +z'ye bakar. */
export function snowman() {
  return [
    ball(0.95, SNOWCAP, 0, 0.8, 0, 1), ball(0.68, SNOWCAP, 0, 1.95, 0, 1), ball(0.46, SNOWCAP, 0, 2.8, 0, 1),
    cyl(0.56, 0.56, 0.26, 8, '#d8342c', 0, 2.37),
    cyl(0.55, 0.55, 0.1, 8, '#26262c', 0, 3.12), cyl(0.36, 0.36, 0.55, 8, '#26262c', 0, 3.2),
    tint(new THREE.ConeGeometry(0.13, 0.65, 5).rotateX(Math.PI / 2).translate(0, 2.8, 0.7), '#ff8a1f'),
    ball(0.09, '#26262c', -0.18, 2.95, 0.42), ball(0.09, '#26262c', 0.18, 2.95, 0.42),
    tint(new THREE.BoxGeometry(2.6, 0.1, 0.1).translate(0, 2.05, 0), '#6a4a32'),
  ].map((g) => g.scale(0.76, 0.76, 0.76));
}

/** Odun istifi. */
export function woodPile() {
  const parts: Geo[] = [];
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 5 - j; i++) parts.push(tint(new THREE.CylinderGeometry(0.34, 0.34, 2, 6).rotateX(Math.PI / 2).translate((i - (4 - j) / 2) * 0.68, 0.32 + j * 0.58, 0), i % 2 ? '#a8743f' : '#8a5a30'));
  parts.push(box(3.2, 0.22, 2.2, SNOWCAP, 0, 1.75));
  return parts;
}

/** Kızak ve üstünde oturan çocuk; +z yönünde. */
function sled() {
  return [
    box(0.18, 0.22, 3, WOOD_DARK, -0.6, 0, 0), box(0.18, 0.22, 3, WOOD_DARK, 0.6, 0, 0), box(1.6, 0.22, 2.4, '#d8342c', 0, 0.45, -0.2),
    cyl(0.4, 0.52, 1, 7, '#2f62b8', 0, 0.65, -0.4), ball(0.38, '#f0b48a', 0, 2, -0.4, 1), cyl(0.05, 0.42, 0.5, 7, '#ffb81f', 0, 2.25, -0.4),
  ];
}

function village(root: THREE.Group, ctx: DecorCtx, parts: Geo[]) {
  const g = (x: number, z: number) => ctx.groundAt(x, z);
  const brown: Placement[] = [], red: Placement[] = [];
  /** Kulübe: kapısı (tx, tz) noktasına bakar; eğimde gömülsün diye en alçak köşeye oturur. */
  const cabin = (x: number, z: number, s: number, tx: number, tz: number, isRed: boolean) => {
    const y = Math.min(g(x - 3, z - 3), g(x + 3, z - 3), g(x - 3, z + 3), g(x + 3, z + 3)) - 0.15;
    (isRed ? red : brown).push({ x, y, z, s, ry: Math.atan2(tx - x, tz - z) });
  };
  const { x: vx, z: vz } = VILLAGE;
  // Meydanın çevresinde halka; açı (derece), uzaklık, ölçek. Start yönü (batı) açık: çam oradan görünür.
  const ring: [number, number, number, boolean][] = [
    [-125, 16, 1, true], [-72, 17, 1.12, false], [-20, 16, 1.05, true], [32, 17, 1.15, false], [128, 16, 1.05, false], [180, 18, 0.9, true],
  ];
  for (const [deg, d, s, isRed] of ring) {
    const a = (deg * Math.PI) / 180;
    cabin(vx + Math.cos(a) * d, vz + Math.sin(a) * d, s, vx, vz, isRed);
  }
  const { x: hx, z: hz } = HAMLET;
  cabin(hx - 9, hz + 1, 1.05, hx - 30, hz + 4, true);
  cabin(hx + 2, hz - 10, 1, hx - 8, hz + 12, false);
  cabin(hx + 4, hz + 9, 0.9, hx - 6, hz - 2, false);
  const mat = toonVC();
  for (const [wall, list] of [['#a96d3d', brown], ['#b8473a', red]] as const) {
    const m = instanced(cabinGeo(wall), list, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }

  // Meydan: araziye serilmiş açık taş halkalar.
  const disk = (r0: number, r1: number, c: string, lift: number) => {
    const geo = new THREE.RingGeometry(r0, r1, 24, 3).rotateX(-Math.PI / 2).translate(vx, 0, vz);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, g(p.getX(i), p.getZ(i)) + lift);
    return tint(geo, c);
  };
  // Patika: köyden mahalleye araziye serilmiş şerit.
  const trail = new THREE.PlaneGeometry(1, 1, 2, PATH_TRAIL.length - 1);
  const tp = trail.attributes.position as THREE.BufferAttribute;
  PATH_TRAIL.forEach((q, i) => {
    const a = PATH_TRAIL[Math.max(0, i - 1)], b = PATH_TRAIL[Math.min(PATH_TRAIL.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    for (let k = 0; k < 3; k++) {
      const x = q.x + ((b.z - a.z) / l) * (k - 1) * 1.7, z = q.z - ((b.x - a.x) / l) * (k - 1) * 1.7;
      tp.setXYZ(i * 3 + k, x, g(x, z) + 0.2, z);
    }
  });
  const trailGeo = tint(trail, '#c9b7a2');
  // Şeridin yüzü yukarı baksın (ters sarımlı düzlem görünmez).
  solid(root, [trailGeo, disk(0.01, 8.5, '#c9b7a2', 0.22), disk(8.5, 10, '#9c8b7c', 0.24), disk(4, 4.6, '#9c8b7c', 0.26)], false);

  parts.push(...place(xmasTree(), vx, g(vx, vz), vz));
  // Çan kulesi: köyün arkasında, en yüksek nokta (~9 m).
  const tx = vx + 1, tz = vz + 19;
  parts.push(...place([
    box(3.4, 5.4, 3.4, '#d9cbb4'), box(3.8, 0.35, 3.8, WOOD_DARK, 0, 5.4), box(1.3, 1.4, 3.5, WINDOW, 0, 3.6), box(3.5, 1.4, 1.3, WINDOW, 0, 3.6),
    tint(new THREE.ConeGeometry(3, 3, 4).rotateY(Math.PI / 4).translate(0, 7.25, 0), '#3f6e9c'),
    tint(new THREE.ConeGeometry(1.4, 1.4, 4).rotateY(Math.PI / 4).translate(0, 8.2, 0), SNOWCAP),
  ], tx, g(tx, tz), tz));
  const put = (pp: Geo[], x: number, z: number, ry = 0) => parts.push(...place(pp, x, g(x, z), z, ry));
  put(snowman(), vx - 8, vz - 7, -2.2);
  put(woodPile(), vx + 12, vz - 1, 1.3);
  put(woodPile(), hx - 1, hz + 3, 0.4);
  put(snowman(), hx - 4, hz + 13, -1.6);
  put(sled(), -24, 70, -1.7);
  // Meydanın kenarına küreklenmiş kar.
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7 + 0.3;
    if (Math.cos(a) < -0.6) continue;
    const x = vx + Math.cos(a) * 11, z = vz + Math.sin(a) * 11;
    put([tint(rockGeo(i).scale(1.7, 0.9, 1.2), SNOWCAP)], x, z, -a + Math.PI / 2);
  }
}

// ------------------------------------------------------------------ gölet: iskele, buz deliği, kardan adam

function pondScene(ctx: DecorCtx, parts: Geo[]) {
  /** Gölet merkezine göre (açı, uzaklık). Açı 0 = +x, 90 = +z. Dönüş açıklığı kuzeybatıda. */
  const at = (deg: number, d: number) => {
    const a = (deg * Math.PI) / 180;
    const x = POND.x + Math.cos(a) * d, z = POND.z + Math.sin(a) * d;
    return { x, z, y: Math.max(POND_Y, ctx.groundAt(x, z)) };
  };
  const put = (pp: Geo[], deg: number, d: number, ry = 0) => {
    const q = at(deg, d);
    parts.push(...place(pp, q.x, q.y, q.z, ry));
  };
  // İskele: kıyıdan buza uzanan tahtalar (yerel +x merkeze doğru).
  const deck: Geo[] = [];
  for (let i = 0; i < 7; i++) deck.push(box(0.85, 0.22, 2.6, i % 2 ? '#9a6b42' : '#b07e50', i * 0.92 - 2.8, 0.55, 0));
  for (const x of [-2.8, 0, 2.7]) for (const z of [-1.25, 1.25]) deck.push(cyl(0.17, 0.17, 1.3, 6, WOOD_DARK, x, -0.2, z), cyl(0.2, 0.2, 0.14, 6, SNOWCAP, x, 1.1, z));
  const DOCK = 215;
  put(deck, DOCK, 6.6, -((DOCK + 180) * Math.PI) / 180);
  // Balıkçı deliği: koyu su, kar halkası; yanında tabureli balıkçı ve kova.
  put([cyl(0.95, 0.95, 0.1, 12, '#123a5c', 0, 0.02), tint(new THREE.TorusGeometry(1.1, 0.25, 4, 12).rotateX(Math.PI / 2).translate(0, 0.1, 0), SNOWCAP)], 70, 3.4);
  put([
    box(0.9, 0.5, 0.9, WOOD_DARK), cyl(0.42, 0.55, 1.1, 7, '#2f62b8', 0, 0.5), ball(0.4, '#f0b48a', 0, 1.95, 0, 1), cyl(0.05, 0.45, 0.55, 7, '#d8342c', 0, 2.2),
    tint(new THREE.BoxGeometry(0.09, 0.09, 2.4).rotateX(-0.35).translate(0, 1.55, 1.2), WOOD_DARK),
  ], 70, 6, Math.atan2(-Math.cos(1.222), -Math.sin(1.222)));
  put([cyl(0.5, 0.38, 0.8, 8, '#e8a21f'), cyl(0.52, 0.52, 0.1, 8, '#4a4d57', 0, 0.8)], 100, 4.8);
  put(snowman(), 320, 8, -2.4);
}

// ------------------------------------------------------------------ buz yarığı: kristal kümeleri

function crystals(track: Track, ctx: DecorCtx, parts: Geo[]) {
  const r = rng(97);
  const colors = ['#2fa6e8', '#62d2f7', '#1f7fd0', '#a5ecff'];
  /** Sivri uçlu altıgen kristal; taban merkezde, `lean` kadar dışa yatık. */
  const shard = (h: number, rad: number, c: string, lean: number, dir: number) =>
    merge([cyl(rad, rad * 0.8, h * 0.7, 6, c), tint(new THREE.ConeGeometry(rad, h * 0.3, 6).translate(0, h * 0.85, 0), c)]).rotateZ(-lean).rotateY(dir);
  for (const c of track.channels) {
    // Kanal eksenleri: across = yol yönü, along = yarık boyu.
    for (const side of [-1, 1])
      for (const [along, size] of [[-35, 0.75], [-23, 0.95], [-14.5, 1.15], [14.5, 1.15], [23, 0.95], [35, 0.75]]) {
        const across = side * (c.halfW + 10.5);
        const x = c.x + c.tx * across - c.tz * along, z = c.z + c.tz * across + c.tx * along;
        if (track.nearest(x, z).dist < track.wallD + 3.6) continue;
        const y = ctx.groundAt(x, z) - 0.5;
        parts.push(...place([shard(6.4 * size, 0.95 * size, colors[0], 0.08, r() * 6.3)], x, y, z));
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + r();
          const d = 1.2 * size;
          parts.push(...place([shard((2.2 + r() * 2) * size, (0.5 + r() * 0.2) * size, colors[1 + (i % 3)], 0.4, -a)], x + Math.cos(a) * d, y, z + Math.sin(a) * d));
        }
      }
  }
}

// ------------------------------------------------------------------ kayak yamacı ve duran teleferik

function skiLift(root: THREE.Group, ctx: DecorCtx) {
  const parts: Geo[] = [];
  const dx = LIFT.x1 - LIFT.x0, dz = LIFT.z1 - LIFT.z0, len = Math.hypot(dx, dz);
  const ry = Math.atan2(dx, dz); // yerel +z hat boyunca tepeye
  const at = (t: number, off: number) => {
    const x = LIFT.x0 + dx * t + (dz / len) * off, z = LIFT.z0 + dz * t - (dx / len) * off;
    return { x, z, y: ctx.groundAt(x, z) };
  };
  const N = 4, H = 13, ARM = 3.4;
  const tops: THREE.Vector3[][] = [[], []];
  for (let i = 0; i <= N; i++) {
    const q = at(i / N, 0);
    parts.push(...place([cyl(0.45, 0.8, H, 6, '#566274'), box(ARM * 2 + 1, 0.6, 0.7, '#d8342c', 0, H - 0.3, 0)], q.x, q.y, q.z, ry));
    [-1, 1].forEach((sg, k) => {
      const p = at(i / N, sg * ARM);
      tops[k].push(new THREE.Vector3(p.x, q.y + H, p.z));
    });
  }
  const m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
  tops.forEach((line, k) => {
    for (let i = 0; i < N; i++) {
      const a = line[i], b = line[i + 1];
      const cable = new THREE.BoxGeometry(0.22, 0.22, a.distanceTo(b));
      cable.applyMatrix4(m.lookAt(b, a, up)).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      parts.push(tint(cable, '#2c3440'));
      // Duran kabin: askı, gövde, pencere bandı.
      const t = k ? 0.3 : 0.65;
      const p = a.clone().lerp(b, t);
      parts.push(...place([
        box(0.25, 2, 0.25, '#2c3440', 0, -2, 0), box(3, 2.7, 3, k ? '#ffb81f' : '#e0352f', 0, -4.7, 0),
        box(3.1, 1.1, 3.1, '#1d3550', 0, -3.6, 0), box(3.3, 0.35, 3.3, SNOWCAP, 0, -2.05, 0),
      ], p.x, p.y, p.z, ry));
    }
  });
  // Alt ve tepe istasyonu.
  for (const t of [0, 1]) {
    const q = at(t, 0);
    parts.push(...place([box(10, 1.2, 7, '#8d8f98', 0, -0.5, 0), box(9, 3.6, 6, '#a96d3d', 0, 0.7, 0), box(9.2, 1.3, 6.2, WINDOW, 0, 1.8, 0), box(10.4, 0.5, 7.4, WOOD_DARK, 0, 4.3, 0), box(9.6, 0.7, 6.8, SNOWCAP, 0, 4.8, 0)], q.x, q.y, q.z, ry));
  }
  // Pist kenarı slalom bayrakları.
  for (let i = 1; i < 12; i++)
    for (const sg of [-1, 1]) {
      const q = at(i / 12, sg * 12);
      parts.push(...place([cyl(0.14, 0.14, 2.6, 4, WOOD_DARK), box(1.6, 1, 0.15, sg > 0 ? '#e0352f' : '#2f6fd8', 0.8, 1.6, 0)], q.x, q.y - 0.2, q.z, ry));
    }
  solid(root, parts, false);
}
