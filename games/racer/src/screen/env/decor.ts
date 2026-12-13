// Yol kenarı süsleri (plan #19) ve çim/çiçek (plan #14): hepsi örnekli, tür başına tek çizim.
// Viraj tabelası ve lastik yığını/saman balyası keskin virajın dışında (virajı önceden okutur),
// flamalar düzlüklerde, çim tutamı ve çiçek yol kenarı bandında. Düşük kalitede `lowKeep` oranı
// kadar örnek çizilir (çiçek hiç); rüzgâr düşükte durur.
import * as THREE from 'three';
import type { Biome } from './biome';
import { F_BRIDGE, F_GAP, F_RAMP, type Track } from '../track';
import { inChannel, merge, tint } from '../props';
import { addWind, toon, toonVC } from './toon';
import { rng } from '../util';

type GroundAt = (x: number, z: number) => number;

/** Düşük kalitede örneklerin ne kadarı çizilir (0 = gizli). world.setQuality uygular. */
export function lowKeep<T extends THREE.InstancedMesh>(mesh: T, keep: number): T {
  mesh.userData.full = mesh.count;
  mesh.userData.lowKeep = keep;
  return mesh;
}

export function instancedM(geo: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], colors?: THREE.Color[]) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, mats.length));
  mats.forEach((m, i) => mesh.setMatrixAt(i, m));
  if (colors) colors.forEach((c, i) => mesh.setColorAt(i, c));
  mesh.count = mats.length;
  mesh.computeBoundingSphere();
  return mesh;
}

const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function mat4(x: number, y: number, z: number, ry: number, s: number, sx = s, sy = s) {
  _e.set(0, ry, 0);
  _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, s));
}

// ------------------------------------------------------------------ geometriler

/** Üç kesişen yaprak (yıldız tutam); alt koyu, uç açık (renk örnekten). */
function tuftGeo() {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 3; k++) {
    const g = new THREE.BufferGeometry();
    const a = (k / 3) * Math.PI, w = 0.16, h = 0.62 + k * 0.1;
    const cx = Math.cos(a) * w, cz = Math.sin(a) * w;
    const lean = (k - 1) * 0.12;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-cx, 0, -cz, cx, 0, cz, lean, h, lean * 0.5], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 1.15, 1.15, 1.15], 3));
    parts.push(g);
  }
  const g = merge(parts);
  // Yukarı bakan normal: ince yaprak yanlardan kararmasın (çim düz ve parlak okunur).
  const n = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

/** Çiçek: ince sap + altıgen taç + göbek (~12 üçgen; yüzlercesi tek çizim). */
function flowerGeo() {
  const stem = new THREE.BufferGeometry();
  stem.setAttribute('position', new THREE.Float32BufferAttribute([-0.03, 0, 0, 0.03, 0, 0, 0, 0.44, 0], 3));
  stem.computeVertexNormals();
  const petals = new THREE.CircleGeometry(0.2, 6).rotateX(-Math.PI / 2).translate(0, 0.45, 0);
  const heart = new THREE.CircleGeometry(0.08, 4).rotateX(-Math.PI / 2).translate(0, 0.47, 0);
  const g = merge([tint(stem, new THREE.Color(0.35, 0.6, 0.3)), tint(petals, '#ffffff'), tint(heart, new THREE.Color(1, 0.85, 0.35))]);
  return g;
}

/** Tabela: iki direk + ok panosu; UV'ler tek atlas dokusuna (sol 3/4 ok, sağ şerit koyu direk). */
function signGeo() {
  const board = new THREE.BoxGeometry(1.7, 0.9, 0.08).translate(0, 1.45, 0);
  const uv = board.attributes.uv as THREE.BufferAttribute;
  const nrm = board.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    // Ön ve arka yüz okları gösterir, kenarlar koyu.
    if (Math.abs(nrm.getZ(i)) > 0.5) uv.setX(i, uv.getX(i) * 0.75);
    else uv.setXY(i, 0.9, 0.5);
  }
  const posts: THREE.BufferGeometry[] = [];
  for (const x of [-0.55, 0.55]) {
    const p = new THREE.BoxGeometry(0.1, 1.05, 0.1).translate(x, 0.5, -0.06);
    const u = p.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < u.count; i++) u.setXY(i, 0.9, 0.5);
    posts.push(p);
  }
  const g = mergeUV([board, ...posts]);
  return g;
}

