// Liman Şehri: 22 m yarıçaplı virajlar (layPath), limana dönen uzun 180°, iki ters viraj, tramvay yolu atlaması,
// iki hız şeridi. Düz zemin. Binalar örnekli kutular (5 tip, tür başına tek çizim); pencereler tek dokudan,
// renk örnek başına. Bölgeler: atlamanın dışında liman, ortada park, göbekte meydan, iç kollarda çarşı,
// yarıkta tramvay. Sabit süsler iki birleşik geometri (gölge atan / atmayan).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DecorCtx, Track, TrackDef } from '../track';
import { blocksView, inChannel, instanced, merge, roundTreeGeo, scatter, tint, type Placement } from '../props';
import { CITY } from '../env/biomes';
import { instancedM, lowKeep } from '../env/decor';
import { toon, toonVC } from '../env/toon';
import { fbm, rng, smoothstep } from '../util';
import { layPath, type Part } from './path';

const G = CITY.ground;
const plazaA = new THREE.Color(G.a);
const plazaB = new THREE.Color(G.b);
const plazaDark = new THREE.Color(G.dark);
const sidewalk = new THREE.Color(G.edge);
const asphalt = new THREE.Color(0x5c5f68);
const park = new THREE.Color(0x76b04c);
const parkDark = new THREE.Color(0x5d9a40);
const pitTop = new THREE.Color(0xaeaaa2);
const pitBottom = new THREE.Color(0x55534f);
const dock = new THREE.Color(0x8d8a86);
/** Blok başına zemin tonu (düz gri yerine). */
const BLOCKS = [0xbcae9a, 0x9aa3ae, 0xb59f94, 0xa3ac98].map((c) => new THREE.Color(c));

/** Ara sokaklar (yalnız zemin rengi): bu ızgaranın üstüne bina konmaz. */
const STREET = 84;
const streetAt = (x: number, z: number) => {
  const a = Math.abs((((x + 30) % STREET) + STREET) % STREET - STREET / 2);
  const b = Math.abs((((z - 12) % STREET) + STREET) % STREET - STREET / 2);
  return Math.max(a, b) > STREET / 2 - 5;
};
/** Pistin içindeki parklar (ağaçlı, açık yeşil). */
const parkAt = (x: number, z: number) => fbm(x / 60 + 7, z / 60 - 3) > 0.32;

/** Başlangıçtan itibaren parçalar (yorumdaki sayı `start` indeksi). */
const PATH: Part[] = [
  103.11, // 0 başlangıç düzlüğü
  [90],
  12.78,
  [90],
  70.57,
  [-180], // 5 göbek
  63.24, // 6
  [90],
  13.35,
  [90],
  118.99, // 10 tramvay atlaması
  [90],
  57.02, // 12
  [-90],
  22.8,
  [90],
  13.11,
  [90],
  90, // 18 son düzlük
];
const { points, start } = layPath(PATH);

/** Göbek: 180°'lik virajın merkezi (yayın iki ucunun ortası). İçine yalnız dükkân konur. */
const HUB = { x: (points[start[5]][0] + points[start[6]][0]) / 2, z: (points[start[5]][1] + points[start[6]][1]) / 2 };

/** İç bölgeler [x0, x1, z0, z1]; buralara bina konmaz. */
type Rect = [number, number, number, number];
const PARK: Rect = [-62, 108, 10, 47];
const BAZAARS: Rect[] = [
  [HUB.x + 14, 108, 67, 91], // göbekten sağa iki düzlüğün arası
  [52, 108, 111, 148], // tramvay yarığının sağı
];
const SQUARE: Rect = [-34, 22, 48, 148]; // yarığın solu, göbeğin karşısı
const GOBEK: Rect = [HUB.x - 20, HUB.x + 14, HUB.z - 16, HUB.z + 16];
const inRect = ([x0, x1, z0, z1]: Rect, x: number, z: number) => x > x0 && x < x1 && z > z0 && z < z1;
const inZone = (x: number, z: number) => [PARK, ...BAZAARS, SQUARE, GOBEK].some((q) => inRect(q, x, z));

/** Liman: bu z'den sonrası rıhtım; QUAY'de arazi alçalır, SEA'de deniz başlar (yol z = 158'de). */
const PORT = 170, QUAY = 186, SEA = 196;

