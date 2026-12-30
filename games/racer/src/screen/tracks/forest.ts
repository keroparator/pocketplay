// Kozalak Korusu: sık çam ormanı. Dar (14 m), bol virajlı hat; bütün virajlar ARC_R (path.ts) yarıçaplı.
// Uzun düzlükte dere atlaması (hemen ardından 180° viraj: rampa düzlüğün başında), ikinci 150°'lik virajın
// iç (sağ) yarısında çamur. Kestirme ve köprü yok. Yol dereye doğru ~3 m yumuşakça iner, sonra geri çıkar.
import * as THREE from 'three';
import { channelHalfW, type DecorCtx, type Track, type TrackDef } from '../track';
import { layPath, type Part } from './path';
import { blocksView, bushGeo, inChannel, instanced, merge, pineGeo, rockGeo, roundTreeGeo, scatter, tint, type Placement } from '../props';
import { FOREST } from '../env/biomes';
import { lowKeep } from '../env/decor';
import { toonVC } from '../env/toon';
import { fbm, rng, smoothstep } from '../util';

const G = FOREST.ground;
const grassA = new THREE.Color(G.a);
const grassB = new THREE.Color(G.b);
const grassDark = new THREE.Color(G.dark);
const moss = new THREE.Color(0x3f7f36);
const rock = new THREE.Color(G.rock);
const mud = new THREE.Color(G.low);
const dirt = new THREE.Color(G.edge);
const pineFloor = new THREE.Color(0x35702f);
const meadow = new THREE.Color(0xb9d955);
const wet = new THREE.Color(0x87633a);
const puddle = new THREE.Color(0x65482a);

/** Başlangıçtan itibaren parçalar (indeksleri `start` ile özellik konumu olur). */
const PATH: Part[] = [
  59.37, // 0 giriş düzlüğü
  [90],
  10.35,
  [90],
  6.42,
  [-120],
  6,
  [150],
  34, // 8
  [-90],
  11.24,
  [150], // 11 çamurlu viraj
  34, // 12
  [-60],
  62.93, // 14 dere atlaması
  [180],
  6,
  [-60],
  34,
  [90],
  6,
  [-60],
  34.09, // başlangıca dönüş
];

/** Yol dereden önce bu kadar alçalır (m). */
const DIP = 3;
// İniş s = 250..430, dip (atlama ve 180° viraj) düz, çıkış 560'tan turun sonuna; iki uçta eğim sıfır.
const { points, start } = layPath(PATH, (s, L) => -DIP * smoothstep(250, 430, s) * (1 - smoothstep(560, L - 10, s)));

// ------------------------------------------------------------------ bölgeler

/** Halkanın içinde mi (ışın sayımı; noktalar seyreltilmiş). */
const ring = points.filter((_, i) => i % 3 === 0);
function inside(x: number, z: number) {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[j];
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) odd = !odd;
  }
  return odd;
}
/** Sık çam duvarı: sağ-sol zincirin halka dışında kalan yanı. */
const inPines = (x: number, z: number, s: number) => s > 45 && s < 265 && !inside(x, z);
/** Güneşli kır (0..1): başlangıç düzlüğünün kuzeyi ve dönüş kolunun dışı. */
const meadowAt = (x: number, z: number) => smoothstep(-6, -16, z) * smoothstep(-185, -140, x) * (1 - smoothstep(55, 90, x));
/** Çamurlu virajın ortası (ıslak zemin ve oduncu kampı bunun çevresinde). */
const MUD = { x: -83, z: 133 };