function mergeUV(parts: THREE.BufferGeometry[]) {
  const ps = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const size = ps[0].attributes[name].itemSize;
    const total = ps.reduce((n, p) => n + p.attributes[name].count, 0);
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const p of ps) {
      arr.set(p.attributes[name].array as Float32Array, o);
      o += p.attributes[name].count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

function signTex() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#26262c';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#ff5a36';
  g.fillRect(0, 0, 96, 64);
  g.fillStyle = '#ffffff';
  for (let k = 0; k < 3; k++) {
    const x = 10 + k * 28;
    g.beginPath();
    g.moveTo(x, 10);
    g.lineTo(x + 14, 10);
    g.lineTo(x + 30, 32);
    g.lineTo(x + 14, 54);
    g.lineTo(x, 54);
    g.lineTo(x + 16, 32);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function tireStackGeo() {
  const parts: THREE.BufferGeometry[] = [];
  const cols = ['#1f1f24', '#f4f4f5', '#1f1f24'];
  for (let i = 0; i < 3; i++) parts.push(tint(new THREE.CylinderGeometry(0.46, 0.46, 0.3, 9).translate(0, 0.15 + i * 0.31, 0), cols[i]));
  // Yanına ikinci, alçak yığın.
  for (let i = 0; i < 2; i++) parts.push(tint(new THREE.CylinderGeometry(0.46, 0.46, 0.3, 9).translate(0.95, 0.15 + i * 0.31, 0.1), i ? '#e8463a' : '#1f1f24'));
  return merge(parts);
}

function baleGeo() {
  const body = tint(new THREE.CylinderGeometry(0.62, 0.62, 1.15, 9).rotateX(Math.PI / 2).translate(0, 0.62, 0), '#e2bd5a');
  const ends: THREE.BufferGeometry[] = [];
  for (const z of [-0.58, 0.58]) ends.push(tint(new THREE.CylinderGeometry(0.5, 0.5, 0.02, 9).rotateX(Math.PI / 2).translate(0, 0.62, z), '#c99a3e'));
  return merge([body, ...ends]);
}

function poleGeo() {
  return merge([
    tint(new THREE.CylinderGeometry(0.06, 0.08, 3.6, 5).translate(0, 1.8, 0), '#f1f1f3'),
    tint(new THREE.SphereGeometry(0.11, 5, 3).translate(0, 3.62, 0), '#26262c'),
  ]);
}

/** Üçgen flama, direkten (x = 0) +x yönüne uca daralır; rüzgâr x'e göre dalgalandırır. */
function pennantGeo() {
  const seg = 4, L = 1.5, H = 0.8, top = 3.45, mid = top - H / 2;
  const p: number[] = [];
  for (let i = 0; i < seg; i++) {
    const x0 = (i / seg) * L, x1 = ((i + 1) / seg) * L;
    const u0 = i / seg, u1 = (i + 1) / seg;
    const t0 = top + (mid - top) * u0, t1 = top + (mid - top) * u1;
    const l0 = top - H + (mid - top + H) * u0, l1 = top - H + (mid - top + H) * u1;
    p.push(x0, t0, 0, x0, l0, 0, x1, t1, 0, x0, l0, 0, x1, l1, 0, x1, t1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  const n = new Float32Array(p.length);
  for (let i = 0; i < n.length; i += 3) n[i + 2] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.length).fill(1), 3));
  return g;
}

// ------------------------------------------------------------------ yerleştirme

interface Curve { s0: number; s1: number; side: number }

/** Keskin virajlar: |k| eşiği üstündeki ardışık bölümler, dış taraf işaretiyle. */
function sharpCurves(track: Track, kMin = 0.022): Curve[] {
  const out: Curve[] = [];
  let cur: Curve | null = null;
  const step = 2;
  for (let s = 0; s < track.L; s += step) {
    const p = track.at(s);
    const sharp = Math.abs(p.k) > kMin && !(p.flags & (F_GAP | F_RAMP | F_BRIDGE));
    if (sharp && cur && Math.sign(p.k) === -cur.side) cur.s1 = s;
    else if (sharp) {
      if (cur) out.push(cur);
      cur = { s0: s, s1: s, side: -Math.sign(p.k) };
    } else if (cur) {
      out.push(cur);
      cur = null;
    }
  }
  if (cur) out.push(cur);
  return out.filter((c) => c.s1 - c.s0 >= 8);
}

const plainAt = (track: Track, s: number) => !(track.at(s).flags & (F_GAP | F_BRIDGE | F_RAMP));

export function buildDecor(track: Track, b: Biome, groundAt: GroundAt) {
  const root = new THREE.Group();
  const r = rng(track.def.info.id.length * 31 + 7);
  const wd = track.wallD;
  const side = (s: number, d: number) => {
    const p = track.at(s);
    return { x: p.x - p.tz * d, z: p.z + p.tx * d, tx: p.tx, tz: p.tz };
  };

  // ---- çim tutamları ve çiçekler (yol kenarı bandı)
  const band = (n: number, d0: number, d1: number) => {
    const out: { x: number; z: number }[] = [];
    for (let tries = 0; out.length < n && tries < n * 4; tries++) {
      const s = r() * track.L;
      if (!plainAt(track, s)) continue;
      const d = (r() < 0.5 ? -1 : 1) * (d0 + Math.pow(r(), 1.6) * (d1 - d0));
      const q = side(s, d);
      if (inChannel(track, q.x, q.z, 1)) continue;
      // Yolun öbür koluna taşmasın (pist kendine yakın geçiyorsa).
      if (track.nearest(q.x, q.z).dist < wd + 0.4 || !track.clearOfBranches(q.x, q.z)) continue;
      out.push(q);
    }
    return out;
  };
  if (b.grass) {
    const pts = band(b.grass.count, wd + 0.7, wd + 16);
    const ca = new THREE.Color(b.grass.colors[0]), cb = new THREE.Color(b.grass.colors[1]);
    const mats = pts.map((q) => mat4(q.x, groundAt(q.x, q.z) - 0.05, q.z, r() * 6.3, 0.8 + r() * 0.7));
    const cols = pts.map(() => ca.clone().lerp(cb, r()));
    const m = toon({ vertexColors: true, side: THREE.DoubleSide });
    addWind(m, 'grass');
    root.add(lowKeep(instancedM(tuftGeo(), m, mats, cols), 0.3));
  }
  if (b.flowers) {
    const pts = band(b.flowers.count, wd + 1, wd + 10);
    const mats = pts.map((q) => mat4(q.x, groundAt(q.x, q.z) - 0.03, q.z, r() * 6.3, 0.8 + r() * 0.6));
    const cols = pts.map(() => new THREE.Color(b.flowers!.colors[Math.floor(r() * b.flowers!.colors.length)]));
    const fm = toonVC('flower');
    fm.side = THREE.DoubleSide;
    root.add(lowKeep(instancedM(flowerGeo(), fm, mats, cols), 0));
  }

  // ---- viraj dışı: tabela, lastik yığını / saman balyası
  const curves = sharpCurves(track);
  const signs: THREE.Matrix4[] = [];
  const tires: THREE.Matrix4[] = [];
  const bales: THREE.Matrix4[] = [];
  const up = new THREE.Vector3(0, 1, 0), zA = new THREE.Vector3(), xA = new THREE.Vector3(), inner = new THREE.Vector3();
  for (const c of curves) {
    const len = c.s1 - c.s0;
    const n = Math.min(5, Math.max(2, Math.round(len / 10)));
    for (let i = 0; i < n; i++) {
      const s = c.s0 + ((i + 0.5) / n) * len;
      const d = c.side * (wd + 1.3);
      const q = side(s, d);
      if (inChannel(track, q.x, q.z, 2) || !track.clearOfBranches(q.x, q.z, 1)) continue;
      // Pano gelen araçlara bakar (+z = -teğet), oklar virajın içini gösterir.
      zA.set(-q.tx, 0, -q.tz).normalize();
      xA.crossVectors(up, zA);
      inner.set(q.tz, 0, -q.tx).multiplyScalar(c.side); // dış tarafın tersi
      const mirror = xA.dot(inner) < 0 ? -1 : 1;
      const m = new THREE.Matrix4().makeBasis(xA.clone().multiplyScalar(mirror), up, zA);
      m.setPosition(q.x, groundAt(q.x, q.z) - 0.05, q.z);
      signs.push(m);
    }
    // Yığınlar: tabelaların arasında, biraz daha dışarıda.
    const k = Math.max(1, Math.round(len / 14));
    for (let i = 0; i < k; i++) {
      const s = c.s0 + (i / k) * len + 3;
      const q = side(s, c.side * (wd + 2.6 + r() * 1.5));
      if (inChannel(track, q.x, q.z, 2) || !track.clearOfBranches(q.x, q.z, 1)) continue;
      const m = mat4(q.x, groundAt(q.x, q.z) - 0.05, q.z, r() * 6.3, 1);
      if (b.decor.bales && (!b.decor.tires || i % 2)) bales.push(m);
      else if (b.decor.tires) tires.push(m);
    }
  }
  if (b.decor.signs && signs.length) {
    const sm = toon({ map: signTex(), side: THREE.DoubleSide, emissive: 0x221100 });
    const mesh = instancedM(signGeo(), sm, signs);
    mesh.castShadow = true;
    root.add(mesh);
  }
  if (tires.length) {
    const mesh = instancedM(tireStackGeo(), toonVC(), tires);
    mesh.castShadow = true;
    root.add(mesh);
  }
  if (bales.length) {
    const mesh = instancedM(baleGeo(), toonVC(), bales);
    mesh.castShadow = true;
    root.add(mesh);
  }

  // ---- flamalar: düzlüklerde bariyerin dışında, iki yana sırayla; başlangıçta sık.
  if (b.decor.flags.length) {
    const poles: THREE.Matrix4[] = [];
    const cloths: THREE.Matrix4[] = [];
    const cols: THREE.Color[] = [];
    let k = 0;
    for (let s = -20; s < track.L - 20; s += Math.abs(s) < 40 ? 7 : 26) {
      const p = track.at(s);
      if (Math.abs(p.k) > 0.012 || !plainAt(track, s)) continue;
      const sg = k % 2 ? 1 : -1;
      const q = side(s, sg * (wd + 0.9));
      if (inChannel(track, q.x, q.z, 2) || !track.clearOfBranches(q.x, q.z, 1) || track.openSide[track.idx(s)] === sg) continue;
      const y = groundAt(q.x, q.z) - 0.1;
      // Flama pistin gidiş yönünün tersine dalgalanır (rüzgâr arkadan).
      const ry = Math.atan2(q.tz, -q.tx);
      poles.push(mat4(q.x, y, q.z, ry, 1));
      cloths.push(mat4(q.x, y, q.z, ry, 1));
      cols.push(new THREE.Color(b.decor.flags[k % b.decor.flags.length]));
      k++;
    }
    if (poles.length) {
      root.add(lowKeep(instancedM(poleGeo(), toonVC(), poles), 0.5));
      const fm = toon({ vertexColors: true, side: THREE.DoubleSide });
      addWind(fm, 'flag');
      root.add(lowKeep(instancedM(pennantGeo(), fm, cloths, cols), 0.5));
    }
  }
  return root;
}