export const city: TrackDef = {
  info: { id: 'city', title: 'Liman Şehri', sub: 'Sık virajlar, tramvay atlaması' },
  halfWidth: 8,
  points,
  features: [
    { kind: 'speed', at: start[0], off: 22, d: 0 },
    { kind: 'items', at: start[0], off: 56.7 },
    { kind: 'items', at: start[6], off: 31.6 },
    { kind: 'gap', at: start[10], off: 53.5, len: 11, h: 2.1, ext: 45 },
    { kind: 'items', at: start[12], off: 28.5 },
    { kind: 'speed', at: start[18], off: 30, d: 0 },
  ],
  env: CITY,

  terrain(_x, z, near) {
    // Düz şehir: yolun biraz altında kaldırım/meydan; rıhtımın ötesi deniz dibi.
    return near.baseY - (z > QUAY ? 7 : 0.9);
  },
  terrainColor(x, z, h, _slope, near, out) {
    const block = Math.floor((x + 30) / STREET) * 3 + Math.floor((z - 12) / STREET) * 5;
    out.copy(plazaA).lerp(plazaB, fbm(x / 26, z / 26) * 0.5 + 0.5).lerp(BLOCKS[((block % 4) + 4) % 4], 0.6);
    if (fbm(x / 7, z / 7) > 0.35) out.lerp(plazaDark, 0.3);
    if (z > PORT) out.copy(dock).lerp(plazaDark, fbm(x / 9, z / 9) > 0.3 ? 0.35 : 0);
    else if (inRect(PARK, x, z)) out.copy(park).lerp(parkDark, fbm(x / 9, z / 9) * 0.5 + 0.5);
    else if (streetAt(x, z) && !inZone(x, z)) out.copy(asphalt);
    else if (near.dist > 30 && parkAt(x, z)) out.copy(park).lerp(parkDark, fbm(x / 9, z / 9) * 0.5 + 0.5);
    if (near.dist < 15.5) out.copy(sidewalk).lerp(plazaDark, fbm(x / 5, z / 5) > 0.4 ? 0.2 : 0);
    // Tramvay yarığı (x ≈ 37): kenar bandı dahil gri-bej, derine indikçe koyu.
    if (Math.abs(x - 37) < 16.5 && z > 108 && z < QUAY) out.copy(pitTop).lerp(pitBottom, smoothstep(0.5, 10, near.baseY - h));
  },
  decorate(track, root, ctx) {
    buildings(track, root, ctx);
    const k: Kit = { solid: [], flat: [], crates: [], trees: [] };
    harbor(track, k);
    tramPit(track, k, ctx);
    quarters(track, k, ctx);
    streetProps(track, root, ctx, k.trees);
    // Kasalar zeminden yukarı sıralı: düşük kalitede üst katlar düşer, havada kasa kalmaz.
    k.crates.sort((a, b) => a.y - b.y);
    const crates = instanced(crateGeo(), k.crates);
    crates.castShadow = true;
    root.add(lowKeep(crates, 0.5));
    const solid = new THREE.Mesh(merge(k.solid), toonVC());
    solid.castShadow = true;
    const flat = new THREE.Mesh(merge(k.flat), toonVC());
    solid.receiveShadow = flat.receiveShadow = true;
    root.add(solid, flat);
  },
};

// ------------------------------------------------------------------ binalar

/** Yüksek binanın kenarı yol merkezine en az bu kadar uzak (m). */
const TALL_CLEAR = 30;

/** Bina tipleri: taban × yükseklik (m). Kat 3 m, pencere aralığı 4 m (doku bir kat × bir pencere). */
const TYPES: [w: number, h: number, d: number][] = [
  [8, 6, 8], // dükkân
  [12, 9, 12],
  [14, 15, 12],
  [12, 24, 14],
  [16, 36, 16], // kule
];

function windowTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#2c3a4c';
  g.fillRect(12, 16, 40, 34);
  g.fillStyle = '#6a8fb4';
  g.fillRect(14, 18, 16, 14);
  g.fillStyle = '#dfe6ee';
  g.fillRect(8, 52, 48, 4);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Dükkân tentelerinin cephe renkleri (tip başına dört yüz). */
const AWNINGS = [
  ['#e8604c', '#2fa39a', '#f2b134', '#4a7fc8'],
  ['#3f9e6a', '#d9578a', '#e8604c', '#f2b134'],
];

/** Cephe boyunca tente bandı + üstünde tabela; uv dokunun beyaz köşesine. */
function awningGeo(w: number, d: number, colors: string[]) {
  return colors.flatMap((c, i) => {
    const len = (i < 2 ? d : w) - 1.2, off = (i < 2 ? w : d) / 2;
    const turn = [Math.PI / 2, -Math.PI / 2, 0, Math.PI][i];
    return [
      tint(new THREE.BoxGeometry(len, 0.25, 1.3).rotateX(0.35).translate(0, 2.7, off + 0.5), c),
      tint(new THREE.BoxGeometry(len * 0.6, 0.7, 0.15).translate(0, 3.55, off + 0.05), c),
    ].map((g) => {
      g.rotateY(turn);
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2).map((_, j) => (j % 2 ? 0.98 : 0.02)), 2));
      return g;
    });
  });
}

