// Çam Vadisi: yeşil tepeler arasında, dere köprüsü ve dere atlamalı orman pisti.
import * as THREE from 'three';
import type { TrackDef } from '../track';
import { blocksView, bushGeo, inChannel, instanced, pineGeo, rockGeo, roundTreeGeo, scatter, tint } from '../props';
import { FOREST } from '../env/biomes';
import { lowKeep } from '../env/decor';
import { toonVC } from '../env/toon';
import { fbm, rng, smoothstep } from '../util';

const G = FOREST.ground;
const grassA = new THREE.Color(G.a);
const grassB = new THREE.Color(G.b);
const grassDark = new THREE.Color(G.dark);
const rock = new THREE.Color(G.rock);
const mud = new THREE.Color(G.low);
const dirt = new THREE.Color(G.edge);

export const forest: TrackDef = {
  info: { id: 'forest', title: 'Çam Vadisi', sub: 'Çam ormanı · tepeler, köprü ve dere atlaması' },
  halfWidth: 7.5,
  points: [
    [0, 0, 0],
    [70, -4, 0],
    [140, -6, 2],
    [205, 6, 5],
    [255, 40, 6],
    [275, 100, 4],
    [262, 160, 1],
    [225, 205, 0],
    [220, 260, 1],
    [255, 305, 2],
    [240, 360, 1],
    [185, 380, 0],
    [120, 378, -1],
    [60, 390, 0],
    [15, 360, 2],
    [20, 300, 4],
    [30, 230, 6],
    [30, 165, 4],
    [5, 115, 2],
    [-40, 75, 1],
    [-35, 25, 0],
  ],
  features: [
    { kind: 'items', at: 1, off: 20 },
    { kind: 'ramp', at: 5, off: 18, len: 11, h: 1.9 },
    { kind: 'items', at: 8, off: 5 },
    { kind: 'bridge', at: 11, off: 8, len: 26 },
    { kind: 'items', at: 15, off: 0 },
    { kind: 'gap', at: 16, off: 28, len: 13, water: true },
    { kind: 'boost', at: 20, off: 5, d: 0 },
  ],
  env: FOREST,

  terrain(x, z, near) {
    const out = Math.max(0, near.dist - 12);
    const valley = Math.min(out * 0.13, 16);
    const hills = fbm(x / 70, z / 70) * 9 * smoothstep(10, 60, near.dist);
    const bumps = fbm(x / 17 + 3, z / 17) * 1.4;
    return near.baseY + valley + hills + bumps;
  },
  terrainColor(x, z, h, slope, near, out) {
    const n = fbm(x / 23, z / 23) * 0.5 + 0.5;
    out.copy(grassA).lerp(grassB, n);
    if (fbm(x / 9, z / 9) > 0.3) out.lerp(grassDark, 0.55);
    if (near.dist < 12.5) out.lerp(dirt, 0.45);
    if (h < near.baseY - 2.5) out.lerp(mud, smoothstep(-2.5, -5, h - near.baseY));
    if (slope > 0.55) out.lerp(rock, smoothstep(0.55, 1.1, slope));
  },
  decorate(track, root) {
    const r = rng(11);
    const F = FOREST.foliage;
    // Uzak orman (gölge atmaz; düşükte yarısı).
    const farTrees = scatter(track, r, 1300, 22, 230, (x, z, nr) => !blocksView(track, nr) && !inChannel(track, x, z));
    // Ağaç tüneli: düz kısımlarda pistin hemen kenarı (köprü ve atlama hariç); gölge atar.
    const tunnel = scatter(track, r, 260, track.wallD + 2.5, track.wallD + 9, (x, z, nr) => {
      if (inChannel(track, x, z, 10)) return false;
      if (blocksView(track, nr)) return false;
      const p = track.at(nr.s);
      return Math.abs(p.k) < 0.012;
    });
    for (const t of [...farTrees, ...tunnel]) {
      t.s = 0.8 + r() * 0.7;
      t.sy = 0.85 + r() * 0.5;
      t.ry = r() * 6.3;
      t.color = new THREE.Color().setHSL(F.h + r() * 0.06, F.s + r() * 0.2, F.l + r() * 0.14).multiplyScalar(1.5);
    }
    const round = farTrees.splice(0, Math.round(farTrees.length * 0.2));
    const windy = toonVC('vc', 'tree');
    root.add(lowKeep(instanced(pineGeo(), farTrees, windy), 0.5));
    root.add(lowKeep(instanced(roundTreeGeo(), round, windy), 0.5));
    const near = instanced(pineGeo(), tunnel, windy);
    near.castShadow = true;
    root.add(lowKeep(near, 0.6));
    // Kayalar ve çalılar.
    const rocks = scatter(track, r, 160, track.wallD + 2, 120);
    for (const t of rocks) {
      t.s = 0.6 + r() * 2.2;
      t.ry = r() * 6;
      t.y -= 0.3;
    }
    root.add(lowKeep(instanced(tint(rockGeo(5), '#9a9486'), rocks), 0.5));
    const bushes = scatter(track, r, 240, track.wallD + 1.5, 60, (x, z) => !inChannel(track, x, z, 2));
    for (const t of bushes) {
      t.s = 0.5 + r() * 0.8;
      t.ry = r() * 6;
    }
    root.add(lowKeep(instanced(bushGeo(), bushes, toonVC('vc', 'tree')), 0.5));
    // Dere kenarı taşları.
    const creekRocks = [];
    for (const c of track.channels) {
      for (let i = 0; i < 26; i++) {
        const along = (r() * 2 - 1) * c.ext;
        const across = (r() < 0.5 ? -1 : 1) * (c.halfW + r() * 3);
        const x = c.x + c.tx * across - c.tz * along;
        const z = c.z + c.tz * across + c.tx * along;
        if (track.nearest(x, z).dist < track.wallD + 2) continue;
        creekRocks.push({ x, z, y: track.terrainH(x, z) + 0.2, s: 0.6 + r() * 1.3, ry: r() * 6 });
      }
    }
    root.add(instanced(tint(rockGeo(8), '#8a857a'), creekRocks));
  },
};
