// Küçük low-poly yapı taşları: her parça tek renk, düz yüzlü, kenarı pahlı; sonunda tek geometride birleşir.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const color = new THREE.Color();

/** Geometriyi boyayıp birleştirmeye hazırlar. `paint` 1: rengi koltuk (örnek) rengi verir. */
export function part(src: THREE.BufferGeometry, tint: string, paint = 0) {
  const g = src.index ? src.toNonIndexed() : src;
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g.clearGroups();
  g.computeVertexNormals();
  const n = g.attributes.position.count;
  color.set(tint);
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(n).fill(paint), 1));
  addOutlineNormals(g);
  return g;
}

/** Dış çizgi köşelerde açılmasın: aynı noktadaki yüz normallerinin ortalaması. */
function addOutlineNormals(g: THREE.BufferGeometry) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const sum = new Map<string, THREE.Vector3>();
  const key = (i: number) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    if (!sum.has(k)) sum.set(k, new THREE.Vector3());
    sum.get(k)!.add(v.fromBufferAttribute(n, i));
  }
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) v.copy(sum.get(key(i))!).normalize().toArray(out, i * 3);
  g.setAttribute('onormal', new THREE.BufferAttribute(out, 3));
}

export const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts, false)!;

/** Pahlı kutu; (x, y, z) tabanının ortası. */
export function box(w: number, h: number, d: number, x = 0, y = 0, z = 0, bevel = 0.1) {
  const r = Math.min(bevel, w / 2.01, h / 2.01, d / 2.01);
  return new RoundedBoxGeometry(w, h, d, 1, r).translate(x, y + h / 2, z);
}

/** Dönel gövde: [yarıçap, yükseklik] noktaları aşağıdan yukarı. */
export function lathe(points: readonly (readonly [number, number])[], x = 0, y = 0, z = 0, sides = 10) {
  return new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), sides).translate(x, y, z);
}

/** Pahlı silindir; (x, y, z) tabanının ortası. */
export function drum(r: number, h: number, x = 0, y = 0, z = 0, sides = 10, bevel = Math.min(r, h) * 0.25) {
  return lathe([[0, 0], [r - bevel, 0], [r, bevel], [r, h - bevel], [r - bevel, h], [0, h]], x, y, z, sides);
}

/** Köşeleri yuvarlak dikdörtgen (xz düzleminde kullanılacak). */
export function roundRect<T extends THREE.Path>(s: T, w: number, d: number, r: number): T {
  const x = w / 2;
  const y = d / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Yatık levha: köşesi yuvarlak, kenarı pahlı; tabanı y'de. `hole` verilirse çerçeve olur (deliğin eni, boyu, köşesi). */
export function slab(w: number, d: number, h: number, r: number, y: number, bevel = 0.1, hole?: [number, number, number]) {
  const s = roundRect(new THREE.Shape(), w - bevel * 2, d - bevel * 2, r);
  if (hole) s.holes.push(roundRect(new THREE.Path(), hole[0] + bevel * 2, hole[1] + bevel * 2, hole[2]));
  return new THREE.ExtrudeGeometry(s, { depth: h - bevel * 2, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 3 })
    .rotateX(-Math.PI / 2)
    .translate(0, y + bevel, 0);
}