/** Kutu: duvarlarda metre başına UV (pencere ızgarası), çatı düz ve koyu (doku köşesindeki beyazdan). */
function buildingGeo(w: number, h: number, d: number, awnings?: string[]) {
  const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const ny = n.getY(i);
    let u = 0.02, v = 0.98, shade = 0.62;
    if (Math.abs(ny) < 0.5) {
      const along = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
      u = along / 4;
      v = p.getY(i) / 3;
      shade = 1;
    }
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
    col.set([shade, shade, shade], i * 3);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return awnings ? mergeGeometries([g, ...awningGeo(w, d, awnings)])! : g;
}

const WALLS = [0xf2e6d8, 0xe8d2bc, 0xd9dde4, 0xf4d9c6, 0xc9d6e2, 0xefe2c4, 0xe6c8b8, 0xdfe4d8].map((c) => new THREE.Color(c));

function buildings(track: Track, root: THREE.Group, ctx: DecorCtx) {
  const r = rng(31);
  const per: THREE.Matrix4[][] = TYPES.map(() => []);
  const cols: THREE.Color[][] = TYPES.map(() => []);
  const placed: { x: number; z: number; rad: number }[] = [];
  const free = (x: number, z: number, w: number, d: number, ry: number, roadPad: number) => {
    const rad = Math.hypot(w, d) / 2;
    for (const q of placed) if (Math.hypot(q.x - x, q.z - z) < (q.rad + rad) * 0.82) return false;
    // Köşeler, kenar ortaları ve merkez: yoldan (komşu kollar dahil), ara sokaktan, çukurdan uzak.
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const px = x + (a * w * c + b * d * s) / 2, pz = z + (-a * w * s + b * d * c) / 2;
      if (track.nearest(px, pz).dist < track.wallD + roadPad) return false;
      if (streetAt(px, pz) || inChannel(track, px, pz, 4) || inZone(px, pz) || pz > PORT - 2) return false;
    }
    placed.push({ x, z, rad });
    return true;
  };
  const put = (t: number, x: number, z: number, ry: number) => {
    const sc = 0.9 + r() * 0.2;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, ctx.groundAt(x, z) - 0.2, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)),
      new THREE.Vector3(sc, sc, sc),
    );
    per[t].push(m);
    cols[t].push(WALLS[Math.floor(r() * WALLS.length)].clone().multiplyScalar(0.92 + r() * 0.1));
  };
  // Yüksek (9 m üstü) bina grup kamerasını kapatır: yalnız bütün taban pistin sınır kutusunun dışında (kolların
  // arasında değil) ve her yol kolunun merkezine TALL_CLEAR m'den uzaksa.
  const canBeTall = (t: number, x: number, z: number, ry: number) => {
    const [w, , d] = TYPES[t];
    const c = Math.cos(ry), s = Math.sin(ry), b = track.bounds;
    for (let a = -1; a <= 1; a += 0.5)
      for (let e = -1; e <= 1; e += 0.5) {
        // 1.1: `put`taki en büyük ölçek.
        const px = x + ((a * w * c + e * d * s) / 2) * 1.1, pz = z + ((-a * w * s + e * d * c) / 2) * 1.1;
        if (px > b.minX && px < b.maxX && pz > b.minZ && pz < b.maxZ) return false;
        if (track.nearest(px, pz).dist < TALL_CLEAR) return false;
      }
    return true;
  };
  // Ön sıra: sokak boyunca iki yanda, cephe yola paralel. Hepsi yola yakın olduğundan alçak; göbekte yalnız dükkân.
  for (let s = 0; s < track.L; s += 7 + r() * 6) {
    if (track.wrap(s + 22) < 44) continue; // başlangıç kapısı
    const p = track.at(s);
    for (const side of [-1, 1]) {
      const roll = r();
      const gap = track.wallD + 3 + r() * 2;
      const t = roll < 0.35 ? 0 : 1;
      const place = (t: number) => {
        const dist = gap + TYPES[t][2] / 2;
        return [p.x - p.tz * dist * side, p.z + p.tx * dist * side];
      };
      const [x, z] = place(t);
      const [w, , d] = TYPES[t];
      const ry = -Math.atan2(p.tz, p.tx);
      if (free(x, z, w, d, ry, 2.5)) put(t, x, z, ry);
    }
  }
  // Arka sıralar ve uzak bloklar (dışarıda yüksek).
  for (let i = 0; i < 420; i++) {
    const b = track.bounds;
    const x = b.minX - 120 + r() * (b.maxX - b.minX + 240);
    const z = b.minZ - 120 + r() * (b.maxZ - b.minZ + 240);
    const nr = track.nearest(x, z);
    if (nr.dist < 28 || blocksView(track, nr)) continue;
    const inside = x > b.minX + 20 && x < b.maxX - 20 && z > b.minZ + 20 && z < b.maxZ - 20;
    if (inside && parkAt(x, z)) continue;
    let t = inside ? (r() < 0.6 ? 1 : 2) : nr.dist > 60 ? (r() < 0.5 ? 4 : 3) : r() < 0.5 ? 3 : 2;
    // Izgaraya hizalı (sokak düzeni).
    const ry = r() < 0.5 ? 0 : Math.PI / 2;
    if (TYPES[t][1] > 9 && !canBeTall(t, x, z, ry)) t = 1;
    const [w, , d] = TYPES[t];
    if (free(x, z, w, d, ry, 6)) put(t, x, z, ry);
  }
  const mat = toon({ map: windowTex(), vertexColors: true });
  TYPES.forEach(([w, h, d], t) => {
    if (!per[t].length) return;
    const mesh = instancedM(buildingGeo(w, h, d, AWNINGS[t]), mat, per[t], cols[t]);
    mesh.castShadow = t > 0;
    mesh.receiveShadow = true;
    root.add(mesh);
  });
}

