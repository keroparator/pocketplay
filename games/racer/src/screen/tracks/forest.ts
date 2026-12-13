// Kozalak Korusu: sık çam ormanı. Uzun giriş düzlüğü (rüzgâr tüneli), çamurlu viraj içleri ve dışları
// (yolun bir yanı çamur, öbür yanı temiz; botlar temiz yandan geçer), kütük rampası, batı derenin
// atlaması, şikan, ikinci dereyi köprüyle geçen U dolanması ve onu kesen orman patikası.
// U'nun virajları yumuşak (eğrilik ≤ ~0,04): keskin S'lerde botlar uzun drift edip sürünüyordu.
// Dere tek kanal gibi görünsün diye köprünün ve patika boşluğunun kanalları aynı çizgide ve aynı
// genişlikte (köprü boyu = boşluk boyu + 9); köprü suyu boşluk suyundan biraz yüksek (üst üste binmesin).
import * as THREE from 'three';
import type { DecorCtx, Track, TrackDef } from '../track';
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

/** Dere atlaması (patika) ve köprü (ana yol) aynı dereyi geçer. */
const CREEK_GAP = 13;

export const forest: TrackDef = {
  info: { id: 'forest', title: 'Kozalak Korusu', sub: 'Çam ormanı · çamur, kütük rampası, dere atlayan patika' },
  halfWidth: 7.5,
  points: [
    [0, 0, 0], // 0 başlangıç, giriş düzlüğü (doğu)
    [90, 0, 0],
    [170, 0, 0],
    [205, 0, 0], // 3 sağ viraj (güney), içi çamur
    [227, 8, 0.3],
    [235, 30, 0.6],
    [235, 80, 1.5], // 6 kütük rampası
    [228, 100, 2], // 7 sol-sağ kıvrım
    [218, 120, 2.5],
    [218, 145, 3],
    [215, 170, 3], // 10 sağ viraj (batı), dışı çamur
    [200, 187, 2.6],
    [175, 192, 2.2],
    [125, 192, 1.6], // 13 ana yol sola kıvrılıp dereye iner; patika düz gider
    [106, 202, 1.2],
    [90, 215, 0.7],
    [74, 219, 0.4], // 16 köprü (dip düzlüğü)
    [55, 219, 0.4],
    [40, 215, 0.6],
    [24, 202, 0.9],
    [5, 192, 1], // 20 yollar birleşir
    [-18, 190, 1],
    [-45, 190, 1],
    [-66, 182, 1], // 23 sağ viraj (kuzey)
    [-72, 160, 1.2],
    [-72, 118, 1.8], // 25 dere atlaması
    [-56, 95, 2], // 26 şikan, çamur
    [-56, 72, 1.6],
    [-72, 50, 1.2],
    [-72, 30, 1], // 29 sağ viraj (doğu)
    [-65, 8, 0.5],
    [-46, 0, 0],
  ],
  features: [
    { kind: 'items', at: 1, off: -30 },
    { kind: 'mud', at: 4, off: -14, len: 30, d: 4.7, w: 9.4 },
    { kind: 'ramp', at: 6, off: -22, len: 11, h: 1.9 },
    { kind: 'items', at: 9, off: -10 },
    { kind: 'mud', at: 10, off: -4, len: 30, d: -6.6, w: 5.6 },
    { kind: 'bridge', at: 16, off: 9 - (CREEK_GAP + 9) / 2, len: CREEK_GAP + 9 },
    { kind: 'items', at: 22, off: 0 },
    { kind: 'gap', at: 25, off: -22, len: 9, h: 1.8, water: true },
    { kind: 'items', at: 25, off: 6 },
    { kind: 'mud', at: 26, off: -4, len: 26, d: 4.7, w: 9.4 },
  ],
  // Orman patikası: ana yol sola kıvrılıp dereyi köprüden geçerken patika sağdan düz gider, dereyi
  // rampayla atlar (en az ~18 m/s gerekir; yavaş gelen ya da rampadan önceki çamura giren dereye düşer),
  // inişten hemen sonra dar bir S ile ana yola döner. Dar (ana yolun %40'ı). Kazanç (13 Aralık 2026,
  // fprobe): ideal hız profiliyle ~0,6 sn; 8 botta bölüm ortalaması ana yol 7,1, patika 6,6 sn.
  shortcuts: [
    {
      from: { at: 13, off: 2, d: 4.5 },
      to: { at: 20, off: 2, d: 4.5 },
      via: [
        [100, 187.5, 1.15],
        [65, 187.5, 1.15],
        [52, 187.3, 1.15],
        [37, 183.5, 1.1],
        [20, 188, 1],
      ],
      halfWidth: 3,
      features: [
        // Rampadan önce sol yarıda çamur: içinden geçen hızını kaybeder, dereyi atlayamaz.
        { kind: 'mud', at: 3, off: -34, len: 14, d: -2.7, w: 4.2 },
        { kind: 'gap', at: 3, off: -CREEK_GAP / 2, len: CREEK_GAP, water: true },
      ],
    },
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
  const tunnel = scatter(track, r, 320, track.wallD + 2.5, track.wallD + 9, (x, z, nr) => !inChannel(track, x, z, 10) && !blocksView(track, nr));
  // Patika: iki yanı sık, alçak çam (dar geçişi okutur; kamera üstten görür).
  const path: Placement[] = [];
  for (const br of track.branches) {
    const p = br.path;
    for (let s = br.uA + 3; s < br.uB - 3; s += 3.2 + r() * 1.5) {
      const q = p.at(s);
      if (inChannel(track, q.x, q.z, 1)) continue;
      for (const side of [-1, 1]) {
        const dist = p.wallD + 1.6 + r() * 2.5;
        const x = q.x - q.tz * dist * side, z = q.z + q.tx * dist * side;
        if (track.nearest(x, z).dist < track.wallD + 1.5) continue;
        path.push({ x, z, y: track.terrainH(x, z), s: 0.55 + r() * 0.25 });
      }
    }
  }
  for (const t of [...far, ...tunnel, ...path]) {
    t.s = t.s === 1 ? 0.8 + r() * 0.7 : t.s;
    t.sy = 0.85 + r() * 0.5;
    t.ry = r() * 6.3;
    t.color = new THREE.Color().setHSL(F.h + r() * 0.06, F.s + r() * 0.2, F.l + r() * 0.14).multiplyScalar(1.5);
  }
  const round = far.splice(0, Math.round(far.length * 0.18));
  const windy = toonVC('vc', 'tree');
  root.add(lowKeep(instanced(pineGeo(), far, windy), 0.5));
  root.add(lowKeep(instanced(roundTreeGeo(), round, windy), 0.5));
  // Patika ağaçları önde: düşük kalitede `lowKeep` baştakileri bırakır, patika okunur kalsın.
  const near = instanced(pineGeo(), [...path, ...tunnel], windy);
  near.castShadow = true;
  root.add(lowKeep(near, 0.6));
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
  // Patika girişi: kütük kemer (ana yoldan okunur: "buradan da gidilir").
  for (const br of track.branches) {
    const p = br.path;
    const w = p.wallD + 0.4;
    // Ağızdan sonra, iki direği de ana yolun bariyeri dışında kalan ilk nokta.
    let u = br.uA + 4;
    const clear = (u: number) => {
      const q = p.at(u);
      return [-1, 1].every((sg) => track.nearest(q.x - q.tz * w * sg, q.z + q.tx * w * sg).dist > track.wallD + 1);
    };
    while (u < br.uB - 20 && !clear(u)) u += 1;
    const q = p.at(u);
    const post = new THREE.CylinderGeometry(0.35, 0.42, 5.2, 7);
    const beam = new THREE.CylinderGeometry(0.38, 0.38, w * 2 + 1.4, 7).rotateX(Math.PI / 2).translate(0, 5.0, 0);
    const parts = [
      tint(post.clone().translate(0, 2.6, w), '#6e4a2c'),
      tint(post.clone().translate(0, 2.6, -w), '#6e4a2c'),
      tint(beam, '#7d5634'),
      tint(new THREE.ConeGeometry(0.9, 1.4, 6).translate(0, 6.1, 0), '#3a8a44'),
    ];
    const arch = new THREE.Mesh(merge(parts), toonVC('vc'));
    arch.position.set(q.x, ctx.groundAt(q.x, q.z) - 0.1, q.z);
    arch.rotation.y = -Math.atan2(q.tz, q.tx);
    arch.castShadow = true;
    root.add(arch);
  }
  // Dere kenarı taşları.
  const creekRocks: Placement[] = [];
  for (const c of track.channels) {
    for (let i = 0; i < 22; i++) {
      const al = (r() * 2 - 1) * c.ext;
      const across = (r() < 0.5 ? -1 : 1) * (c.halfW + r() * 3);
      const x = c.x + c.tx * across - c.tz * al;
      const z = c.z + c.tz * across + c.tx * al;
      if (track.nearest(x, z).dist < track.wallD + 2 || !track.clearOfBranches(x, z, 1.5)) continue;
      creekRocks.push({ x, z, y: track.terrainH(x, z) + 0.2, s: 0.6 + r() * 1.3, ry: r() * 6 });
    }
  }
  root.add(lowKeep(instanced(tint(rockGeo(8), '#8a857a'), creekRocks), 0.7));
}
