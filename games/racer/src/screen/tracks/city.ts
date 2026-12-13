// Liman Şehri: dik açılı sokaklar (drift virajları), uzun bulvar (rüzgâr tüneli), hız şeritleri, şantiye
// çukuru atlaması, şikan ve sokak arası kestirme (dar ara sokak, ana yolun dolandığı blokun içinden).
// Binalar örnekli kutular (5 tip, tür başına tek çizim); pencereler tek dokudan, renk örnek başına.
import * as THREE from 'three';
import type { DecorCtx, Track, TrackDef } from '../track';
import { blocksView, inChannel, instanced, merge, roundTreeGeo, scatter, tint, type Placement } from '../props';
import { CITY } from '../env/biomes';
import { instancedM, lowKeep } from '../env/decor';
import { toon, toonVC } from '../env/toon';
import { fbm, rng, smoothstep } from '../util';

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

export const city: TrackDef = {
  info: { id: 'city', title: 'Liman Şehri', sub: 'Şehir · dik virajlar, hız şeritleri, şantiye atlaması, ara sokak' },
  halfWidth: 8,
  points: [
    [0, 0, 0], // 0 başlangıç, bulvar (doğu)
    [90, 0, 0],
    [170, 0, 0],
    [200, 0, 0], // 3 sağ viraj (güney)
    [222, 8, 0],
    [230, 30, 0],
    [230, 80, 0], // 6 güney sokak: şantiye atlaması
    [230, 150, 0],
    [227, 180, 0], // 8 sağ viraj (batı)
    [212, 197, 0],
    [185, 200, 0],
    [135, 203, 0], // 11 ana yol sola kıvrılıp bloku dolanır; kestirme düz gider
    [113, 219, 0],
    [90, 224, 0],
    [60, 224, 0],
    [38, 218, 0],
    [22, 204, 0], // 16 bloğun öbür ucu, yollar birleşir
    [-8, 200, 0],
    [-40, 200, 0],
    [-62, 192, 0], // 19 sağ viraj (kuzey)
    [-70, 170, 0],
    [-70, 130, 0], // 21 şikan
    [-50, 105, 0],
    [-50, 80, 0],
    [-70, 55, 0],
    [-70, 30, 0], // 25 sağ viraj (doğu)
    [-63, 8, 0],
    [-42, 0, 0],
  ],
  features: [
    { kind: 'items', at: 1, off: -30 },
    { kind: 'speed', at: 1, off: 20, d: -3.5 },
    { kind: 'speed', at: 2, off: -10, d: 3.5 },
    { kind: 'speed', at: 5, off: 10, d: 0 },
    { kind: 'gap', at: 6, off: 18, len: 11, h: 2.1 },
    { kind: 'items', at: 7, off: -5 },
    { kind: 'items', at: 18, off: 10 },
    { kind: 'speed', at: 23, off: 6, d: 0 },
    { kind: 'ramp', at: 25, off: -2, len: 10, h: 1.6 },
  ],
  // Ara sokak: ana yol sola kıvrılıp bloğu dolanırken sağdan düz devam eder. Dar (ana yolun %40'ı), iki
  // yanda alçak dükkânlar; ortada hafif kıvrım. Kazanç bot hızında ~1–1,5 sn (main.ts ölçümü notes.md'de).
  shortcuts: [
    {
      from: { at: 11, off: -6, d: 5 },
      to: { at: 16, off: 6, d: 5 },
      via: [
        [106, 197.5, 0],
        [86, 203, 0],
        [66, 197.5, 0],
      ],
      halfWidth: 3,
    },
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
    // Köşeler ve merkez: yoldan, kestirmeden, ara sokaktan, çukurdan uzak.
    const c = Math.cos(ry), s = Math.sin(ry);
    for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const px = x + (a * w * c + b * d * s) / 2, pz = z + (-a * w * s + b * d * c) / 2;
      if (track.nearest(px, pz).dist < track.wallD + roadPad) return false;
      if (!track.clearOfBranches(px, pz, roadPad)) return false;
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
  // Ön sıra: sokak boyunca iki yanda, cephe yola paralel. İç taraf (virajın içi, pistin içi) alçak.
  for (let s = 0; s < track.L; s += 7 + r() * 6) {
    if (track.wrap(s + 22) < 44) continue; // başlangıç kapısı
    const p = track.at(s);
    for (const side of [-1, 1]) {
      const inner = side > 0; // saat yönünde pist: sağ = içerisi
      const t = inner ? (r() < 0.55 ? 1 : r() < 0.6 ? 2 : 0) : r() < 0.3 ? 2 : r() < 0.6 ? 3 : 4;
      const [w, , d] = TYPES[t];
      const dist = track.wallD + 3 + d / 2 + r() * 2;
      const x = p.x - p.tz * dist * side, z = p.z + p.tx * dist * side;
      const nr = track.nearest(x, z);
      if (blocksView(track, nr) && TYPES[t][1] > 9) continue;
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
    const t = inside ? (r() < 0.6 ? 1 : 2) : nr.dist > 60 ? (r() < 0.5 ? 4 : 3) : r() < 0.5 ? 3 : 2;
    const [w, , d] = TYPES[t];
    // Izgaraya hizalı (sokak düzeni).
    const ry = r() < 0.5 ? 0 : Math.PI / 2;
    if (free(x, z, w, d, ry, 6)) put(t, x, z, ry);
  }
  // Ara sokak: iki yanında alçak dükkânlar (dar geçişi okutur; kamera üstünden görür).
  for (const br of track.branches) {
    const p = br.path;
    for (let s = br.uA + 6; s < br.uB - 6; s += 9) {
      const q = p.at(s);
      for (const side of [-1, 1]) {
        const dist = p.wallD + 0.6 + TYPES[0][2] / 2;
        const x = q.x - q.tz * dist * side, z = q.z + q.tx * dist * side;
        const ry = -Math.atan2(q.tz, q.tx);
        if (free(x, z, TYPES[0][0], TYPES[0][2], ry, 1)) put(0, x, z, ry);
      }
    }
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
    if (inChannel(track, x, z, 2) || !track.clearOfBranches(x, z, 1) || track.openSide[track.idx(s)] === sg) continue;
    // Kol yola uzansın: yerel -x yola bakar.
    lamps.push({ x, z, y: ctx.groundAt(x, z), s: 1, ry: -Math.atan2(p.tz, p.tx) + (sg > 0 ? -Math.PI / 2 : Math.PI / 2) });
  }
  const lm = instanced(merge(lamp), lamps);
  lm.castShadow = true;
  root.add(lowKeep(lm, 0.6));
  // Parklarda ve kaldırım ağaçları (rüzgârda hafif).
  const trees = scatter(track, r, 260, track.wallD + 4, 160, (x, z, nr) => !blocksView(track, nr) && !streetAt(x, z) && (parkAt(x, z) || nr.dist < 16));
  for (const t of trees) {
    t.s = 0.7 + r() * 0.4;
    t.ry = r() * 6.3;
    t.color = new THREE.Color().setHSL(CITY.foliage.h + r() * 0.05, CITY.foliage.s + r() * 0.15, CITY.foliage.l + r() * 0.1).multiplyScalar(1.4);
  }
  const tm = instanced(roundTreeGeo(), trees, toonVC('vc', 'tree'));
  tm.castShadow = true;
  root.add(lowKeep(tm, 0.5));
}