// ------------------------------------------------------------------ sabit süs yardımcıları

interface Kit {
  /** Gölge atan / atmayan birleşik parçalar, konteynerler, iç bölge ağaçları. */
  solid: THREE.BufferGeometry[];
  flat: THREE.BufferGeometry[];
  crates: Placement[];
  trees: Placement[];
}

/** Zemin (düz şehir: yol tabanı 0). */
const Y = -0.9;

export const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string) =>
  tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);

/** Noktanın r yarıçapı yolun omzundan en az 1,5 m uzakta mı? */
const clear = (track: Track, x: number, z: number, r: number) => track.nearest(x, z).dist - r >= track.wallD + 1.5;

/** Düz parçayı araziye oturtur (viraj eğimi zemini yolun 30 m ötesine kadar kaldırır/indirir). */
function drape(g: THREE.BufferGeometry, ctx: DecorCtx) {
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + ctx.groundAt(p.getX(i), p.getZ(i)) - Y);
  return g;
}

/** Dikdörtgeni iki renkli karolarla döşer; kenar karoları yol omzunun altında biter, yarık atlanır. */
function pave(track: Track, k: Kit, ctx: DecorCtx, [x0, x1, z0, z1]: Rect, size: number, a: string, b: string, skip?: (x: number, z: number) => boolean) {
  const nx = Math.round((x1 - x0) / size), nz = Math.round((z1 - z0) / size);
  const w = (x1 - x0) / nx, d = (z1 - z0) / nz;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const x = x0 + (i + 0.5) * w, z = z0 + (j + 0.5) * d;
      if (track.nearest(x, z).dist < track.wallD - 1.5 || inChannel(track, x, z, 8) || skip?.(x, z)) continue;
      k.flat.push(drape(tint(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(x, Y + 0.12, z), (i + j) % 2 ? a : b), ctx));
    }
}

const disc = (ctx: DecorCtx, r: number, x: number, z: number, lift: number, c: string) =>
  drape(tint(new THREE.RingGeometry(0.01, r, 16, r > 6 ? 3 : 1).rotateX(-Math.PI / 2).translate(x, Y + lift, z), c), ctx);

// ------------------------------------------------------------------ liman

/** 6 m'lik konteyner: gövde + oluk çıtaları (renk örnekten). */
export function crateGeo() {
  const parts = [box(6, 2.6, 2.5, 0, 1.3, 0, '#e8e8e8')];
  const rib = () => new THREE.PlaneGeometry(0.35, 2.25);
  for (const x of [-2.2, -0.75, 0.75, 2.2])
    parts.push(tint(rib().translate(x, 1.3, 1.27), '#b4b4b4'), tint(rib().rotateY(Math.PI).translate(x, 1.3, -1.27), '#b4b4b4'));
  return merge(parts);
}

export const CRATE_COLORS = [0xd4533f, 0x2f6fb5, 0x2a9d8f, 0xe58a2b, 0x7a9a45, 0xe9e4da, 0x8c4a78].map((c) => new THREE.Color(c));

