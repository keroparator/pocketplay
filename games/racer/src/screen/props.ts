// Düşük poli süs nesneleri (ağaç, kaya, kaktüs...) ve örnekli (instanced) yerleştirme.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Track } from './track';
import { toonVC } from './env/toon';

/** Geometriye düz renk ekler (birleştirme için indekssiz). */
export function tint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

export function merge(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts, false)!;
  g.computeVertexNormals();
  return g;
}

/** Köşeleri rastgele oynatılmış taş. */
export function rockGeo(seed: number, detail = 0) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position as THREE.BufferAttribute;
  // Aynı köşe aynı ofseti alsın diye konuma göre hash.
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed) * 43758.5453;
    const f = 0.78 + (h - Math.floor(h)) * 0.44;
    p.setXYZ(i, x * f, y * f * 0.75, z * f);
  }
  return g;
}

export function pineGeo(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.32, 0.45, 2.4, 5).translate(0, 1.2, 0);
  const c1 = new THREE.ConeGeometry(2.7, 4.4, 7).translate(0, 4.2, 0);
  const c2 = new THREE.ConeGeometry(2.1, 3.6, 7).translate(0, 6.3, 0);
  const c3 = new THREE.ConeGeometry(1.35, 2.8, 7).translate(0, 8.2, 0);
  return merge([tint(trunk, '#7a5434'), tint(c1, '#2f7a3c'), tint(c2, '#3a8a44'), tint(c3, '#47994e')]);
}

/** Taç köşelerini hafifçe oynat (pamuksu, düzensiz). */
function puff(g: THREE.BufferGeometry, seed: number) {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed) * 43758.5453;
    const f = 0.88 + (h - Math.floor(h)) * 0.24;
    p.setXYZ(i, x * f, y * f, z * f);
  }
  return g;
}

export function roundTreeGeo(): THREE.BufferGeometry {
  const trunk = new THREE.CylinderGeometry(0.3, 0.42, 3, 5).translate(0, 1.5, 0);
  const crown = puff(new THREE.IcosahedronGeometry(2.4, 0), 7).translate(0, 4.6, 0);
  const crown2 = puff(new THREE.IcosahedronGeometry(1.6, 0), 9).translate(0.9, 5.8, 0.4);
  return merge([tint(trunk, '#7a5434'), tint(crown, '#5fae3c'), tint(crown2, '#74c04a')]);
}

export function bushGeo(): THREE.BufferGeometry {
  return merge([tint(rockGeo(3).scale(1.3, 1.4, 1.3).translate(0, 0.6, 0), '#4e8a34')]);
}

export function cactusGeo(): THREE.BufferGeometry {
  const col = '#4f8a3c';
  const body = new THREE.CylinderGeometry(0.42, 0.48, 5, 7).translate(0, 2.5, 0);
  const top = new THREE.SphereGeometry(0.42, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 5, 0);
  const a1 = new THREE.CylinderGeometry(0.28, 0.28, 1.2, 6).rotateZ(Math.PI / 2).translate(0.85, 2.2, 0);
  const a1u = new THREE.CylinderGeometry(0.28, 0.28, 1.8, 6).translate(1.35, 3, 0);
  const a2 = new THREE.CylinderGeometry(0.26, 0.26, 1, 6).rotateZ(Math.PI / 2).translate(-0.75, 2.9, 0);
  const a2u = new THREE.CylinderGeometry(0.26, 0.26, 1.4, 6).translate(-1.15, 3.5, 0);
  return merge([body, top, a1, a1u, a2, a2u].map((g) => tint(g, col)));
}

/** Katmanlı kızıl kaya sütunu (mesa). */
export function mesaGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const cols = ['#b5532e', '#c8693a', '#a14628', '#d07a45'];
  let y = 0;
  for (let i = 0; i < 4; i++) {
    const h = 0.25 + (i % 2) * 0.1;
    const r0 = 1 - i * 0.06, r1 = 0.96 - i * 0.06;
    parts.push(tint(new THREE.CylinderGeometry(r1, r0, h, 7).translate(0, y + h / 2, 0), cols[i]));
    y += h;
  }
  return merge(parts);
}

export interface Placement {
  x: number;
  y: number;
  z: number;
  s: number;
  sy?: number;
  ry?: number;
  color?: THREE.Color;
}

/** Paylaşılan düz renkli (vertex color) toon malzeme; örnekli süslerin hepsi bunu kullanır. */
export function lowMat(key = 'vc'): THREE.Material {
  return toonVC(key);
}

export function instanced(geo: THREE.BufferGeometry, items: Placement[], mat = lowMat()): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  items.forEach((it, i) => {
    e.set(0, it.ry ?? 0, 0);
    q.setFromEuler(e);
    sc.set(it.s, it.s * (it.sy ?? 1), it.s);
    pos.set(it.x, it.y, it.z);
    m.compose(pos, q, sc);
    mesh.setMatrixAt(i, m);
    if (it.color) mesh.setColorAt(i, it.color);
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Pistin çevresine rastgele nokta saçar. `minD`/`maxD` pist merkezinden uzaklık.
 * `ok` ek koşul (ör. virajın iç tarafına ağaç koyma).
 */
export function scatter(
  track: Track,
  rnd: () => number,
  count: number,
  minD: number,
  maxD: number,
  ok?: (x: number, z: number, near: { s: number; d: number; dist: number }) => boolean,
): Placement[] {
  const out: Placement[] = [];
  const b = track.bounds;
  const pad = maxD;
  for (let tries = 0; out.length < count && tries < count * 30; tries++) {
    let x: number, z: number;
    if (maxD < 60) {
      // Pist kenarına yakın: pist boyunca rastgele noktadan yana kaydır.
      const s = rnd() * track.L;
      const side = rnd() < 0.5 ? -1 : 1;
      const d = side * (minD + rnd() * (maxD - minD));
      const p = track.at(s);
      x = p.x - p.tz * d;
      z = p.z + p.tx * d;
    } else {
      x = b.minX - pad + rnd() * (b.maxX - b.minX + pad * 2);
      z = b.minZ - pad + rnd() * (b.maxZ - b.minZ + pad * 2);
    }
    const nr = track.nearest(x, z);
    if (nr.dist < minD || nr.dist > maxD) continue;
    if (track.branches.length && !track.clearOfBranches(x, z, Math.max(1, minD - track.wallD))) continue;
    if (ok && !ok(x, z, nr)) continue;
    out.push({ x, z, y: track.terrainH(x, z), s: 1 });
  }
  return out;
}

/** Virajın iç tarafında ve kanal (dere) yatağında mı? Kamera görüşünü kapatmasın diye. */
export function blocksView(track: Track, near: { s: number; d: number; dist: number }) {
  // Yakındaki en büyük eğrilik; d işareti iç tarafla aynıysa engel sayılır.
  let kmax = 0;
  for (let o = -30; o <= 50; o += 10) {
    const k = track.at(near.s + o).k;
    if (Math.abs(k) > Math.abs(kmax)) kmax = k;
  }
  return Math.abs(kmax) > 0.012 && Math.sign(kmax) === Math.sign(near.d) && near.dist < 45;
}

export function inChannel(track: Track, x: number, z: number, pad = 6) {
  for (const c of track.channels) {
    const dx = x - c.x, dz = z - c.z;
    const across = Math.abs(dx * c.tx + dz * c.tz);
    const along = Math.abs(-dx * c.tz + dz * c.tx);
    if (across < c.halfW + pad && along < c.ext) return true;
  }
  return false;
}
