// Kızıl Kanyon: kum tepeleri, kanyon duvarları, kaya kemeri ve yarık atlamalı çöl pisti.
import * as THREE from 'three';
import type { Track, TrackDef } from '../track';
import { blocksView, cactusGeo, instanced, merge, mesaGeo, rockGeo, scatter, tint } from '../props';
import { fbm, rng, smoothstep } from '../util';

const sandA = new THREE.Color('#e2ab6c');
const sandB = new THREE.Color('#f0c487');
const sandDark = new THREE.Color('#c98d52');
const cliff = [new THREE.Color('#b5532e'), new THREE.Color('#cf7142'), new THREE.Color('#9a4426'), new THREE.Color('#d98a52')];
const crackFloor = new THREE.Color('#6e3420');
const roadSide = new THREE.Color('#d49a62');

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
  env: {
    skyTop: 0x3f86d4,
    skyHorizon: 0xf7d6a4,
    fog: 0xf0cd98,
    fogNear: 110,
    fogFar: 560,
    sun: 0xffdcaa,
    sunIntensity: 2.0,
    sunDir: [-0.5, 0.9, 0.35],
    hemiSky: 0xffe6c2,
    hemiGround: 0xa0603a,
    hemiIntensity: 1.1,
    road: 0xa8714a,
    roadDark: 0x7a4a2c,
    shoulder: 0xd9a46c,
    wall: 0xb8754a,
    wallPost: 0x8f4a2c,
    dust: 0xe4b47e,
    far: 0xc8875a,
  },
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
  decorate(track, root, low) {
    const r = rng(23);
    const k = low ? 0.5 : 1;
    const cacti = scatter(track, r, Math.round(260 * k), track.wallD + 3, 200, (x, z, nr) => !blocksView(track, nr) && !inCanyon(track, nr.s));
    for (const t of cacti) {
      t.s = 0.7 + r() * 0.6;
      t.ry = r() * 6.3;
    }
    root.add(instanced(cactusGeo(), cacti));
    const rocks = scatter(track, r, Math.round(220 * k), track.wallD + 2, 160);
    for (const t of rocks) {
      t.s = 0.6 + r() * 2.6;
      t.ry = r() * 6;
      t.y -= 0.4;
      t.color = new THREE.Color(1, 0.9 + r() * 0.2, 0.85 + r() * 0.2);
    }
    root.add(instanced(tint(rockGeo(4), '#b0623a'), rocks));
    // Uzakta mesalar (kaya sütunları).
    const mesas = scatter(track, r, Math.round(46 * k), 70, 260, (x, z, nr) => !blocksView(track, nr));
    for (const t of mesas) {
      t.s = 9 + r() * 14;
      t.sy = 1.2 + r() * 1.8;
      t.ry = r() * 6;
      t.y -= 2;
    }
    root.add(instanced(mesaGeo(), mesas));
    // Kuru çalı.
    const shrubs = scatter(track, r, Math.round(200 * k), track.wallD + 1.5, 70);
    for (const t of shrubs) {
      t.s = 0.35 + r() * 0.4;
      t.ry = r() * 6;
    }
    root.add(instanced(tint(rockGeo(2).scale(1.2, 1.1, 1.2).translate(0, 0.5, 0), '#8f8a4a'), shrubs));

    // Kaya kemeri: kanyonun içinde yolun üstünden geçer.
    const archS = track.sOf(8, 0);
    const p = track.at(archS);
    const span = track.wallD + 4;
    const arch = new THREE.Mesh(
      merge([
        tint(new THREE.TorusGeometry(span, 2.6, 5, 14, Math.PI), '#b5532e'),
        tint(new THREE.TorusGeometry(span + 1.2, 1.4, 4, 12, Math.PI).translate(0, 0.6, 0.8), '#cf7142'),
      ]),
      new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
    );
    arch.scale.set(1, 1.25, 1);
    arch.position.set(p.x, p.base - 1.5, p.z);
    // Torus xy düzleminde; kemer pist teğetine dik dursun.
    arch.rotation.y = -Math.atan2(p.tz, p.tx) + Math.PI / 2;
    root.add(arch);
  },
};