export const forest: TrackDef = {
  info: { id: 'forest', title: 'Kozalak Korusu', sub: 'Dar virajlar, dere atlaması, çamur' },
  halfWidth: 7,
  points,
  features: [
    { kind: 'items', at: start[0], off: 23.75 },
    { kind: 'items', at: start[8], off: 17 },
    { kind: 'mud', at: start[11], off: 14, len: 30, d: 4.4, w: 8.8 },
    { kind: 'items', at: start[12], off: 17 },
    { kind: 'gap', at: start[14], off: 19, len: 9, h: 1.8, water: true, ext: 45 }, // 70 m sonraki yol kolunun altını oyuyor
  ],
  env: FOREST,

  terrain(x, z, near) {
    const out = Math.max(0, near.dist - 12);
    const valley = Math.min(out * 0.12, 14);
    const hills = fbm(x / 70, z / 70) * 9 * smoothstep(10, 60, near.dist);
    const bumps = fbm(x / 17 + 3, z / 17) * 1.4;
    return near.baseY + valley + hills + bumps;
  },
  terrainColor(x, z, h, slope, near, out) {
    const n = fbm(x / 23, z / 23) * 0.5 + 0.5;
    out.copy(grassA).lerp(grassB, n);
    if (fbm(x / 9, z / 9) > 0.3) out.lerp(grassDark, 0.55);
    // Orman tabanı: yoldan uzakta yosunlu koyu yeşil.
    out.lerp(moss, smoothstep(20, 45, near.dist) * 0.5);
    const sun = meadowAt(x, z);
    if (sun > 0) out.lerp(meadow, sun * (0.55 + n * 0.3));
    else if (near.dist < 55 && inPines(x, z, near.s)) out.lerp(pineFloor, 0.75 - smoothstep(35, 55, near.dist) * 0.75);
    if (near.dist < 12.5) out.lerp(dirt, 0.45);
    // Çamurlu viraj: koyu, ıslak zemin ve su birikintisi lekeleri.
    const damp = 1 - smoothstep(18, 42, Math.hypot(x - MUD.x, z - MUD.z) + fbm(x / 13 + 0.4, z / 13 + 0.7) * 8);
    if (damp > 0) {
      out.lerp(wet, damp * 0.85);
      out.lerp(puddle, damp * smoothstep(0, 0.45, fbm(x / 10 + 7.3, z / 10 + 2.6)) * 0.7);
    }
    if (h < near.baseY - 2.5) out.lerp(mud, smoothstep(-2.5, -5, h - near.baseY));
    if (slope > 0.55) out.lerp(rock, smoothstep(0.55, 1.1, slope));
  },
  decorate(track, root, ctx) {
    scenes(track, root);
    trees(track, root);
    meadowFlowers(track, root);
    groundProps(track, root, ctx);
  },
};

// ------------------------------------------------------------------ yerleşim kuralları

/** Sahnelerin açıklığı: ağaç, kaya, çalı buraya girmez. */
const CLEARINGS = [
  { x: -81, z: 152, r: 21 }, // oduncu kampı
  { x: -113, z: 128, r: 9 }, // batı istifi
  { x: -40, z: 78, r: 12 }, // çadır kampı
  { x: -147, z: 64, r: 17 }, // değirmen
];
const cleared = (x: number, z: number, pad = 0) => CLEARINGS.some((c) => Math.hypot(x - c.x, z - c.z) < c.r + pad);

/** `r` yarıçaplı süsün kenarı yolun bütün kollarına, dereye ve sahnelere uzak mı? */
function free(track: Track, x: number, z: number, r: number) {
  return track.nearest(x, z).dist >= track.wallD + 1.5 + r && !inChannel(track, x, z, 8) && !cleared(x, z);
}

/**
 * Kamera kuralı: (x, z) noktasında `r` yarıçaplı bir şey en çok kaç metre olursa arabaları örtmez?
 * Kamera grubun gerisinde ~25° aşağı bakar; her yol noktasından geriye giden görüş ışınının altında kalınır.
 */
function viewCap(track: Track) {
  const rays: { x: number; z: number; y: number; bx: number; bz: number }[] = [];
  for (let s = 0; s < track.L; s += 4) {
    let tx = 0, tz = 0;
    for (let o = 2; o <= 38; o += 6) {
      const q = track.at(s + o);
      tx += q.tx * (1.2 - o / 50);
      tz += q.tz * (1.2 - o / 50);
    }
    const len = Math.hypot(tx, tz);
    const p = track.at(s);
    rays.push({ x: p.x, z: p.z, y: p.base, bx: -tx / len, bz: -tz / len });
  }
  return (x: number, z: number, y: number, r: number) => {
    let cap = 99;
    for (const q of rays) {
      const dx = x - q.x, dz = z - q.z;
      const back = dx * q.bx + dz * q.bz;
      if (back < 0 || back > 45) continue;
      if (Math.abs(dx * q.bz - dz * q.bx) > track.hw * 0.7 + r * 0.6) continue;
      cap = Math.min(cap, q.y + 1 + back * 0.46 - y);
    }
    return cap;
  };
}

// ------------------------------------------------------------------ ağaçlar