/** Rıhtım vinci: deniz +z'de; ayaklar yerel z = 0..8, bom denize uzanır. */
export function craneGeo() {
  const c = '#f2a01e', dark = '#3a3d44';
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-5, 5])
    for (const z of [0, 8]) parts.push(box(1.1, 20, 1.1, x, 10, z, c), box(1.8, 1.2, 2.4, x, 0.6, z, dark));
  for (const x of [-5, 5]) parts.push(box(0.8, 0.9, 8, x, 7, 4, c), box(0.8, 0.9, 8, x, 19.5, 4, c));
  for (const z of [0, 8]) parts.push(box(10, 1.1, 0.9, 0, 19.5, z, c));
  parts.push(
    box(2.6, 1.8, 36, 0, 21, 18, c), // bom
    box(5, 3, 5, 0, 23.2, 2, '#e9e4da'), // makine dairesi
    box(1, 9, 1, 0, 26, 8, c),
    box(0.3, 0.3, 27, 0, 26, 19, dark), // gergi
    box(2.4, 1.6, 2.4, 0, 19.4, 24, '#e9e4da'), // kabin
    box(0.15, 8, 0.15, -2, 16, 30, dark),
    box(0.15, 8, 0.15, 2, 16, 30, dark),
    box(6, 2.6, 2.5, 0, 10.8, 30, '#d4533f'), // asılı kasa
  );
  return merge(parts);
}

export function shipGeo() {
  const L = 38, W = 8;
  const hull = (scale: number, y0: number, h: number, c: string) => {
    const s = new THREE.Shape();
    s.moveTo(-L, -W);
    s.lineTo(L - 14, -W);
    s.lineTo(L, 0);
    s.lineTo(L - 14, W);
    s.lineTo(-L, W);
    return tint(new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).scale(scale, 1, scale).translate(0, y0, 0), c);
  };
  return merge([
    hull(0.985, -4, 2.6, '#b8402f'),
    hull(1, -1.4, 4, '#2d3a55'),
    hull(0.94, 2.6, 0.4, '#c9c4b8'),
    box(9, 8, 12, -30, 7, 0, '#f1ede4'), // köprü üstü
    box(9.3, 1.2, 12.3, -30, 9.3, 0, '#35465c'),
    box(3.4, 5, 3.4, -32, 13.5, 0, '#e8604c'),
    box(3.7, 1, 3.7, -32, 16.4, 0, '#2d3a55'),
  ]);
}

function harbor(track: Track, k: Kit) {
  const r = rng(53);
  const b = track.bounds;
  const x0 = b.minX - 260, x1 = b.maxX + 260;
  const crate = (x: number, y: number, z: number, ry = 0) =>
    k.crates.push({ x, y, z, s: 1, ry, color: CRATE_COLORS[Math.floor(r() * CRATE_COLORS.length)] });

  // Deniz, rıhtım bloğu (arazinin eğimini örter), kenar şeridi ve babalar.
  k.flat.push(tint(new THREE.PlaneGeometry(x1 - x0, 420).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, -3, SEA + 209), '#2e86b4'));
  k.flat.push(box(x1 - x0, 7, SEA - QUAY + 0.6, (x0 + x1) / 2, Y - 3.44, (QUAY + SEA) / 2 - 0.3, '#9b968e'));
  k.flat.push(box(x1 - x0, 0.1, 0.9, (x0 + x1) / 2, Y + 0.12, SEA - 0.7, '#f2b134'));
  for (let x = b.minX - 40; x < b.maxX + 60; x += 9) k.solid.push(box(0.8, 0.9, 0.8, x, Y + 0.45, SEA - 1.8, '#33363d'));
  // Dalga köpükleri: denizi düz plaka olmaktan çıkarır.
  const f = rng(54);
  for (let i = 0; i < 50; i++) {
    const w = 3 + f() * 6;
    k.flat.push(tint(new THREE.PlaneGeometry(w, 0.5).rotateX(-Math.PI / 2).translate(b.minX - 90 + f() * (b.maxX - b.minX + 180), -2.9, SEA + 3 + f() * 90), '#8cc9e0'));
  }

  const cranes = [4, 72, 128];
  for (const x of cranes) k.solid.push(craneGeo().translate(x, Y, 188));

  // Konteyner yığınları: üçlü kümeler; viraj diplerinde tek kat.
  const c = track.channels[0];
  for (let gx = b.minX - 16; gx < b.maxX + 30; gx += 16.5) {
    const corner = gx < -30 || gx > 92;
    for (const z of [173.5, 177, 181.5]) {
      if (r() < 0.22) continue;
      for (let i = 0; i < 2; i++) {
        const x = gx + i * 6.3;
        if (Math.abs(x - c.x) < 17 || cranes.some((cx) => Math.abs(x - cx) < 9 && z > 180) || !clear(track, x, z, 3.3)) continue;
        const high = corner ? 1 : 1 + Math.floor(r() * (z > 180 ? 3 : 2));
        for (let l = 0; l < high; l++) crate(x, Y + l * 2.6, z);
      }
    }
  }

  // Yük gemisi, güvertesinde kasalar.
  const sx = 40, sz = 215;
  k.solid.push(shipGeo().translate(sx, 0, sz));
  for (let i = 0; i < 7; i++)
    for (const dz of [-4, 0, 4]) {
      const high = 1 + Math.floor(r() * 2.4);
      for (let l = 0; l < high; l++) crate(sx - 20 + i * 6.3, 3 + l * 2.6, sz + dz * 0.95);
    }
}

