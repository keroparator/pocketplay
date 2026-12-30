// Liman Şehri: 22 m yarıçaplı virajlar (layPath), limana dönen uzun 180°, iki ters viraj, tramvay yolu atlaması,
// iki hız şeridi. Düz zemin. Binalar örnekli kutular (5 tip, tür başına tek çizim); pencereler tek dokudan,
// renk örnek başına.
import * as THREE from 'three';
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
const pit = new THREE.Color(G.low);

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
/** Göbek ve iki yanındaki düzlüklerin arası. */
const inHub = (x: number, z: number) => x > HUB.x - 22 && x < HUB.x + 66 && Math.abs(z - HUB.z) < 22;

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

  terrain(_x, _z, near) {
    // Düz şehir: yolun biraz altında kaldırım/meydan.
    return near.baseY - 0.9;
  },
  terrainColor(x, z, h, _slope, near, out) {
    out.copy(plazaA).lerp(plazaB, fbm(x / 26, z / 26) * 0.5 + 0.5);
    if (fbm(x / 7, z / 7) > 0.35) out.lerp(plazaDark, 0.3);
    if (streetAt(x, z)) out.copy(asphalt);
    else if (near.dist > 30 && parkAt(x, z)) out.copy(park).lerp(parkDark, fbm(x / 9, z / 9) * 0.5 + 0.5);
    if (near.dist < 15.5) out.copy(sidewalk).lerp(plazaDark, fbm(x / 5, z / 5) > 0.4 ? 0.2 : 0);
    if (h < near.baseY - 2.5) out.lerp(pit, smoothstep(-2.5, -6, h - near.baseY));
  },
  decorate(track, root, ctx) {
    buildings(track, root, ctx);
    streetProps(track, root, ctx);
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

/** Kutu: duvarlarda metre başına UV (pencere ızgarası), çatı düz ve koyu (doku köşesindeki beyazdan). */
function buildingGeo(w: number, h: number, d: number) {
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
  return g;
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
      if (streetAt(px, pz) || inChannel(track, px, pz, 4)) return false;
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
      const low = inHub(...(place(t) as [number, number])) ? 0 : t;
      const [x, z] = place(low);
      const [w, , d] = TYPES[low];
      const ry = -Math.atan2(p.tz, p.tx);
      if (free(x, z, w, d, ry, 2.5)) put(low, x, z, ry);
    }
  }
  // Arka sıralar ve uzak bloklar (dışarıda yüksek).
  for (let i = 0; i < 420; i++) {
    const b = track.bounds;
    const x = b.minX - 120 + r() * (b.maxX - b.minX + 240);
    const z = b.minZ - 120 + r() * (b.maxZ - b.minZ + 240);
    const nr = track.nearest(x, z);
    if (nr.dist < 28 || blocksView(track, nr) || inHub(x, z)) continue;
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
    const mesh = instancedM(buildingGeo(w, h, d), mat, per[t], cols[t]);
    mesh.castShadow = t > 0;
    mesh.receiveShadow = true;
    root.add(mesh);
  });
}

// ------------------------------------------------------------------ sokak süsleri

function streetProps(track: Track, root: THREE.Group, ctx: DecorCtx) {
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
  const trees = scatter(track, r, 260, track.wallD + 4, 160, (x, z, nr) => !blocksView(track, nr) && !streetAt(x, z) && !inChannel(track, x, z, 8) && (parkAt(x, z) || nr.dist < 16));
  for (const t of trees) {
    t.s = 0.7 + r() * 0.4;
    t.ry = r() * 6.3;
    t.color = new THREE.Color().setHSL(CITY.foliage.h + r() * 0.05, CITY.foliage.s + r() * 0.15, CITY.foliage.l + r() * 0.1).multiplyScalar(1.4);
  }
  const tm = instanced(roundTreeGeo(), trees, toonVC('vc', 'tree'));
  tm.castShadow = true;
  root.add(lowKeep(tm, 0.5));
}
