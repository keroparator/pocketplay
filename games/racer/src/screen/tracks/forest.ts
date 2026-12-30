// Kozalak Korusu: sık çam ormanı. Dar (14 m), bol virajlı hat; bütün virajlar ARC_R (path.ts) yarıçaplı.
// Uzun düzlükte dere atlaması (hemen ardından 180° viraj: rampa düzlüğün başında), ikinci 150°'lik virajın
// iç (sağ) yarısında çamur. Kestirme ve köprü yok. Yol dereye doğru ~3 m yumuşakça iner, sonra geri çıkar.
import * as THREE from 'three';
import type { DecorCtx, Track, TrackDef } from '../track';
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
    if (near.dist < 12.5) out.lerp(dirt, 0.45);
    if (h < near.baseY - 2.5) out.lerp(mud, smoothstep(-2.5, -5, h - near.baseY));
    if (slope > 0.55) out.lerp(rock, smoothstep(0.55, 1.1, slope));
  },
  decorate(track, root, ctx) {
    trees(track, root);
    groundProps(track, root, ctx);
  },
};

// ------------------------------------------------------------------ ağaçlar

function trees(track: Track, root: THREE.Group) {
  const r = rng(11);
  const F = FOREST.foliage;
  // Uzak orman (gölge atmaz; düşükte yarısı).
  const far = scatter(track, r, 1400, 22, 230, (x, z, nr) => !blocksView(track, nr) && !inChannel(track, x, z));
  // Ağaç tüneli: pistin hemen kenarı, virajın içi hariç (gölge atar).
  const tunnel = scatter(track, r, 320, track.wallD + 2.5, track.wallD + 9, (x, z) => !inChannel(track, x, z, 10) && !blocksAnyView(track, x, z));
  for (const t of [...far, ...tunnel]) {
    t.s = t.s === 1 ? 0.8 + r() * 0.7 : t.s;
    t.sy = 0.85 + r() * 0.5;
    t.ry = r() * 6.3;
    t.color = new THREE.Color().setHSL(F.h + r() * 0.06, F.s + r() * 0.2, F.l + r() * 0.14).multiplyScalar(1.5);
  }
  const round = far.splice(0, Math.round(far.length * 0.18));
  const windy = toonVC('vc', 'tree');
  root.add(lowKeep(instanced(pineGeo(), far, windy), 0.5));
  root.add(lowKeep(instanced(roundTreeGeo(), round, windy), 0.5));
  const near = instanced(pineGeo(), tunnel, windy);
  near.castShadow = true;
  root.add(lowKeep(near, 0.6));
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

// ------------------------------------------------------------------ yer süsleri

/** Yatık kütük (x ekseni boyunca, 1 m çap, `len` m), kesik uçlar açık. */
function logGeo(len: number) {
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
  const rocks = scatter(track, r, 150, track.wallD + 2, 120);
  for (const t of rocks) {
    t.s = 0.6 + r() * 2.2;
    t.ry = r() * 6;
    t.y -= 0.3;
  }
  root.add(lowKeep(instanced(tint(rockGeo(5), '#9a9486'), rocks), 0.5));
  const bushes = scatter(track, r, 260, track.wallD + 1.5, 60, (x, z) => !inChannel(track, x, z, 2));
  for (const t of bushes) {
    t.s = 0.5 + r() * 0.8;
    t.ry = r() * 6;
  }
  root.add(lowKeep(instanced(bushGeo(), bushes, toonVC('vc', 'tree')), 0.5));
  // Mantar kümeleri: yol kenarında, ağaç diplerinde.
  const shrooms = scatter(track, r, 110, track.wallD + 1.2, track.wallD + 14, (x, z) => !inChannel(track, x, z, 2));
  for (const t of shrooms) {
    t.s = 0.8 + r() * 0.7;
    t.ry = r() * 6;
  }
  root.add(lowKeep(instanced(mushroomGeo(), shrooms), 0.5));
  // Kütükler: rampaların iki yanında (kütük atlaması gibi okunsun) ve orman tabanında yatık.
  const logs: Placement[] = [];
  const along = (path: Track, s: number, d: number, s0: number) => {
    const p = path.at(s);
    const x = p.x - p.tz * d, z = p.z + p.tx * d;
    if (path.nearest(x, z).dist < path.wallD + 1.5) return; // komşu kola taşmasın
    logs.push({ x, z, y: ctx.groundAt(x, z) - 0.15, s: s0, ry: -Math.atan2(p.tz, p.tx) + Math.PI / 2 + (r() - 0.5) * 0.3 });
  };
  for (const rp of track.ramps) for (const sg of [-1, 1]) along(track, rp.s1 - 1, sg * (track.wallD + 2.4), 0.9);
  const floor = scatter(track, r, 40, track.wallD + 4, 40, (x, z, nr) => !inChannel(track, x, z, 2) && !blocksView(track, nr));
  for (const t of floor) {
    t.s = 0.7 + r() * 0.5;
    t.ry = r() * 6.3;
    t.y -= 0.15;
    logs.push(t);
  }
  const lm = instanced(logGeo(5), logs);
  lm.castShadow = true;
  root.add(lowKeep(lm, 0.6));
  // Dere kenarı taşları.
  const creekRocks: Placement[] = [];
  for (const c of track.channels) {
    for (let i = 0; i < 22; i++) {
      const al = (r() * 2 - 1) * c.ext;
      const across = (r() < 0.5 ? -1 : 1) * (c.halfW + r() * 3);
      const x = c.x + c.tx * across - c.tz * al;
      const z = c.z + c.tz * across + c.tx * al;
      if (track.nearest(x, z).dist < track.wallD + 2) continue;
      creekRocks.push({ x, z, y: track.terrainH(x, z) + 0.2, s: 0.6 + r() * 1.3, ry: r() * 6 });
    }
  }
  root.add(lowKeep(instanced(tint(rockGeo(8), '#8a857a'), creekRocks), 0.7));
}