/** Huş: beyaz gövde, koyu boğumlar, sarımsı açık taç. */
function birchGeo() {
  const parts = [tint(new THREE.CylinderGeometry(0.26, 0.36, 5, 5).translate(0, 2.5, 0), '#e9e6da')];
  for (const y of [1.2, 2.6]) parts.push(tint(new THREE.CylinderGeometry(0.34, 0.35, 0.28, 5).translate(0, y, 0), '#4a4238'));
  parts.push(tint(new THREE.IcosahedronGeometry(1.8, 0).scale(1, 1.35, 1).translate(0, 5.9, 0), '#b4cf3e'));
  parts.push(tint(new THREE.IcosahedronGeometry(1.15, 0).translate(1, 4.7, 0.3), '#c9da52'));
  return merge(parts);
}

function trees(track: Track, root: THREE.Group) {
  const r = rng(11);
  const F = FOREST.foliage;
  const cap = viewCap(track);
  const colour = (h: number, s: number, l: number) => new THREE.Color().setHSL(h + r() * 0.04, s + r() * 0.15, l + r() * 0.1).multiplyScalar(1.5);
  /** Taç omza sarkmasın, görüşü kapatmasın: önce boyu kısaltır, yetmezse küçültür; sığmıyorsa false. */
  const fit = (t: Placement, radius: number, height: number, inner: boolean) => {
    if (!free(track, t.x, t.z, radius * t.s)) return false;
    const dist = track.nearest(t.x, t.z).dist;
    const max = Math.min(cap(t.x, t.z, t.y, radius * t.s), inner ? 4 : dist < 30 ? 9 : 99);
    t.sy = Math.max(0.55, Math.min(t.sy ?? 1, max / (height * t.s)));
    t.s = Math.min(t.s, max / (height * t.sy));
    return height * t.s * t.sy > 2.8;
  };

  // Sık çam duvarı: sarsılmış ızgara; yola yakın sıra gölge atar.
  const wall: Placement[] = [], back: Placement[] = [];
  const b = track.bounds;
  for (let gx = -40; gx < b.maxX + 45; gx += 4.4)
    for (let gz = b.minZ - 20; gz < b.maxZ + 45; gz += 4.4) {
      const x = gx + (r() - 0.5) * 3, z = gz + (r() - 0.5) * 3;
      const nr = track.nearest(x, z);
      const s = 0.72 + r() * 0.4, sy = 0.9 + r() * 0.4;
      if (nr.dist > 40 || !inPines(x, z, nr.s) || meadowAt(x, z) > 0.3) continue;
      const t: Placement = { x, z, y: track.terrainH(x, z) - 0.2, s, sy, ry: r() * 6.3, color: colour(F.h + 0.08, F.s + 0.1, F.l - 0.19) };
      if (fit(t, 2.75, 9.6, blocksAnyView(track, x, z))) (nr.dist < 18 ? wall : back).push(t);
    }

  // Uzak orman (gölge atmaz) ve pist kenarındaki seyrek çamlar; duvar ve kır bölgeleri hariç.
  const open = (x: number, z: number, nr: { s: number; dist: number }) => meadowAt(x, z) < 0.3 && !(nr.dist < 40 && inPines(x, z, nr.s));
  const far = scatter(track, r, 1000, 22, 230, (x, z, nr) => open(x, z, nr) && !blocksView(track, nr) && !inChannel(track, x, z, 8) && !cleared(x, z));
  const edge = scatter(track, r, 170, track.wallD + 3, track.wallD + 12, (x, z) => open(x, z, track.nearest(x, z)) && !blocksAnyView(track, x, z));
  for (const t of [...far, ...edge]) {
    t.s = 0.75 + r() * 0.6;
    t.sy = 0.85 + r() * 0.5;
    t.ry = r() * 6.3;
    t.color = colour(F.h, F.s, F.l);
  }
  const round = far.splice(0, Math.round(far.length * 0.12));
  const near = [...wall, ...edge.filter((t) => fit(t, 2.75, 9.6, false))];

  // Güneşli kır: yuvarlak ağaç ve huş öbekleri, arada tek tük uzak çam.
  const rounds: Placement[] = round, birches: Placement[] = [];
  const groves = scatter(track, r, 34, track.wallD + 8, 75, (x, z) => meadowAt(x, z) > 0.7);
  for (const [i, g] of groves.entries()) {
    const birch = i % 2 === 0;
    for (let k = 0; k < (birch ? 5 : 3); k++) {
      const x = g.x + (r() - 0.5) * 11, z = g.z + (r() - 0.5) * 11;
      const t: Placement = { x, z, y: track.terrainH(x, z) - 0.1, s: 0.8 + r() * 0.5, sy: 0.9 + r() * 0.3, ry: r() * 6.3 };
      t.color = birch ? colour(0.18, 0.1, 0.62) : colour(0.19, 0.6, 0.55);
      if (fit(t, birch ? 2.2 : 2.8, birch ? 8.4 : 7.4, blocksAnyView(track, x, z))) (birch ? birches : rounds).push(t);
    }
  }

  const windy = toonVC('vc', 'tree');
  // Düşükte seyrelme her yerden eşit olsun diye karıştır.
  const mix = (l: Placement[]) => l.map((t) => [r(), t] as const).sort((a, b) => a[0] - b[0]).map((a) => a[1]);
  root.add(lowKeep(instanced(pineGeo(), mix([...far, ...back]), windy), 0.5));
  root.add(lowKeep(instanced(roundTreeGeo(), mix(rounds), windy), 0.5));
  root.add(lowKeep(instanced(birchGeo(), mix(birches), windy), 0.5));
  const nm = instanced(pineGeo(), mix(near), windy);
  nm.castShadow = true;
  root.add(lowKeep(nm, 0.65));
}

