// Oda: iki duvarlı maket (arka ve sol), döşeme, pencere, soba, çay ocağı. Hepsi durağan ve tek geometride.
// Döşemenin üstü y = 0. Ölçüler bu dosyada: oda bir kez kurulur, his ayarı değildir.
import * as THREE from 'three';
import { box, drum, lathe, merge, part, slab } from './geo';
import { COLORS as C, LAYOUT as L, LIGHT } from './tuning';

/** Duvarların iç yüzü ve döşemenin açık kenarları. */
const BACK = -9.6;
const LEFT = -13;
const RIGHT = 13;
const FRONT = 9.8;
const WALL_H = 9.4;
const WALL_T = 0.7;
const PANEL_H = 3.7;
/** Sol duvardaki pencere: ortası (z, y), eni, boyu. */
const WINDOW = { z: 5, y: 6.3, w: 5.4, h: 3.5 };

type Parts = THREE.BufferGeometry[];

function floor(out: Parts) {
  const w = RIGHT - LEFT + WALL_T;
  const d = FRONT - BACK + WALL_T;
  const cx = (RIGHT + LEFT - WALL_T) / 2;
  const cz = (FRONT + BACK - WALL_T) / 2;
  out.push(part(box(w, 0.7, d, cx, -0.86, cz, 0.12), C.floorEdge));
  // Kalın tahtalar: her sırada ek yeri kayar.
  const rows = 11;
  const step = (FRONT - BACK) / rows;
  for (let i = 0; i < rows; i++) {
    const z = BACK + step * (i + 0.5);
    const cut = LEFT + (RIGHT - LEFT) * [0.36, 0.7, 0.5][i % 3];
    out.push(part(box(cut - LEFT, 0.2, step, (cut + LEFT) / 2, -0.2, z, 0.05), C.floor[(i * 3) % 4]));
    out.push(part(box(RIGHT - cut, 0.2, step, (cut + RIGHT) / 2, -0.2, z, 0.05), C.floor[(i * 3 + 2) % 4]));
  }
}

/** Bir duvar: krem üst, turkuaz lambri, ahşap süpürgelik ve küpeşte. `len` boyunca x ekseninde kurulur. */
function wall(len: number): Parts {
  const out = [part(box(len, WALL_H, WALL_T, 0, 0, -WALL_T / 2, 0.12), C.wall)];
  out.push(part(box(len - 0.1, PANEL_H, 0.16, 0, 0, 0.06, 0.05), C.panelDark));
  const n = Math.round(len / 1.5);
  const w = len / n;
  for (let i = 0; i < n; i++) out.push(part(box(w - 0.12, PANEL_H - 0.2, 0.2, -len / 2 + w * (i + 0.5), 0.1, 0.14, 0.07), C.panel));
  out.push(part(box(len, 0.34, 0.46, 0, PANEL_H, 0.12, 0.1), C.wood));
  out.push(part(box(len, 0.5, 0.4, 0, 0, 0.14, 0.1), C.woodDark));
  out.push(part(box(len + 0.1, 0.4, WALL_T + 0.24, 0, WALL_H - 0.1, -WALL_T / 2, 0.1), C.wood));
  return out;
}

function walls(out: Parts) {
  const back = RIGHT - LEFT;
  const left = FRONT - BACK;
  for (const g of wall(back)) out.push(g.translate((RIGHT + LEFT) / 2, 0, BACK));
  for (const g of wall(left)) out.push(turn(g, Math.PI / 2, LEFT, (FRONT + BACK) / 2));
  // Pencere: çerçeve, çıta, pervaz (ışıklı camı windowLight kurar).
  const { z, y, w, h } = WINDOW;
  const at = (g: THREE.BufferGeometry) => out.push(turn(g, Math.PI / 2, LEFT, z));
  const base = y - h / 2;
  for (const s of [-1, 1]) {
    at(part(box(0.42, h + 0.6, 0.42, (s * (w + 0.2)) / 2, base - 0.3, 0.12, 0.1), C.wood));
    at(part(box(w + 0.6, 0.42, 0.42, 0, y + (s * (h + 0.2)) / 2 - 0.21, 0.12, 0.1), C.wood));
  }
  at(part(box(0.24, h, 0.28, 0, base, 0.1, 0.06), C.wood));
  at(part(box(w, 0.24, 0.28, 0, y - 0.12, 0.1, 0.06), C.wood));
  // Duvar saati: pencere ile soba arasında.
  const clock = (g: THREE.BufferGeometry, c: string) => out.push(turn(part(g.rotateX(Math.PI / 2).translate(0, 6.5, 0), c), Math.PI / 2, LEFT, -1.4));
  clock(drum(1.05, 0.34, 0, 0, 0, 12), C.woodDark);
  clock(drum(0.84, 0.4, 0, 0, 0, 12, 0.03), C.cream);
  clock(box(0.12, 0.08, 0.62, 0, 0.4, -0.22, 0.02), C.ironDark);
  clock(box(0.44, 0.08, 0.12, 0.18, 0.4, 0, 0.02), C.ironDark);
  at(part(box(w + 1.3, 0.3, 1, 0, base - 0.45, 0.42, 0.1), C.woodLight));
}

