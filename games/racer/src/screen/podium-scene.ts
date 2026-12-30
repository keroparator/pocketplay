// Kürsünün arkası: tribün, seyirciler, pankart ve son pistin temasına göre uzak sahne (liman / orman /
// dağ köyü). Geometriler pist modüllerinden; tema başına bir kez kurulur ve saklanır (atılmaz).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PLAYER_COLORS } from '@pocketplay/protocol';
import { CITY, FOREST, SNOW } from './env/biomes';
import { mountains } from './env/sky';
import { toon, toonVC } from './env/toon';
import { instanced, merge, pineGeo, roundTreeGeo, tint, type Placement } from './props';
import type { Env } from './track';
import { box, CRATE_COLORS, craneGeo, crateGeo, shipGeo } from './tracks/city';
import { fireGeo, logGeo, millGeo, stackGeo, tentGeo } from './tracks/forest';
import { cabinGeo, snowman, snowPineGeo, woodPile, xmasTree } from './tracks/snow';
import { rng } from './util';
import { bannerTex } from './world';

export interface Backdrop {
  root: THREE.Group;
  /** Kürsü zemininin rengi. */
  ground: number;
}

type Geo = THREE.BufferGeometry;
type Kind = 'city' | 'forest' | 'snow';

const cache = new Map<Kind, Backdrop>();
/** Seyircilerin zıplama saati (yalnız vertex shader). */
const clock = { value: 0 };

export function tickBackdrop(t: number) {
  clock.value = t;
}

export function backdrop(env: Env | undefined): Backdrop {
  const kind: Kind = env === CITY ? 'city' : env === SNOW ? 'snow' : 'forest';
  let b = cache.get(kind);
  if (!b) {
    const root = new THREE.Group();
    const parts: Geo[] = [];
    const ground = { city: city, forest: forest, snow: snow }[kind](root, parts);
    stand(root, parts, kind);
    root.add(new THREE.Mesh(merge(parts), toonVC()));
    b = { root, ground };
    cache.set(kind, b);
  }
  return b;
}

/** Kürsünün yere basma gölgesi (yumuşak saydam disk). */
export function groundShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 40, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.42)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
  return new THREE.Mesh(new THREE.PlaneGeometry(25, 25).rotateX(-Math.PI / 2).translate(0, 0.05, 0), mat);
}

// ------------------------------------------------------------------ ortak: tribün, seyirciler, pankart

/** Seyirci: gövde + yuvarlak kafa (renk örnekten; gövde biraz koyu). */
function fanGeo() {
  return merge([
    tint(new THREE.CylinderGeometry(0.28, 0.42, 0.8, 6).translate(0, 0.4, 0), '#b0b0b0'),
    tint(new THREE.IcosahedronGeometry(0.36, 1).translate(0, 1.06, 0), '#ffffff'),
  ]);
}