/** Hattın kolları yakın: yalnız en yakın kola değil, yakındaki her kola göre virajın içi sayılır mı? */
function blocksAnyView(track: Track, x: number, z: number) {
  for (let s = 0; s < track.L; s += 4) {
    const p = track.at(s);
    const dist = Math.hypot(x - p.x, z - p.z);
    if (dist < 30 && blocksView(track, { s, d: (z - p.z) * p.tx - (x - p.x) * p.tz, dist })) return true;
  }
  return false;
}

// ------------------------------------------------------------------ kır çiçekleri

/** Çiçek öbeği: yedi büyük, yukarı bakan taç (renk örnekten). */
function clumpGeo() {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, d = i ? 0.45 + (i % 3) * 0.28 : 0;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.35 + (i % 3) * 0.12;
    parts.push(tint(new THREE.CircleGeometry(0.29, 6).rotateX(-Math.PI / 2).translate(x, h, z), '#ffffff'));
    parts.push(tint(new THREE.ConeGeometry(0.1, h, 3, 1, true).translate(x, h / 2, z), '#4e8a34'));
  }
  return merge(parts);
}

function meadowFlowers(track: Track, root: THREE.Group) {
  const r = rng(31);
  const colors = [0xffd23f, 0xffffff, 0xffe680, 0xf59ac8];
  const items: Placement[] = [];
  const patches = scatter(track, r, 46, track.wallD + 3, 50, (x, z) => meadowAt(x, z) > 0.6);
  for (const [i, p] of patches.entries()) {
    const color = new THREE.Color(colors[i % colors.length]);
    for (let k = 0; k < 7; k++) {
      const x = p.x + (r() - 0.5) * 9, z = p.z + (r() - 0.5) * 6;
      if (free(track, x, z, 1.4)) items.push({ x, z, y: track.terrainH(x, z), s: 0.9 + r() * 0.6, ry: r() * 6.3, color });
    }
  }
  root.add(lowKeep(instanced(clumpGeo(), items), 0.45));
}

// ------------------------------------------------------------------ sahneler

const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);

/** Üçgen kesitli beşik çatı: taban `y`de, sırt x boyunca. */
function roofGeo(w: number, h: number, d: number, y: number, c: string) {
  const g = new THREE.CylinderGeometry(1, 1, w, 3, 1).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2);
  // Üçgen: tepe +y, taban y = -0.5, z = ±0.866.
  return tint(g.scale(1, h / 1.5, d / 1.732).translate(0, y + h / 3, 0), c);
}

