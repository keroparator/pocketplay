// Kızıl Kanyon: kum tepeleri, kanyon duvarları, kaya kemeri ve yarık atlamalı çöl pisti.
import * as THREE from 'three';
import type { Track, TrackDef } from '../track';
import { blocksView, cactusGeo, instanced, merge, mesaGeo, rockGeo, scatter, tint } from '../props';
import { DESERT } from '../env/biomes';
import { lowKeep } from '../env/decor';
import { toon, toonVC } from '../env/toon';
import { fbm, rng, smoothstep } from '../util';

const G = DESERT.ground;
const sandA = new THREE.Color(G.a);
const sandB = new THREE.Color(G.b);
const sandDark = new THREE.Color(G.dark);
const cliff = [new THREE.Color(G.rock), new THREE.Color('#d8784a'), new THREE.Color('#a84a2a'), new THREE.Color('#e4925a')];
const crackFloor = new THREE.Color(G.low);
const roadSide = new THREE.Color(G.edge);

/** Kanyon bölümleri (kontrol noktası aralıkları). */
const CANYONS: [number, number][] = [
  [6, 10],
  [13, 15],
];
const inCanyon = (track: Track, s: number) => CANYONS.some(([a, b]) => track.inCp(s, a, b));
/** Kanyon girişinde duvar yumuşakça yükselsin diye 0..1 ağırlık. */
function canyonW(track: Track, s: number) {
  let w = 0;
  for (let o = -40; o <= 40; o += 10) if (inCanyon(track, s + o)) w += 1 / 9;
  return w;
}

export const desert: TrackDef = {
  info: { id: 'desert', title: 'Kızıl Kanyon', sub: 'Çöl · kum tepeleri, kanyon ve yarık atlaması' },
  halfWidth: 8.5,
  points: [
    [0, 0, 0],
    [90, 0, 0],
    [180, -10, 3],
    [260, -40, 6],
    [330, -30, 4],
    [380, 20, 2],
    [390, 90, 0],
    [360, 150, -2],
    [300, 170, -3],
    [240, 200, -2],
    [220, 260, 0],
    [250, 320, 2],
    [220, 380, 3],
    [150, 390, 2],
    [80, 370, 0],
    [20, 380, -1],
    [-40, 340, 0],
    [-60, 270, 2],
    [-40, 200, 4],
    [-60, 130, 3],
    [-55, 60, 1],
    [-35, 15, 0],
  ],
  features: [
    { kind: 'items', at: 1, off: 30 },
    { kind: 'ramp', at: 3, off: 22, len: 12, h: 2.4 },
    { kind: 'items', at: 7, off: 10 },
    { kind: 'boost', at: 9, off: 0, d: 0 },
    { kind: 'gap', at: 13, off: 30, len: 15, h: 2.3 },
    { kind: 'items', at: 15, off: 10 },
    { kind: 'ramp', at: 18, off: -10, len: 10, h: 1.8 },
    { kind: 'items', at: 19, off: 20 },
    { kind: 'boost', at: 21, off: 0, d: 0 },
  ],
  env: DESERT,

  terrain(x, z, near, track) {
    const ridge = 1 - Math.abs(fbm(x / 55, z / 55));
    const dunes = (ridge * ridge * 9 - 3) * smoothstep(12, 45, near.dist);
    const out = Math.max(0, near.dist - 13);
    let h = near.baseY + Math.min(out * 0.06, 9) + dunes + fbm(x / 14, z / 14) * 0.8;
    const cw = canyonW(track, near.s);
    if (cw > 0) {
      const wall = 17 + fbm(x / 20, z / 20) * 5;
      const rise = smoothstep(track.wallD + 3, track.wallD + 10, near.dist);
      // Basamaklı kaya duvarı.
      const stepH = Math.floor((rise * wall) / 3.2) * 3.2;
      h = Math.max(h, near.baseY - 0.5 + stepH * cw);
    }
    return h;
  },
  terrainColor(x, z, h, slope, near, out) {
    out.copy(sandA).lerp(sandB, fbm(x / 30, z / 30) * 0.5 + 0.5);
    if (fbm(x / 8, z / 8) > 0.3) out.lerp(sandDark, 0.35);
    if (near.dist < 13) out.lerp(roadSide, 0.5);
    if (slope > 0.5) out.copy(cliff[Math.abs(Math.floor(h / 2.2)) % 4]);
    if (h < near.baseY - 3) out.lerp(crackFloor, smoothstep(-3, -8, h - near.baseY));
  },
  decorate(track, root) {
    const r = rng(23);
    const cacti = scatter(track, r, 260, track.wallD + 3, 200, (x, z, nr) => !blocksView(track, nr) && !inCanyon(track, nr.s));
    for (const t of cacti) {
      t.s = 0.7 + r() * 0.6;
      t.ry = r() * 6.3;
    }
    const cac = instanced(cactusGeo(), cacti);
    // Kaktüs sallanmaz; kuru çalı rüzgârda.
    root.add(lowKeep(cac, 0.5));
    const rocks = scatter(track, r, 220, track.wallD + 2, 160);
    for (const t of rocks) {
      t.s = 0.6 + r() * 2.6;
      t.ry = r() * 6;
      t.y -= 0.4;
      t.color = new THREE.Color(1, 0.9 + r() * 0.2, 0.85 + r() * 0.2);
    }
    root.add(lowKeep(instanced(tint(rockGeo(4), '#c06c40'), rocks), 0.5));
    // Uzakta mesalar (kaya sütunları).
    const mesas = scatter(track, r, 46, 70, 260, (x, z, nr) => !blocksView(track, nr));
    for (const t of mesas) {
      t.s = 9 + r() * 14;
      t.sy = 1.2 + r() * 1.8;
      t.ry = r() * 6;
      t.y -= 2;
    }
    root.add(lowKeep(instanced(mesaGeo(), mesas), 0.7));
    // Kuru çalı.
    const shrubs = scatter(track, r, 200, track.wallD + 1.5, 70);
    for (const t of shrubs) {
      t.s = 0.35 + r() * 0.4;
      t.ry = r() * 6;
    }
    root.add(lowKeep(instanced(tint(rockGeo(2).scale(1.2, 1.1, 1.2).translate(0, 0.5, 0), '#a39a50'), shrubs, toonVC('vc', 'grass')), 0.5));

    // Kaya kemeri: kanyonun içinde yolun üstünden geçer.
    const archS = track.sOf(8, 0);
    const p = track.at(archS);
    const span = track.wallD + 4;
    const arch = new THREE.Mesh(
      merge([
        tint(new THREE.TorusGeometry(span, 2.6, 5, 14, Math.PI), '#b5532e'),
        tint(new THREE.TorusGeometry(span + 1.2, 1.4, 4, 12, Math.PI).translate(0, 0.6, 0.8), '#cf7142'),
      ]),
      toon({ vertexColors: true, flat: true }),
    );
    arch.castShadow = true;
    arch.scale.set(1, 1.25, 1);
    arch.position.set(p.x, p.base - 1.5, p.z);
    // Torus xy düzleminde; kemer pist teğetine dik dursun.
    arch.rotation.y = -Math.atan2(p.tz, p.tx) + Math.PI / 2;
    root.add(arch);
  },
};