function fanMaterial() {
  const m = toon({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = clock;
    sh.vertexShader = `uniform float uT;\n${sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float ph = instanceMatrix[3].x * 2.3 + instanceMatrix[3].z * 3.7;
      transformed.y += max(0.0, sin(uT * (4.0 + sin(ph)) + ph)) * 0.22;`,
    )}`;
  };
  m.customProgramCacheKey = () => 'podium-fan';
  return m;
}

/** Kürsünün arkasında hafif kavisli üç sıralı tribün ve üstünde pankart. */
function stand(root: THREE.Group, parts: Geo[], kind: Kind) {
  const step = { city: ['#c9c4b8', '#b4afa4'], forest: ['#b98a55', '#a3774a'], snow: ['#a96d3d', '#8f5a32'] }[kind];
  const wall = { city: '#3d5a80', forest: '#4f6b45', snow: '#3f6e9c' }[kind];
  const R = 26, SPAN = 0.42, N = 10;
  /** Merkezden r uzakta, açı a (0 = tam arkada); tribün yayının merkezi kameranın önünde. */
  const arc = (r: number, a: number) => ({ x: Math.sin(a) * r, z: R - 14 - Math.cos(a) * r });
  const seg = (r: number, a: number, h: number, d: number, c: string) => {
    const p = arc(r, a);
    parts.push(tint(new THREE.BoxGeometry((r * SPAN * 2) / N + 0.08, h, d).translate(0, h / 2, 0).rotateY(-a).translate(p.x, 0, p.z), c));
  };
  const rows = [0.8, 1.6, 2.4];
  for (let i = 0; i < N; i++) {
    const a = -SPAN + ((i + 0.5) / N) * SPAN * 2;
    rows.forEach((h, k) => seg(R + k * 1.5, a, h, 1.5, step[k % 2]));
    seg(R + 4.6, a, 3.6, 0.5, wall);
  }
  const r = rng(5);
  const fog = new THREE.Color(0xc8d4dc);
  const fans: Placement[] = [];
  rows.forEach((h, k) => {
    const rr = R + k * 1.5;
    const n = Math.floor((rr * SPAN * 2) / 1.15);
    for (let i = 0; i < n; i++) {
      const p = arc(rr, -SPAN + ((i + 0.5) / n) * SPAN * 2 + (r() - 0.5) * 0.012);
      const color = new THREE.Color(PLAYER_COLORS[Math.floor(r() * PLAYER_COLORS.length)]).lerp(fog, 0.2);
      fans.push({ x: p.x, z: p.z, y: h, s: 0.88 + r() * 0.2, color });
    }
  });
  const fm = instanced(fanGeo(), fans, fanMaterial());
  fm.frustumCulled = false;
  root.add(fm);

  // İki pankart, kazananın etiketinin iki yanında (ortadaki etiket ve başlığın altında kalmasın).
  const W = 9.4, H = 1.9, X = 11, Y = 8.2, Z = -18;
  const faces: Geo[] = [];
  for (const s of [-1, 1]) {
    faces.push(new THREE.PlaneGeometry(W, H).translate(s * X, Y, Z + 0.2));
    for (const e of [-1, 1]) parts.push(box(0.3, Y + H / 2, 0.3, s * X + e * (W / 2 + 0.1), (Y + H / 2) / 2, Z, '#4a4d57'));
  }
  root.add(new THREE.Mesh(mergeGeometries(faces)!, new THREE.MeshBasicMaterial({ map: bannerTex() })));
  for (const g of faces) g.dispose();
}

// ------------------------------------------------------------------ uzak sahne

/** Pistlerdeki dağ/kule halkaları, kürsü ölçeğine küçültülmüş. */
function skyline(root: THREE.Group, env: Env, s: number, sy: number) {
  const g = mountains(env, { minX: 0, maxX: 0, minZ: 0, maxZ: 0, minY: 0 }, 110);
  g.scale.set(s, sy, s);
  root.add(g);
}

/** Zemine yayılmış iki tonlu lekeler (düz tek renk görünmesin). */
function patches(parts: Geo[], ground: number, other: number) {
  const color = new THREE.Color(ground).lerp(new THREE.Color(other), 0.6);
  const r = rng(9);
  for (let i = 0; i < 70; i++) {
    const x = (r() - 0.5) * 110, z = -55 + r() * 90;
    parts.push(tint(new THREE.CircleGeometry(1.2 + r() * 2.8, 9).rotateX(-Math.PI / 2).translate(x, 0.01 + i * 0.0002, z), color));
  }
}

const at = (g: Geo, x: number, z: number, s = 1, ry = 0, y = 0) => g.scale(s, s, s).rotateY(ry).translate(x, y, z);

/** Liman: rıhtım taşı, deniz, yük gemisi, iki vinç, konteynerler; ufukta şehir silueti. */
function city(root: THREE.Group, parts: Geo[]) {
  const QUAY = -28, FAR = -100;
  // Rıhtım karoları.
  for (let x = -60; x < 60; x += 5)
    for (let z = QUAY; z < 40; z += 5)
      if ((x + z) % 2) parts.push(tint(new THREE.PlaneGeometry(5, 5).rotateX(-Math.PI / 2).translate(x + 2.5, 0.01, z + 2.5), '#9d9991'));
  parts.push(tint(new THREE.PlaneGeometry(600, QUAY - FAR).rotateX(-Math.PI / 2).translate(0, 0.03, (QUAY + FAR) / 2), '#3f93bd'));
  parts.push(box(600, 0.5, 1, 0, 0.25, QUAY, '#e0a83a'));
  for (let x = -55; x <= 55; x += 5) parts.push(box(0.6, 0.8, 0.6, x, 0.4, QUAY + 1.2, '#33363d'));
  const r = rng(19);
  for (let i = 0; i < 34; i++)
    parts.push(tint(new THREE.PlaneGeometry(2 + r() * 4, 0.35).rotateX(-Math.PI / 2).translate((r() - 0.5) * 150, 0.05, QUAY - 4 - r() * 55), '#8cc9e0'));
  parts.push(at(shipGeo(), 27, -40, 0.46, Math.PI + 0.06, 0.3));
  parts.push(at(craneGeo(), -23, QUAY - 1, 0.4, Math.PI * 0.82), at(craneGeo(), 38, QUAY - 1.5, 0.4, Math.PI * 1.15));
  parts.push(at(craneGeo(), -50, QUAY - 2, 0.4, Math.PI * 0.9));
  const sea = new THREE.Color(CITY.fog);
  const crates: Placement[] = [];
  const stack = (x: number, z: number, n: number, ry = 0) => {
    for (let l = 0; l < n; l++)
      crates.push({ x, z, y: l * 2.08, s: 0.8, ry, color: CRATE_COLORS[Math.floor(r() * CRATE_COLORS.length)].clone().lerp(sea, 0.3) });
  };
  for (const [x, z, n] of [[-15, -22, 1], [-20.2, -22.5, 2], [-25.4, -22, 3], [-31, -19, 2], [-28, -12, 1], [-36, -13, 2], [16.5, -21, 1], [30, -19, 1], [35.4, -20, 2], [31, -11, 1], [-22, -25.5, 1], [40, -26, 2]])
    stack(x, z, n, (r() - 0.5) * 0.12);
  root.add(instanced(crateGeo(), crates));
  skyline(root, CITY, 0.75, 0.3);
  return 0xa5a199;
}

/** Orman: çimen, dere kıyısında su değirmeni, küçük çadır kampı, çam duvarı; ufukta tepeler. */
function forest(root: THREE.Group, parts: Geo[]) {
  const env = FOREST;
  patches(parts, env.ground.a, env.ground.b);
  // Dere: değirmenin önünden geçer.
  parts.push(tint(new THREE.PlaneGeometry(46, 6).rotateX(-Math.PI / 2).translate(-35, 0.06, -23.5), env.water!.shallow));
  parts.push(tint(new THREE.CircleGeometry(3, 14).rotateX(-Math.PI / 2).translate(-12, 0.065, -23.5), env.water!.shallow));
  for (let i = 0; i < 12; i++) parts.push(at(tint(new THREE.IcosahedronGeometry(0.55 + (i % 3) * 0.2, 0), '#9a9486'), -37 + i * 2.3, i % 2 ? -20.2 : -26.6));
  parts.push(at(millGeo(-1, 0.8), -19, -30, 0.9, 0.25));
  parts.push(at(tentGeo('#e8d8a8'), 18, -18, 1, -0.6), at(tentGeo('#c8643c'), 24.5, -15, 1, -1));
  parts.push(at(fireGeo(), 19, -13), at(stackGeo(), 28, -21, 1, 0.5), at(logGeo(4), 15, -11.5, 1, 0.4));
  const r = rng(29);
  const pines: Placement[] = [], rounds: Placement[] = [];
  const shade = () => {
    const g = 1 + r() * 0.3;
    return new THREE.Color(g * 1.05, g, g * 1.25); // uzak, soluk ton
  };
  for (let x = -75; x <= 75; x += 4.2)
    for (let z = -31; z >= -59; z -= 5.6)
      if (x > -30 && x < -10 && z > -42) continue; // değirmenin açıklığı
      else pines.push({ x: x + (r() - 0.5) * 3, z: z + (r() - 0.5) * 3, y: 0, s: 0.75 + r() * 0.45, ry: r() * 6.3, color: shade() });
  for (const side of [-1, 1])
    for (let i = 0; i < 16; i++) {
      const t = { x: side * (31 + r() * 20), z: -28 + r() * 32, y: 0, s: 0.6 + r() * 0.5, ry: r() * 6.3, color: shade() };
      (i % 4 ? pines : rounds).push(t);
    }
  rounds.push({ x: -31, z: -12, y: 0, s: 0.75 }, { x: 31, z: -26, y: 0, s: 0.9 }, { x: 13.5, z: -27, y: 0, s: 0.8 });
  root.add(instanced(pineGeo(), pines), instanced(roundTreeGeo(), rounds));
  skyline(root, env, 0.75, 0.2);
  return env.ground.a;
}

/** Kar: ışıklı pencereli köy, süslü çamlar, karlı köknarlar; ufukta zirveler. */
function snow(root: THREE.Group, parts: Geo[]) {
  patches(parts, SNOW.ground.b, SNOW.ground.a);
  const brown: Placement[] = [], red: Placement[] = [];
  const cabin = (list: Placement[], x: number, z: number, s = 0.85) => list.push({ x, z, y: 0, s, ry: Math.atan2(-x, 30 - z) });
  cabin(red, -18, -21);
  cabin(brown, -29, -16);
  cabin(brown, -26.5, -29);
  cabin(red, -40, -24);
  cabin(brown, 19, -23);
  cabin(red, 30, -18);
  cabin(brown, 39, -28);
  cabin(red, 13.5, -33);
  cabin(brown, -13, -34);
  root.add(instanced(cabinGeo('#a96d3d'), brown), instanced(cabinGeo('#b8473a'), red));
  for (const [x, z, s] of [[-13.5, -15, 0.9], [24, -26, 1.15], [-22, -31, 1]]) for (const g of xmasTree()) parts.push(at(g, x, z, s));
  for (const g of snowman()) parts.push(at(g, 14.5, -13, 1.2, -0.5));
  for (const g of woodPile()) parts.push(at(g, -23, -13, 1, 0.5));
  const r = rng(41);
  const pines: Placement[] = [];
  const add = (x: number, z: number, s: number) => {
    const g = 0.9 + r() * 0.14;
    pines.push({ x, z, y: 0, s, ry: r() * 6.3, color: new THREE.Color(g, g, g) });
  };
  for (let x = -75; x <= 75; x += 5.5)
    for (let z = -40; z >= -58; z -= 7) add(x + (r() - 0.5) * 4, z + (r() - 0.5) * 4, 0.7 + r() * 0.5);
  for (const side of [-1, 1]) for (let i = 0; i < 12; i++) add(side * (34 + r() * 18), -18 + r() * 24, 0.6 + r() * 0.5);
  root.add(instanced(snowPineGeo(), pines));
  skyline(root, SNOW, 0.75, 0.2);
  return SNOW.ground.b;
}