/** Su değirmeni (yerel +z dereye bakar; y = 0 kıyı). `bed` dere tabanı, `water` su yüzeyi. */
export function millGeo(bed: number, water: number) {
  const parts = [
    box(9, 0.8 - bed, 7, 0, (0.8 + bed) / 2, 0, '#a59e90'),
    box(9.4, 0.5, 7.4, 0, 0.75, 0, '#c4bdad'),
    box(7.4, 3.8, 5.6, 0, 2.9, 0, '#a8713f'),
    roofGeo(8.6, 3.2, 7.4, 4.8, '#8e3b2c'),
    box(1, 2.6, 1, 2.6, 6.6, -1.2, '#8d877b'),
    box(1.6, 2.5, 0.2, 2.3, 2.25, 2.85, '#4d2f1c'),
    box(1.4, 1.2, 0.2, -2.2, 3.3, 2.85, '#f2e2ae'),
    box(1.5, 1.4, 0.2, 0.4, 3.1, 2.85, '#f2e2ae'),
  ];
  for (const x of [-3.7, 3.7]) for (const z of [-2.8, 2.8]) parts.push(box(0.4, 3.8, 0.4, x, 2.9, z, '#5c3a22'));
  // Temel taşları.
  for (const [x, y, s] of [[-4.2, -1.5, 1.2], [3.4, -3.2, 1.5], [1.4, -1, 0.8], [4.4, -0.8, 1]]) parts.push(tint(rockGeo(x * 7).scale(s, s, s).translate(x, y, 3.4), '#8a857a'));
  // Çark: iki çember, on kol, yirmi kanat.
  const R = 4.1, cy = water + 3.1, wx = -2.9;
  for (const z of [3.9, 5.3]) {
    parts.push(tint(new THREE.TorusGeometry(R - 0.35, 0.28, 4, 20).translate(wx, cy, z), '#6b4224'));
    for (let i = 0; i < 5; i++) parts.push(tint(new THREE.BoxGeometry(0.34, (R - 0.35) * 2, 0.24).rotateZ((i / 5) * Math.PI).translate(wx, cy, z), '#d29a56'));
  }
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    parts.push(tint(new THREE.BoxGeometry(1, 0.22, 1.7).rotateZ(a).translate(wx + Math.cos(a) * R, cy + Math.sin(a) * R, 4.6), '#c08a48'));
  }
  parts.push(tint(new THREE.CylinderGeometry(0.6, 0.6, 3, 8).rotateX(Math.PI / 2).translate(wx, cy, 4.3), '#3f2a1a'));
  return merge(parts);
}

/** Kesik kütük (açık renk kesit). */
function stumpGeo() {
  return merge([
    tint(new THREE.CylinderGeometry(0.62, 0.82, 0.8, 8, 1, true).translate(0, 0.4, 0), '#6e4a2c'),
    tint(new THREE.CircleGeometry(0.62, 8).rotateX(-Math.PI / 2).translate(0, 0.8, 0), '#e8c48a'),
  ]);
}

/** Üçlü tomruk istifi (3-2-1), x boyunca 5 m. */
export function stackGeo() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [y, z] of [[0, -1.05], [0, 0], [0, 1.05], [0.9, -0.52], [0.9, 0.52], [1.8, 0]]) parts.push(logGeo(5).translate(0, y, z));
  for (const x of [-1.8, 1.8]) for (const z of [-1.75, 1.75]) parts.push(box(0.3, 1.5, 0.3, x, 0.75, z, '#4d2f1c'));
  return merge(parts);
}

function hutGeo() {
  const parts = [
    box(5.4, 2.3, 4, 0, 1.15, 0, '#9a6534'),
    roofGeo(6.2, 1.8, 5.2, 2.3, '#4f6b45'),
    box(1.2, 1.7, 0.2, -1.2, 0.85, 2.05, '#3f2a1a'),
    box(1.2, 0.9, 0.2, 1.3, 1.35, 2.05, '#f2e2ae'),
    box(0.7, 1.5, 0.7, 1.8, 3.2, -0.8, '#8d877b'),
  ];
  for (const y of [0.55, 1.15, 1.75]) parts.push(box(5.6, 0.14, 4.2, 0, y, 0, '#6e4a2c'));
  return merge(parts);
}

export function tentGeo(c: string) {
  /** Uçtaki üçgen yüz: yarı genişlik, tepe, x. */
  const gable = (w: number, h: number, x: number, col: string) => {
    const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, 0, w), new THREE.Vector3(x, 0, -w), new THREE.Vector3(x, h, 0)]);
    g.computeVertexNormals();
    return tint(g, col);
  };
  return merge([roofGeo(3.8, 2.5, 3.6, 0, c), gable(1.6, 2.2, 1.91, '#f6ecc8'), gable(0.8, 1.6, 1.93, '#3a2c22'), box(4.3, 0.14, 0.14, 0, 2.52, 0, '#4d2f1c')]);
}