const turn = (g: THREE.BufferGeometry, yaw: number, x: number, z: number) => rotated(g, yaw).translate(x, 0, z);
/** rotateY dış çizgi normalini çevirmez; onu da çevir. */
function rotated(g: THREE.BufferGeometry, yaw: number) {
  g.rotateY(yaw);
  g.attributes.onormal.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw));
  return g;
}

/** Göbekli çaydanlık; tabanı (x, y, z), ağzı sola. */
function teapot(out: Parts, x: number, y: number, z: number, s = 1) {
  const p = (g: THREE.BufferGeometry, c: string) => out.push(part(g.scale(s, s, s).translate(x, y, z), c));
  p(lathe([[0, 0], [0.62, 0], [0.98, 0.36], [1.02, 0.72], [0.74, 1.16], [0.5, 1.26], [0, 1.26]]), C.coral);
  p(lathe([[0.56, 1.22], [0.56, 1.34], [0.3, 1.52], [0, 1.56]]), C.coralDark);
  p(lathe([[0, 1.5], [0.17, 1.56], [0.17, 1.74], [0, 1.82]], 0, 0, 0, 8), C.ironDark);
  p(new THREE.CylinderGeometry(0.13, 0.27, 1.05, 7).rotateZ(0.85).translate(-1.2, 0.86, 0), C.coral);
  p(new THREE.TorusGeometry(0.46, 0.12, 5, 9, Math.PI * 1.05).rotateZ(-Math.PI / 2).translate(0.82, 0.74, 0), C.ironDark);
}

/** Soba, borusu ve üstünde çaydanlık: arka sol köşe. */
function stove(out: Parts) {
  const x = -9.6;
  const z = -6.6;
  const p = (g: THREE.BufferGeometry, c: string) => out.push(part(g, c));
  for (const [dx, dz] of [[-1, -0.8], [1, -0.8], [-1, 0.8], [1, 0.8]]) p(drum(0.24, 0.7, x + dx, 0, z + dz, 7), C.ironDark);
  p(box(3.1, 2.5, 2.7, x, 0.6, z, 0.34), C.iron);
  p(box(3.5, 0.34, 3.1, x, 3, z, 0.12), C.ironDark);
  p(box(1.5, 1.15, 0.24, x, 1.1, z + 1.36, 0.1), C.ironDark);
  p(box(0.95, 0.6, 0.16, x, 1.37, z + 1.46, 0.06), C.coral);
  p(drum(0.13, 0.4, x + 0.95, 1.55, z + 1.42, 6), C.brass);
  p(drum(0.42, 5.2, x + 0.85, 3.2, z - 0.75, 9), C.iron);
  p(drum(0.56, 0.3, x + 0.85, 5.5, z - 0.75, 9), C.ironDark);
  p(box(0.8, 0.8, 2.4, x + 0.85, 7.9, z - 1.6, 0.2), C.iron);
  teapot(out, x - 0.45, 3.32, z + 0.3, 1.05);
}

/** Çay ocağı tezgâhı ve raf: arka duvarın sağı. */
function counter(out: Parts) {
  const x = 6.6;
  const z = -8.1;
  const p = (g: THREE.BufferGeometry, c: string) => out.push(part(g, c));
  p(box(9.6, 3.1, 2.3, x, 0, z, 0.16), C.wood);
  for (let i = 0; i < 4; i++) p(box(2.05, 2.1, 0.22, x - 3.5 + i * 2.33, 0.55, z + 1.12, 0.09), C.woodLight);
  p(box(10.1, 0.42, 2.8, x, 3.1, z, 0.13), C.cream);
  // Tepside bardaklar, iki kavanoz, semaver.
  p(drum(1.25, 0.16, x - 2.9, 3.52, z + 0.15, 12), C.brass);
  for (const [dx, dz] of [[-0.5, 0.35], [0.45, 0.4], [0, -0.45]]) teaGlass((g, c) => p(g.scale(0.62, 0.62, 0.62).translate(x - 2.9 + dx, 3.66, z + 0.15 + dz), c));
  p(lathe([[0, 0], [0.6, 0], [0.6, 0.2], [0.4, 0.5], [0.95, 1.1], [0.95, 2], [0.55, 2.5], [0, 2.5]], x + 0.3, 3.52, z), C.brass);
  p(lathe([[0.4, 0], [0.4, 0.2], [0.6, 0.5], [0.45, 0.9], [0, 0.95]], x + 0.3, 6, z), C.coral);
  p(new THREE.CylinderGeometry(0.1, 0.14, 0.6, 6).rotateX(Math.PI / 2).translate(x + 0.3, 4.5, z + 1.1), C.ironDark);
  for (const [i, c] of [C.panel, C.coral, C.cream].entries()) {
    p(drum(0.55, 1.15, x + 2.2 + i * 1.15, 3.52, z - 0.1 + (i % 2) * 0.3, 8), c);
    p(drum(0.42, 0.26, x + 2.2 + i * 1.15, 4.67, z - 0.1 + (i % 2) * 0.3, 8), C.woodDark);
  }
  p(box(8.4, 0.28, 1.3, x, 7.1, BACK + 0.7, 0.09), C.woodDark);
  for (let i = 0; i < 6; i++) {
    const c = [C.cream, C.panel, C.coral, C.cream, C.brass, C.panel][i];
    p(lathe([[0, 0], [0.34, 0], [0.52, 0.5], [0.52, 0.8], [0, 0.8]], x - 3.4 + i * 1.36, 7.38, BACK + 0.7, 8), c);
  }
}