// ------------------------------------------------------------------ tramvay yarığı

function tramPit(track: Track, k: Kit, ctx: DecorCtx) {
  const c = track.channels[0];
  // Traversler ve raylar yarığın düz dibinde.
  const from = c.z - 29, to = QUAY - 1;
  const floor = ctx.groundAt(c.x, c.z);
  for (let z = from; z < to; z += 2)
    k.flat.push(tint(new THREE.PlaneGeometry(4.2, 0.7).rotateX(-Math.PI / 2).translate(c.x, floor + 0.12, z), '#8a6746'));
  for (const dx of [-1.2, 1.2]) k.flat.push(box(0.25, 0.22, to - from, c.x + dx, floor + 0.22, (from + to) / 2, '#d5d9e0'));
  // Durmuş iki vagon, atlama ağzının iç tarafında.
  const zt = c.z - 19.5, y = ctx.groundAt(c.x, zt);
  for (const dz of [-4.4, 4.4]) {
    const z = zt + dz;
    k.solid.push(
      box(4.2, 1.6, 8.2, c.x, y + 1.5, z, '#e0453a'),
      box(4.3, 1.3, 7.4, c.x, y + 2.95, z, '#33465e'),
      box(4.4, 0.7, 8.2, c.x, y + 3.95, z, '#f6efd8'),
      box(2.4, 0.5, 5, c.x, y + 4.5, z, '#f2b134'),
      box(3, 0.8, 6.8, c.x, y + 0.4, z, '#2b2d33'),
    );
    for (const off of [-2.4, 0, 2.4]) k.solid.push(box(4.4, 1.3, 0.3, c.x, y + 2.95, z + off, '#f6efd8'));
  }
  // Yarık kenarında sarı-koyu uyarı korkuluğu.
  for (const side of [-1, 1])
    for (let z = c.z - 40, i = 0; z < PORT + 14; z += 2.4, i++) {
      const x = c.x + side * (c.halfW + 8.6);
      if (clear(track, x, z, 1.3)) k.solid.push(box(0.5, 0.9, 2.4, x, Y + 0.45, z, i % 2 ? '#f2b134' : '#3a3d44'));
    }
}

// ------------------------------------------------------------------ park, göbek, çarşı

/** Çizgili tenteli tezgâh (4 x 3 m, 3,2 m). */
function stallGeo(color: string) {
  const parts = [box(3.4, 1.1, 1.4, 0, 0.55, 0.3, '#a9754a')];
  for (const x of [-1.8, 1.8])
    for (const z of [-1.1, 1.1]) parts.push(tint(new THREE.CylinderGeometry(0.1, 0.1, 2.6, 3, 1, true).translate(x, 1.3, z), '#5a4636'));
  for (let i = 0; i < 5; i++)
    parts.push(tint(new THREE.BoxGeometry(0.84, 0.16, 3.3).rotateX(0.2).translate((i - 2) * 0.84, 2.85, 0), i % 2 ? '#f6f1e4' : color));
  // Tezgâhtaki meyve kasaları.
  ['#e8604c', '#f2b134', '#7fb648'].forEach((c, i) =>
    parts.push(tint(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2).translate((i - 1) * 1.05, 1.12, 0.3), c)));
  return merge(parts);
}