export function fireGeo() {
  const parts = [
    tint(new THREE.ConeGeometry(0.65, 1.5, 6).translate(0, 0.75, 0), '#f07a24'),
    tint(new THREE.ConeGeometry(0.35, 1.1, 5).translate(0.25, 0.75, 0.2), '#ffd24a'),
  ];
  for (let i = 0; i < 7; i++) parts.push(tint(rockGeo(i).scale(0.35, 0.35, 0.35).translate(Math.cos(i * 0.9) * 1.05, 0.15, Math.sin(i * 0.9) * 1.05), '#8d877b'));
  return merge(parts);
}

/** Üç sahne, her biri tek merge: su değirmeni (atlamanın simgesi), oduncu kampı, çadır kampı. */
function scenes(track: Track, root: THREE.Group) {
  const add = (parts: THREE.BufferGeometry[]) => {
    const m = new THREE.Mesh(merge(parts), toonVC('vc'));
    m.castShadow = m.receiveShadow = true;
    m.userData.scene = true;
    root.add(m);
  };
  /** (x, z)'ye zemine oturtulmuş kopya. */
  const at = (g: THREE.BufferGeometry, x: number, z: number, ry = 0) => g.rotateY(ry).translate(x, track.terrainH(x, z) - 0.15, z);

  // Değirmen: derenin karşı kıyısında (atlayan araçların karşısında), batı ucuna doğru.
  for (const c of track.channels) {
    const along = -20, across = channelHalfW(c, -along) + 5.4; // çark suya değsin
    const x = c.x + c.tx * across - c.tz * along, z = c.z + c.tz * across + c.tx * along;
    const bank = track.terrainH(c.x + c.tx * (c.halfW + 9) - c.tz * along, c.z + c.tz * (c.halfW + 9) + c.tx * along);
    add([millGeo(c.bottom - bank, c.bottom + 2.2 - bank).scale(1.15, 1, 1.05).rotateY(Math.atan2(-c.tx, -c.tz)).translate(x, bank, z)]);
  }

  // Oduncu kampı: çamurlu virajın dışında; hepsi 4 m'nin altında.
  const camp = [at(hutGeo(), -80, 154, Math.PI - 0.15)];
  for (const [x, z, ry] of [[-92, 148, 0.45], [-68, 149, -0.35], [-113, 128, 1.25]]) camp.push(at(stackGeo(), x, z, ry));
  for (const [x, z, s] of [[-99, 143, 1.2], [-96, 155, 0.9], [-73, 147.5, 0.9], [-87, 160, 1.3], [-62, 156, 1], [-57, 149, 1.2], [-105, 138, 0.9], [-72, 161, 1.1], [-108, 147, 1], [-52, 143, 0.9]]) camp.push(at(stumpGeo().scale(s, s, s), x, z));
  // Baltalı kesme kütüğü ve devrik tomruklar.
  camp.push(at(merge([stumpGeo(), box(0.14, 1.5, 0.14, 0.15, 1.35, 0, '#d8b07a').rotateZ(0.25), box(0.6, 0.45, 0.14, 0, 0.95, 0, '#c9ced6')]), -86, 147));
  for (const [x, z, ry] of [[-101, 152, 2.2], [-60, 163, 0.3]]) camp.push(at(logGeo(6), x, z, ry));
  add(camp);

  // Çadır kampı: pistin ortasındaki boşlukta, ateş çevresinde.
  const tents = [
    at(tentGeo('#e8d8a8'), -45, 75, -0.7),
    at(tentGeo('#c8643c'), -35, 74, -1.15),
    at(fireGeo(), -40, 80),
    at(logGeo(3), -40, 84.3),
    at(logGeo(3), -44.5, 80.5, 1.4),
    at(stumpGeo(), -35.5, 82),
    at(stackGeo().scale(0.5, 0.6, 0.6), -48, 83, 0.9),
  ];
  add(tents);
}

// ------------------------------------------------------------------ yer süsleri

/** Yatık kütük (x ekseni boyunca, 1 m çap, `len` m), kesik uçlar açık. */
export function logGeo(len: number) {
  const bark = new THREE.CylinderGeometry(0.5, 0.55, len, 7).rotateZ(Math.PI / 2).translate(0, 0.5, 0);
  const capA = new THREE.CircleGeometry(0.48, 7).rotateY(Math.PI / 2).translate(len / 2 + 0.01, 0.5, 0);
  const capB = new THREE.CircleGeometry(0.48, 7).rotateY(-Math.PI / 2).translate(-len / 2 - 0.01, 0.5, 0);
  return merge([tint(bark, '#6e4a2c'), tint(capA, '#d8b07a'), tint(capB, '#d8b07a')]);
}