/** Masa: köşesi yuvarlak tabla, pervaz, çuha, tombul ayaklar. */
function table(out: Parts) {
  const { feltW: w, feltD: d, feltY: y, rim } = L;
  out.push(part(slab(w + rim * 2, d + rim * 2, 0.62, 1, y - 0.66, 0.16), C.woodDark));
  out.push(part(slab(w + rim * 2, d + rim * 2, 0.3, 1, y - 0.1, 0.09, [w, d, 0.6]), C.wood));
  out.push(part(slab(w + 0.1, d + 0.1, 0.2, 0.55, y - 0.2, 0.01), C.felt));
  out.push(part(box(w - 1.6, 0.7, d - 1.4, 0, y - 1.3, 0, 0.1), C.woodDark));
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      out.push(part(lathe([[0, 0], [0.55, 0], [0.72, 0.3], [0.5, 0.75], [0.82, 1.5], [0.78, 2], [0.6, 2.6], [0, 2.6]], sx * (w / 2 - 1), 0, sz * (d / 2 - 1), 9), C.wood));
}

/** İnce belli bardak ve tabağı (çay bardağı koltuk eşyasında da aynı). Tabağın rengi koltuktan. */
export function teaGlass(add: (g: THREE.BufferGeometry, c: string, paint?: number) => void) {
  add(lathe([[0, 0], [0.5, 0], [0.86, 0.16], [0.9, 0.24], [0.6, 0.18], [0, 0.16]], 0, 0, 0, 12), '#ffffff', 1);
  add(lathe([[0, 0.17], [0.4, 0.17], [0.46, 0.34], [0.46, 0.55], [0.31, 0.92], [0.43, 1.4]], 0, 0, 0, 10), C.tea);
  add(lathe([[0.44, 1.4], [0, 1.41]], 0, 0, 0, 10), C.teaTop);
  add(lathe([[0.43, 1.4], [0.48, 1.62], [0.45, 1.64], [0.41, 1.42]], 0, 0, 0, 10), C.glass);
}

export function buildRoom() {
  const shell: Parts = [];
  floor(shell);
  walls(shell);
  const props: Parts = [];
  table(props);
  stove(props);
  counter(props);
  return { shell: merge(shell), props: merge(props) };
}

/** Işıklı pencere camı ve döşemeye düşen ışığı. */
export function windowLight() {
  const { z, y, w, h } = WINDOW;
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateY(Math.PI / 2).translate(LEFT + 0.05, y, z), new THREE.MeshBasicMaterial({ color: C.pane }));
  return [pane, sunPatch()];
}

/** Pencereden giren ışığın döşemedeki izi: pencerenin köşeleri güneş yönünde yere indirilir. */
function sunPatch() {
  const [sx, sy, sz] = LIGHT.sunFrom;
  const { z, y, w, h } = WINDOW;
  const g = new THREE.PlaneGeometry(1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const py = y + p.getY(i) * h * 1.15;
    const pz = z - p.getX(i) * w * 1.15;
    const t = py / sy;
    p.setXYZ(i, LEFT - sx * t, 0.03, pz - sz * t);
  }
  const n = 128;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const x = c.getContext('2d')!;
  x.filter = 'blur(2.5px)';
  x.fillStyle = '#fff';
  for (const px of [12, 68]) for (const py of [12, 68]) x.fillRect(px, py, 48, 48);
  const m = new THREE.MeshBasicMaterial({ color: C.sunPatch, map: new THREE.CanvasTexture(c), transparent: true, opacity: LIGHT.patch, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  return new THREE.Mesh(g, m);
}

/** Zemine oturma lekeleri: [x, z, en, boy]. */
export const CONTACTS: readonly (readonly [number, number, number, number])[] = [
  [0, 0, L.feltW + 5, L.feltD + 5],
  [-9.6, -6.6, 5.2, 4.8],
  [6.6, -8.1, 12, 4.6],
];