function quarters(track: Track, k: Kit, ctx: DecorCtx) {
  const r = rng(59);
  const tree = (x: number, z: number, s = 0.45 + r() * 0.1) => {
    if (!clear(track, x, z, 2.6 * s) || inChannel(track, x, z, 9)) return;
    const color = new THREE.Color().setHSL(CITY.foliage.h + r() * 0.05, CITY.foliage.s + r() * 0.15, CITY.foliage.l + r() * 0.1).multiplyScalar(1.4);
    k.trees.push({ x, z, y: ctx.groundAt(x, z), s, ry: r() * 6.3, color });
  };

  // Göbek: taş halka, çim, çiçek halkası, iki katlı fıskiye.
  const { x: hx, z: hz } = HUB;
  pave(track, k, ctx, [hx - 16, hx + 12, hz - 16, hz + 16], 4, '#d9c7a8', '#cbb794');
  k.flat.push(disc(ctx, 10, hx, hz, 0.19, '#efe6d2'), disc(ctx, 9.1, hx, hz, 0.24, '#6fb548'), disc(ctx, 5.2, hx, hz, 0.29, '#efe6d2'));
  const hy = ctx.groundAt(hx, hz);
  const petals = ['#e8604c', '#f2b134', '#f4f4f5', '#d9578a'];
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    k.flat.push(tint(new THREE.OctahedronGeometry(0.75).scale(1, 0.6, 1).translate(hx + Math.cos(a) * 7.4, ctx.groundAt(hx + Math.cos(a) * 7.4, hz + Math.sin(a) * 7.4) + 0.45, hz + Math.sin(a) * 7.4), petals[Math.floor(i / 3) % 4]));
  }
  const round = (rt: number, rb: number, h: number, y: number, c: string) =>
    tint(new THREE.CylinderGeometry(rt, rb, h, 12).translate(hx, hy + y, hz), c);
  k.solid.push(
    round(4.3, 4.5, 0.9, 0.45, '#d8d2c4'),
    round(3.7, 3.7, 0.1, 0.92, '#52b6e0'),
    round(0.6, 0.9, 2, 1.6, '#d8d2c4'),
    round(1.7, 0.8, 0.5, 2.5, '#d8d2c4'),
    round(1.45, 1.45, 0.1, 2.77, '#52b6e0'),
    round(0.12, 0.45, 1, 3.2, '#cdeefa'),
  );

  // Çarşı: sıcak parke, iki sıra tezgâh, aralarda küçük ağaç.
  const stalls = ['#e8604c', '#2fa39a', '#f2a01e', '#4a7fc8', '#d9578a'];
  let n = 0;
  // Parke, tezgâh alanından geniş: kenarı yol omzunda ya da düz bir çizgide biter.
  pave(track, k, ctx, [hx + 12, 108, 64, 94], 4.5, '#d9a877', '#c99466');
  pave(track, k, ctx, [52, 116, 108, 153], 4.5, '#d9a877', '#c99466');
  for (const q of BAZAARS) {
    for (let z = q[2] + 7, row = 0; z < q[3] - 4; z += 9, row++)
      for (let x = q[0] + 4 + (row % 2) * 2; x < q[1] - 3; x += 7) {
        if (!clear(track, x, z, 2.6)) continue;
        if (n % 7 === 3) tree(x, z);
        else k.solid.push(stallGeo(stalls[n % 5]).rotateY(row % 2 ? Math.PI : 0).translate(x, ctx.groundAt(x, z), z));
        n++;
      }
  }

  // Yarığın solu: meydan, alçak saat kulesi, çevresinde ağaç adaları ve iki kafe tezgâhı.
  // Göbek kolunun içi (çim halka) hariç, yol kollarına kadar.
  pave(track, k, ctx, [-45, 32, 47, 153], 5, '#c9bfd6', '#b8adc8', (x, z) => x > hx - 22 && Math.abs(z - hz) < 22);
  const mx = -6, mz = 126, my = ctx.groundAt(mx, mz);
  k.solid.push(box(3, 0.5, 3, mx, my + 0.25, mz, '#d8d2c4'), box(1.4, 1.8, 1.4, mx, my + 1.4, mz, '#4a7fc8'), box(2, 1.2, 2, mx, my + 2.9, mz, '#f6f1e4'));
  k.solid.push(tint(new THREE.ConeGeometry(1.7, 1, 4).rotateY(Math.PI / 4).translate(mx, my + 4, mz), '#e8604c'));
  for (const [x, z] of [[-12, 55], [-27, 70], [-22, 98], [-8, 82], [-22, 119], [-22, 139], [11, 119], [11, 139]] as const) {
    if (!clear(track, x, z, 4)) continue;
    k.flat.push(disc(ctx, 4, x, z, 0.19, '#efe6d2'), disc(ctx, 3.4, x, z, 0.24, '#6fb548'));
    for (let i = 0; i < 3; i++) tree(x + Math.cos(i * 2.1) * 2, z + Math.sin(i * 2.1) * 2);
  }
  for (const [x, z, c] of [[-7, 101, '#e8604c'], [-6, 68, '#2fa39a'], [-19, 130, '#f2a01e']] as const)
    if (clear(track, x, z, 2.6)) k.solid.push(stallGeo(c).translate(x, ctx.groundAt(x, z), z));

  // Park: kum yollar, gölgelik (kameriye), ağaç kümeleri, çiçek adaları.
  pave(track, k, ctx, [-60, 106, 26, 31], 2.5, '#e2cf9f', '#d8c390');
  for (const x of [-22, 46]) pave(track, k, ctx, [x, x + 5, 11, 46], 2.5, '#e2cf9f', '#d8c390');
  for (const [x, z] of [[18, 28], [80, 28]] as const) {
    k.flat.push(disc(ctx, 6.5, x, z, 0.19, '#e2cf9f'));
    const y = ctx.groundAt(x, z);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      k.solid.push(box(0.3, 2.6, 0.3, x + Math.cos(a) * 3, y + 1.3, z + Math.sin(a) * 3, '#f6f1e4'));
    }
    k.solid.push(tint(new THREE.ConeGeometry(4.2, 1.6, 6).translate(x, y + 3.4, z), '#2fa39a'), box(6, 0.3, 6, x, y + 0.15, z, '#d8d2c4'));
  }
  for (let i = 0; i < 40; i++) {
    const x = -56 + (i / 40) * 158 + r() * 3, z = i % 2 ? 15 + r() * 6 : 36 + r() * 7;
    if (Math.abs(x - 18) < 9 || Math.abs(x - 80) < 9 || Math.abs(x + 19.5) < 5 || Math.abs(x - 48.5) < 5) continue;
    if (i % 7 !== 3 && i % 7 !== 6) for (let j = 0; j < 2; j++) tree(x + j * 2.4 - 1.2, z + r() * 3 - 1.5, 0.48 + r() * 0.1);
    else if (clear(track, x, z, 3)) {
      for (let j = 0; j < 6; j++)
        k.flat.push(tint(new THREE.OctahedronGeometry(0.7).scale(1, 0.6, 1).translate(x + r() * 4 - 2, ctx.groundAt(x, z) + 0.4, z + r() * 3 - 1.5), petals[i % 4]));
    }
  }

  // Ara sokak kavşaklarında yaya geçitleri.
  for (let ix = -3; ix <= 4; ix++)
    for (let iz = -2; iz <= 2; iz++) {
      const x = -30 + ix * STREET, z = 12 + iz * STREET;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const)
        for (let j = -2; j <= 2; j++) {
          const px = x + dx * 7.5 + dz * j * 1.8, pz = z + dz * 7.5 + dx * j * 1.8;
          if (pz > PORT || inZone(px, pz) || !clear(track, px, pz, 2) || inChannel(track, px, pz, 9)) continue;
          k.flat.push(drape(tint(new THREE.PlaneGeometry(dx ? 3 : 0.9, dx ? 0.9 : 3).rotateX(-Math.PI / 2).translate(px, Y + 0.08, pz), '#e8e8ea'), ctx));
        }
    }
}