/** Kırmızı şapkalı mantar kümesi (üç mantar). */
function mushroomGeo() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z, s] of [[0, 0, 1], [0.55, 0.3, 0.7], [-0.4, 0.45, 0.55]] as const) {
    parts.push(tint(new THREE.CylinderGeometry(0.12 * s, 0.16 * s, 0.6 * s, 6).translate(x, 0.3 * s, z), '#f2ead8'));
    parts.push(tint(new THREE.SphereGeometry(0.42 * s, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, 0.58 * s, z), '#e0402e'));
  }
  return merge(parts);
}

function groundProps(track: Track, root: THREE.Group, ctx: DecorCtx) {
  const r = rng(23);
  // Kayalar ve çalılar.
  const rocks = scatter(track, r, 150, track.wallD + 2.5, 120).filter((t) => {
    t.s = 0.6 + r() * 2.2;
    t.ry = r() * 6;
    t.y -= 0.3;
    return free(track, t.x, t.z, 1.2 * t.s);
  });
  root.add(lowKeep(instanced(tint(rockGeo(5), '#9a9486'), rocks), 0.5));
  const bushes = scatter(track, r, 260, track.wallD + 2.2, 60).filter((t) => {
    t.s = 0.5 + r() * 0.8;
    t.ry = r() * 6;
    return free(track, t.x, t.z, 1.6 * t.s);
  });
  root.add(lowKeep(instanced(bushGeo(), bushes, toonVC('vc', 'tree')), 0.5));
  // Mantar kümeleri: yol kenarında, ağaç diplerinde.
  const shrooms = scatter(track, r, 110, track.wallD + 2.2, track.wallD + 14).filter((t) => {
    t.s = 0.8 + r() * 0.7;
    t.ry = r() * 6;
    return free(track, t.x, t.z, t.s);
  });
  root.add(lowKeep(instanced(mushroomGeo(), shrooms), 0.5));
  // Kütükler: rampaların iki yanında (kütük atlaması gibi okunsun) ve orman tabanında yatık.
  const logs: Placement[] = [];
  const along = (path: Track, s: number, d: number, s0: number) => {
    const p = path.at(s);
    const x = p.x - p.tz * d, z = p.z + p.tx * d;
    if (path.nearest(x, z).dist < path.wallD + 2.2 || inChannel(path, x, z, 8)) return; // komşu kola ve dereye taşmasın
    logs.push({ x, z, y: ctx.groundAt(x, z) - 0.15, s: s0, ry: -Math.atan2(p.tz, p.tx) + Math.PI / 2 + (r() - 0.5) * 0.3 });
  };
  for (const rp of track.ramps) for (const sg of [-1, 1]) along(track, rp.s1 - 1, sg * (track.wallD + 2.7), 0.9);
  const floor = scatter(track, r, 40, track.wallD + 4.5, 40, (x, z, nr) => free(track, x, z, 3.1) && !blocksView(track, nr));
  for (const t of floor) {
    t.s = 0.7 + r() * 0.5;
    t.ry = r() * 6.3;
    t.y -= 0.15;
    logs.push(t);
  }
  const lm = instanced(logGeo(5), logs);
  lm.castShadow = true;
  root.add(lowKeep(lm, 0.6));
  // Dere kenarı taşları: daralan su çizgisini izler.
  const creekRocks: Placement[] = [];
  for (const c of track.channels) {
    for (let i = 0; i < 22; i++) {
      const al = (r() * 2 - 1) * c.ext * 0.7;
      const across = (r() < 0.5 ? -1 : 1) * (channelHalfW(c, Math.abs(al)) + 2 + r() * 2.5);
      const x = c.x + c.tx * across - c.tz * al;
      const z = c.z + c.tz * across + c.tx * al;
      if (track.nearest(x, z).dist < track.wallD + 1.5 + 1.2 * 1.9 || cleared(x, z)) continue;
      creekRocks.push({ x, z, y: track.terrainH(x, z) + 0.2, s: 0.6 + r() * 1.3, ry: r() * 6 });
    }
  }
  root.add(lowKeep(instanced(tint(rockGeo(8), '#8a857a'), creekRocks), 0.7));
}