// ------------------------------------------------------------------ sokak süsleri

function streetProps(track: Track, root: THREE.Group, ctx: DecorCtx, zoneTrees: Placement[]) {
  const r = rng(47);
  // Sokak lambaları: düzlüklerde iki yanda sırayla (direk + kol + lamba tek geometri).
  const lamp = (() => {
    const pole = tint(new THREE.CylinderGeometry(0.14, 0.2, 7, 6).translate(0, 3.5, 0), '#3a3d44');
    const arm = tint(new THREE.BoxGeometry(2.2, 0.16, 0.16).translate(-1.0, 6.9, 0), '#3a3d44');
    const head = tint(new THREE.BoxGeometry(0.9, 0.25, 0.5).translate(-2.0, 6.8, 0), '#f4f0d8');
    return [pole, arm, head];
  })();
  const lamps: Placement[] = [];
  let k = 0;
  for (let s = 10; s < track.L; s += 30) {
    const p = track.at(s);
    if (Math.abs(p.k) > 0.012) continue;
    const sg = k++ % 2 ? 1 : -1;
    const d = sg * (track.wallD + 1.4);
    const x = p.x - p.tz * d, z = p.z + p.tx * d;
    // Komşu kolun yoluna/omzuna direk gelmesin.
    if (inChannel(track, x, z, 8) || track.nearest(x, z).dist < track.wallD + 1) continue;
    // Kol yola uzansın: yerel -x yola bakar.
    lamps.push({ x, z, y: ctx.groundAt(x, z), s: 1, ry: -Math.atan2(p.tz, p.tx) + (sg > 0 ? -Math.PI / 2 : Math.PI / 2) });
  }
  const lm = instanced(merge(lamp), lamps);
  lm.castShadow = true;
  root.add(lowKeep(lm, 0.6));
  // Parklarda ve kaldırım ağaçları (rüzgârda hafif).
  const trees = scatter(track, r, 260 - zoneTrees.length, track.wallD + 4, 160, (x, z, nr) => !blocksView(track, nr) && !streetAt(x, z) && !inChannel(track, x, z, 8) && !inZone(x, z) && z < PORT - 3 && (parkAt(x, z) || nr.dist < 16));
  for (const t of trees) {
    t.s = 0.7 + r() * 0.4;
    t.ry = r() * 6.3;
    t.color = new THREE.Color().setHSL(CITY.foliage.h + r() * 0.05, CITY.foliage.s + r() * 0.15, CITY.foliage.l + r() * 0.1).multiplyScalar(1.4);
  }
  // Bölge ağaçları önde: düşük kalitede onlar kalır.
  const tm = instanced(roundTreeGeo(), [...zoneTrees, ...trees], toonVC('vc', 'tree'));
  tm.castShadow = true;
  root.add(lowKeep(tm, 0.37));
}
