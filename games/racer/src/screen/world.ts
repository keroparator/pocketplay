// Pistten dünya üretimi: gökyüzü/bulut/dağ, ışık ve gölge, arazi, yol şeritleri, bariyer, köprü,
// su, yol kenarı süsleri, başlangıç kapısı. Görsel parametrelerin hepsi pistin biyomundan
// (`def.env`, env/biome.ts); kalite (quality.ts) ızgara hücresini, gölgeyi, rüzgârı ve süs
// yoğunluğunu belirler. Her kare `update` (rüzgâr/su zamanı, bulut, gölgeyi kameraya taşıma).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { F_BRIDGE, F_GAP, F_RAMP, type TerrainNear, type Track, type ZoneKind } from './track';
import { instanced, merge, tint, type Placement } from './props';
import { clamp, rng } from './util';
import type { Quality } from './quality';
import { clouds, mountains, skyDome } from './env/sky';
import { toon, windUniforms } from './env/toon';
import { waterLevelAt, waterMaterial, waterMesh, waterTime } from './env/water';
import { buildDecor } from './env/decor';

export interface World {
  root: THREE.Group;
  track: Track;
  /** Arazi yüksekliği (önbellekli ızgaradan, kamera için hızlı). */
  groundAt(x: number, z: number): number;
  /** Kanal içindeyse su yüzeyi yüksekliği (sıçrama). */
  waterAt(x: number, z: number): number | null;
  sun: THREE.DirectionalLight;
  /** Her kare: rüzgâr/su zamanı, bulut kayması, gölge kutusunu kameranın baktığı yere taşıma. */
  update(dt: number, cam: THREE.Camera): void;
  /** Kalite değişince (yeniden kurmadan): gölge, rüzgâr, süs yoğunluğu. */
  setQuality(q: Quality): void;
  /** Bu dünya hangi arazi hücresiyle kuruldu (kalite değişince önbellek kararı için). */
  cell: number;
}

/** Gölge kutusunun yarı genişliği (m): grup kamerasının kadrajını kapsar. */
const SHADOW_HALF = 52;

// ------------------------------------------------------------ dokular

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, nearest = false) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  if (nearest) t.magFilter = THREE.NearestFilter;
  t.anisotropy = 4;
  return t;
}

function dirtTex(seed: number) {
  const r = rng(seed);
  return canvasTex(64, 128, (g) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 64, 128);
    for (let i = 0; i < 700; i++) {
      const v = 200 + Math.floor(r() * 55);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(Math.floor(r() * 64), Math.floor(r() * 128), 1 + Math.floor(r() * 3), 1 + Math.floor(r() * 3));
    }
    // Teker izleri.
    g.fillStyle = 'rgba(120,120,120,0.22)';
    for (const x of [17, 22, 41, 46]) g.fillRect(x, 0, 3, 128);
  });
}

function stripeTex(a: string, b: string) {
  return canvasTex(4, 32, (g) => {
    g.fillStyle = a;
    g.fillRect(0, 0, 4, 16);
    g.fillStyle = b;
    g.fillRect(0, 16, 4, 16);
  }, true);
}

function chevronTex(bg: string, fg: string) {
  return canvasTex(128, 128, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = fg;
    for (let k = -1; k < 2; k++) {
      const y = k * 64 + 20;
      g.beginPath();
      g.moveTo(0, y + 44);
      g.lineTo(64, y);
      g.lineTo(128, y + 44);
      g.lineTo(128, y + 68);
      g.lineTo(64, y + 24);
      g.lineTo(0, y + 68);
      g.closePath();
      g.fill();
    }
  });
}

function plankTex() {
  const r = rng(9);
  return canvasTex(64, 64, (g) => {
    for (let i = 0; i < 8; i++) {
      const v = 150 + Math.floor(r() * 40);
      g.fillStyle = `rgb(${v},${Math.floor(v * 0.72)},${Math.floor(v * 0.48)})`;
      g.fillRect(0, i * 8, 64, 8);
      g.fillStyle = 'rgba(40,25,10,0.55)';
      g.fillRect(0, i * 8 + 7, 64, 1);
    }
  });
}

function checkerTex() {
  return canvasTex(64, 16, (g) => {
    for (let x = 0; x < 16; x++)
      for (let y = 0; y < 4; y++) {
        g.fillStyle = (x + y) % 2 ? '#1c1c20' : '#ffffff';
        g.fillRect(x * 4, y * 4, 4, 4);
      }
  }, true);
}

/** Çamur: kahverengi lekeler, kenarlara doğru seyrelir (u yanal, v pist boyunca tekrar). */
function mudTex() {
  const r = rng(41);
  return canvasTex(128, 128, (g) => {
    g.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 260; i++) {
      const x = 6 + r() * 116, y = r() * 128;
      const edge = Math.min(x, 128 - x) / 64;
      if (r() > edge * 1.5) continue;
      const v = 60 + Math.floor(r() * 50);
      g.fillStyle = `rgba(${v + 40},${v + 14},${v - 20},${0.75 + r() * 0.25})`;
      g.beginPath();
      g.ellipse(x, y, 5 + r() * 11, 3 + r() * 7, r() * 3, 0, Math.PI * 2);
      g.fill();
      // Ana gövde v'de dikişsiz olsun: üst/alt kenardan taşanları öbür uca da çiz.
      if (y < 16 || y > 112) {
        g.beginPath();
        g.ellipse(x, y < 16 ? y + 128 : y - 128, 8, 5, 0, 0, Math.PI * 2);
        g.fill();
      }
    }
    // Islak parlaklık.
    g.fillStyle = 'rgba(200,170,130,0.35)';
    for (let i = 0; i < 18; i++) g.fillRect(30 + r() * 68, r() * 128, 2 + r() * 6, 1);
  });
}

/** Buz: açık mavi yarı saydam yüzey, beyaz çizik ve çatlaklar. */
function iceTex() {
  const r = rng(53);
  return canvasTex(128, 128, (g) => {
    g.fillStyle = 'rgba(190,232,250,0.82)';
    g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    for (let i = 0; i < 40; i++) {
      const x = r() * 128, y = r() * 128;
      g.save();
      g.translate(x, y);
      g.rotate(-0.5 + r() * 0.3);
      g.fillRect(0, 0, 10 + r() * 30, 1 + r() * 1.5);
      g.restore();
    }
    g.strokeStyle = 'rgba(120,180,210,0.7)';
    g.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      let x = r() * 128, y = r() * 128;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 4; k++) g.lineTo((x += (r() - 0.5) * 30), (y += (r() - 0.5) * 30));
      g.stroke();
    }
  });
}

/** Kesik orta çizgi (alfa). */
function dashTex() {
  return canvasTex(4, 64, (g) => {
    g.clearRect(0, 0, 4, 64);
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 4, 34);
  }, true);
}

function bannerTex() {
  return canvasTex(512, 96, (g) => {
    g.fillStyle = '#1c1c20';
    g.fillRect(0, 0, 512, 96);
    g.fillStyle = '#ff5a36';
    g.fillRect(0, 0, 512, 10);
    g.fillRect(0, 86, 512, 10);
    g.font = '800 54px Lexend, system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    g.fillText('ROKET RALLİ', 256, 50);
  });
}

// ------------------------------------------------------------ şerit üretici

type YMode = 'road' | 'base';
interface Col {
  d: number;
  dy: number;
  mode: YMode;
}

/**
 * Pist boyunca, verilen kesit sütunlarıyla şerit üretir. Boşluk (gap) örneklerinde kesilir.
 * `filter` örnek bazında şeridin var olup olmadığını söyler.
 */
function ribbon(track: Track, cols: Col[], filter: (i: number) => boolean, vScale = 6, uAcross = true): THREE.BufferGeometry | null {
  const n = track.n;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const nc = cols.length;
  // Kapalı pistte başlangıcı bir boşluk/filtre dışı örnekten seç ki koşular bölünmesin; açık yol baştan sona.
  let start = 0, allOn = false;
  if (track.closed) {
    for (let i = 0; i < n; i++) if (!filter(i)) { start = i; break; }
    allOn = (() => { for (let i = 0; i < n; i++) if (!filter(i)) return false; return true; })();
  }
  let prevBase = -1;
  const total = track.closed ? (allOn ? n + 1 : n) : n - 1;
  for (let k = 0; k <= total; k++) {
    const i = (start + k) % n;
    const on = filter(i) && (allOn || k < n);
    if (!on) {
      prevBase = -1;
      continue;
    }
    const s = i * track.ds;
    const p = track.at(s);
    const vb = pos.length / 3;
    for (let c = 0; c < nc; c++) {
      const col = cols[c];
      const y = (col.mode === 'road' ? p.y : p.base) + p.bank * col.d + col.dy;
      pos.push(p.x - p.tz * col.d, y, p.z + p.tx * col.d);
      const vv = k * track.ds / vScale;
      uv.push(uAcross ? c / (nc - 1) : 0, vv);
    }
    if (prevBase >= 0) {
      for (let c = 0; c < nc - 1; c++) {
        const a = prevBase + c, b = prevBase + c + 1, cc = vb + c, d = vb + c + 1;
        idx.push(a, b, cc, b, d, cc);
      }
    }
    prevBase = vb;
  }
  if (!idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function addMesh(root: THREE.Group, g: THREE.BufferGeometry | null, m: THREE.Material, receive = true) {
  if (!g) return null;
  // Kesit sütunları iki yanda ters sırada olabilir; çift yüzlü çiz.
  m.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = receive;
  root.add(mesh);
  return mesh;
}


// ------------------------------------------------------------ dünya

export function buildWorld(track: Track, q: Quality): World {
  const def = track.def;
  const env = def.env;
  const root = new THREE.Group();
  const b = track.bounds;
  const margin = 240;

  // ---------------------------------------------------- gökyüzü, bulut, uzak dağlar
  root.add(skyDome(env));
  const cloudGroup = clouds(env, b);
  if (cloudGroup) root.add(cloudGroup);
  root.add(mountains(env, b, margin));

  // ---------------------------------------------------- ışık ve gölge
  const hemi = new THREE.HemisphereLight(env.hemiSky, env.hemiGround, env.hemiIntensity);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(env.sun, env.sunIntensity);
  const sunDir = new THREE.Vector3(...env.sunDir).normalize();
  sun.position.copy(sunDir).multiplyScalar(100);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -SHADOW_HALF;
  sc.right = sc.top = SHADOW_HALF;
  sc.near = 1;
  sc.far = 320;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  root.add(sun, sun.target);

  // ---------------------------------------------------- arazi
  const cell = q.terrainCell;
  const x0 = b.minX - margin, z0 = b.minZ - margin;
  const nx = Math.ceil((b.maxX - b.minX + margin * 2) / cell) + 1;
  const nz = Math.ceil((b.maxZ - b.minZ + margin * 2) / cell) + 1;
  const hs = new Float32Array(nx * nz);
  const nears: TerrainNear[] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const near: TerrainNear = { dist: 0, s: 0, baseY: 0 };
      hs[j * nx + i] = track.terrainH(x0 + i * cell, z0 + j * cell, near);
      nears.push(near);
    }
  const groundAt = (x: number, z: number) => {
    const fx = clamp((x - x0) / cell, 0, nx - 1.001), fz = clamp((z - z0) / cell, 0, nz - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz);
    const u = fx - i, v = fz - j;
    const a = hs[j * nx + i], bb = hs[j * nx + i + 1], c = hs[(j + 1) * nx + i], d = hs[(j + 1) * nx + i + 1];
    return (a * (1 - u) + bb * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  };
  {
    const pos = new Float32Array(nx * nz * 3);
    const col = new Float32Array(nx * nz * 3);
    const c = new THREE.Color();
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const k = j * nx + i;
        const x = x0 + i * cell, z = z0 + j * cell, h = hs[k];
        pos[k * 3] = x;
        pos[k * 3 + 1] = h;
        pos[k * 3 + 2] = z;
        const hx = hs[j * nx + Math.min(nx - 1, i + 1)] - hs[j * nx + Math.max(0, i - 1)];
        const hz = hs[Math.min(nz - 1, j + 1) * nx + i] - hs[Math.max(0, j - 1) * nx + i];
        const slope = Math.hypot(hx, hz) / (2 * cell);
        def.terrainColor(x, z, h, slope, nears[k], c);
        col[k * 3] = c.r;
        col[k * 3 + 1] = c.g;
        col[k * 3 + 2] = c.b;
      }
    const idx: number[] = [];
    for (let j = 0; j < nz - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, bb = a + 1, cc = a + nx, d = cc + 1;
        idx.push(a, cc, bb, bb, cc, d);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const terrain = new THREE.Mesh(g, toon({ vertexColors: true, flat: true }));
    terrain.receiveShadow = true;
    root.add(terrain);
  }

  // ---------------------------------------------------- yol, bariyer, zemin bölgeleri (ana pist + kestirmeler)
  // Her şerit malzemesine göre kovaya atılır, sonunda malzeme başına tek geometriye birleşir:
  // kestirme ve zemin bölgeleri çizim sayısını artırmaz (tür başına bir çizim).
  const bucket = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (m: THREE.Material, g: THREE.BufferGeometry | null) => {
    if (!g) return;
    let list = bucket.get(m);
    if (!list) bucket.set(m, (list = []));
    list.push(g);
  };
  const dirt = dirtTex(def.info.id.length * 13);
  const roadMat = toon({ color: env.road, map: dirt });
  // Kestirme yolu ağızda ana yolla üst üste biner: derinlikte öne alınır (titreşmesin).
  const branchRoadMat = toon({ color: env.road, map: dirt });
  branchRoadMat.polygonOffset = true;
  branchRoadMat.polygonOffsetFactor = -1;
  branchRoadMat.polygonOffsetUnits = -4;
  const rampMat = toon({ map: chevronTex('#3a2a1c', '#ffc933') });
  const sideMat = toon({ color: env.roadDark, flat: true });
  const plankMat = toon({ map: plankTex() });
  const shMat = toon({ color: env.shoulder, map: dirt, flat: true });
  const kerbMat = toon({ map: stripeTex('#e8463a', '#f4f4f5') });
  const wallMat = toon({ color: env.wall, flat: true });
  const zoneMats: Record<ZoneKind, THREE.Material> = {
    // Hız şeridi parlak (bloom'da parlar); çamur ve buz zeminin üstünde yarı saydam leke.
    speed: new THREE.MeshBasicMaterial({ map: chevronTex('#0f6e8c', '#7ff3ff'), transparent: true, opacity: 0.95, color: new THREE.Color(1.5, 1.5, 1.5) }),
    mud: toon({ map: mudTex(), transparent: true }),
    ice: toon({ map: iceTex(), transparent: true, emissive: 0x1a3440 }),
  };
  for (const m of Object.values(zoneMats)) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -6;
    m.depthWrite = false;
  }
  const fence = env.barrier === 'fence';
  const posts: Placement[] = [];
  const legs: Placement[] = [];
  const mouths: THREE.BufferGeometry[] = [];
  const cols = (from: number, to: number, mode: YMode, dy: number, steps = 4): Col[] =>
    Array.from({ length: steps + 1 }, (_, k) => ({ d: from + ((to - from) * k) / steps, dy, mode }));

  for (const path of [track, ...track.branches.map((b) => b.path)]) {
    const F = path.flags, open = path.openSide;
    const hw = path.hw, wd = path.wallD;
    const notGap = (i: number) => !(F[i] & F_GAP);
    const plain = (i: number) => !(F[i] & (F_GAP | F_RAMP | F_BRIDGE));
    put(path === track ? roadMat : branchRoadMat, ribbon(path, cols(-hw, hw, 'road', 0.03, path === track ? 4 : 2), plain, 7));
    // Rampalar: sarı-koyu ok deseni, yan yüzler.
    put(rampMat, ribbon(path, cols(-hw, hw, 'road', 0.03, 2), (i) => !!(F[i] & F_RAMP) && notGap(i), 5));
    for (const sg of [-1, 1]) {
      put(sideMat, ribbon(path, [{ d: sg * hw, dy: 0.03, mode: 'road' }, { d: sg * hw, dy: -0.3, mode: 'base' }], (i) => !!(F[i] & F_RAMP) && notGap(i)));
    }
    // Köprü: tahta kalaslar.
    put(plankMat, ribbon(path, cols(-wd, wd, 'base', 0.03, 2), (i) => !!(F[i] & F_BRIDGE), 3));
    // Kenar şeridi (shoulder) + dış etek: arazi uyumsuzluğunu gizler.
    for (const sg of [-1, 1]) {
      put(
        shMat,
        ribbon(
          path,
          [
            { d: sg * hw, dy: 0.0, mode: 'base' },
            { d: sg * wd, dy: 0.0, mode: 'base' },
            { d: sg * (wd + 0.6), dy: -0.4, mode: 'base' },
            { d: sg * (wd + 2.6), dy: -1.6, mode: 'base' },
          ],
          (i) => notGap(i) && !(F[i] & F_BRIDGE),
          5,
        ),
      );
      // Köprü ve yüksek yerlerde yan yüz (döşeme kalınlığı).
      put(sideMat, ribbon(path, [{ d: sg * wd, dy: 0.03, mode: 'base' }, { d: sg * wd, dy: -1.3, mode: 'base' }], (i) => !!(F[i] & F_BRIDGE)));
    }
    // Viraj bordürleri (kırmızı-beyaz): yoldan hafif yükseltilmiş, yuvarlak profilli şerit. Kestirmede ve ağzında yok.
    const curvy = (i: number) => {
      if (path !== track || !plain(i)) return false;
      for (let o = -6; o <= 6; o += 3) if (Math.abs(path.k[path.ix(i + o)]) > 0.02) return true;
      return false;
    };
    for (const sg of [-1, 1]) {
      put(
        kerbMat,
        ribbon(
          path,
          [
            { d: sg * (hw - 0.75), dy: 0.04, mode: 'road' },
            { d: sg * (hw - 0.35), dy: 0.13, mode: 'road' },
            { d: sg * (hw + 0.1), dy: 0.15, mode: 'road' },
            { d: sg * (hw + 0.5), dy: 0.05, mode: 'base' },
          ],
          (i) => curvy(i) && open[i] !== sg,
          4,
          false,
        ),
      );
    }
    // Boşluk ağızları: dik toprak yüzü.
    for (const gp of path.gaps) {
      for (const [s, dir] of [[gp.s0 - path.ds, 1], [gp.s1 + path.ds, -1]] as const) {
        const p = path.at(s);
        const top = p.y, bot = p.base - 14;
        const g = new THREE.PlaneGeometry(wd * 2 + 1, top - bot);
        g.rotateY(-Math.atan2(p.tz, p.tx) + (dir > 0 ? -Math.PI / 2 : Math.PI / 2));
        g.translate(p.x, (top + bot) / 2 + 0.02, p.z);
        mouths.push(tint(g, env.roadDark));
      }
    }
    // Bariyer: kestirme ağzında aradaki taraf açık.
    for (const sg of [-1, 1]) {
      const d0 = sg * (wd + 0.05), d1 = sg * (wd + (fence ? 0.25 : 0.7));
      const lo = fence ? 0.45 : 0.0, hi = fence ? 0.95 : 0.75;
      put(
        wallMat,
        ribbon(
          path,
          [
            { d: d0, dy: lo, mode: 'base' },
            { d: d0, dy: hi, mode: 'base' },
            { d: d1, dy: hi, mode: 'base' },
            { d: d1, dy: lo - (fence ? 0 : 0.4), mode: 'base' },
          ],
          (i) => notGap(i) && open[i] !== sg,
          3,
          false,
        ),
      );
    }
    const step = fence ? 4 : 7;
    for (let s = 0; s < path.L; s += step) {
      if (path.isGap(s)) continue;
      const p = path.at(s);
      const i = path.idx(s);
      for (const sg of [-1, 1]) {
        if (open[i] === sg) continue;
        const d = sg * (wd + 0.15);
        posts.push({ x: p.x - p.tz * d, y: p.base + p.bank * d - 0.2, z: p.z + p.tx * d, s: 1, ry: -Math.atan2(p.tz, p.tx) });
      }
    }
    for (const br of path.bridges) {
      for (let s = br.s0 + 4; s < br.s1 - 2; s += 7) {
        const p = path.at(s);
        for (const sg of [-1, 1]) {
          const d = sg * (wd - 0.8);
          legs.push({ x: p.x - p.tz * d, y: p.base - 12, z: p.z + p.tx * d, s: 1 });
        }
      }
    }
    // Zemin bölgeleri: hız şeridi, çamur, buz (rampayı izler).
    for (const z of path.zones) {
      const inZone = (i: number) => {
        const u = path.closed ? path.wrap(i * path.ds - z.s0) : i * path.ds - z.s0;
        return u >= 0 && u <= z.len && notGap(i);
      };
      const w = z.d1 - z.d0;
      put(zoneMats[z.kind], ribbon(path, cols(z.d0, z.d1, 'road', 0.07, Math.max(1, Math.round(w / 3))), inZone, z.kind === 'speed' ? 2.5 : w));
    }
  }
  // Orta şerit çizgisi (şehir): kesik beyaz, ana pistte.
  if (env.laneLine) {
    const lm = toon({ map: dashTex(), transparent: true, color: env.laneLine });
    lm.alphaTest = 0.5;
    put(lm, ribbon(track, cols(-0.14, 0.14, 'road', 0.05, 1), (i) => !(track.flags[i] & (F_GAP | F_RAMP | F_BRIDGE)), 6));
  }
  for (const [m, list] of bucket) {
    const g = mergeGeometries(list, false);
    if (g) addMesh(root, g, m, !(m instanceof THREE.MeshBasicMaterial) && !m.transparent);
  }
  if (mouths.length) root.add(new THREE.Mesh(merge(mouths), toon({ vertexColors: true, side: THREE.DoubleSide })));
  {
    const geo = fence
      ? tint(new THREE.BoxGeometry(0.28, 1.4, 0.28).translate(0, 0.6, 0), env.wallPost)
      : tint(new THREE.CylinderGeometry(0.5, 0.6, 1.1, 6).translate(0, 0.5, 0), env.wallPost);
    root.add(instanced(geo, posts));
  }
  if (legs.length) root.add(instanced(tint(new THREE.CylinderGeometry(0.4, 0.5, 12, 6).translate(0, 6, 0), '#5a3c22'), legs));
  // Kestirme ağzındaki ada ucu: sarı-siyah dikmeler (yolların ayrıldığı yeri okutur).
  {
    const tips: Placement[] = [];
    for (const br of track.branches) {
      const p = br.path, o = p.openSide;
      for (let i = 1; i < p.n; i++) {
        if (!o[i - 1] === !o[i]) continue;
        const inner = o[i - 1] || o[i];
        const s = i * p.ds;
        for (const k of [0, 1.6, 3.2]) {
          const q = p.at(s + (o[i] ? -k : k));
          const d = inner * (p.wallD + 0.6);
          tips.push({ x: q.x - q.tz * d, y: q.base + q.bank * d - 0.1, z: q.z + q.tx * d, s: 1 });
        }
      }
    }
    if (tips.length) {
      const g = merge([
        tint(new THREE.CylinderGeometry(0.32, 0.36, 0.45, 8).translate(0, 0.22, 0), '#1c1c20'),
        tint(new THREE.CylinderGeometry(0.32, 0.32, 0.4, 8).translate(0, 0.65, 0), '#ffc933'),
        tint(new THREE.CylinderGeometry(0.32, 0.32, 0.35, 8).translate(0, 1.02, 0), '#1c1c20'),
        tint(new THREE.CylinderGeometry(0.32, 0.25, 0.3, 8).translate(0, 1.35, 0), '#ffc933'),
      ]);
      const m = instanced(g, tips);
      m.castShadow = true;
      root.add(m);
    }
  }

  // ---------------------------------------------------- su
  const waters: { c: (typeof track.channels)[number]; y: number }[] = [];
  {
    const wm = waterMaterial(env);
    for (const c of track.channels) {
      if (!c.water) continue;
      const { mesh, y } = waterMesh(c, wm, groundAt);
      root.add(mesh);
      waters.push({ c, y });
    }
  }

  // ---------------------------------------------------- başlangıç çizgisi ve kapı
  {
    const hw = track.hw, wd = track.wallD;
    const p = track.at(0);
    const yaw = -Math.atan2(p.tz, p.tx);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(2.4, hw * 2), toon({ map: checkerTex() }));
    line.rotation.set(-Math.PI / 2, 0, 0);
    line.receiveShadow = true;
    const holder = new THREE.Group();
    holder.position.set(p.x, p.y + 0.06, p.z);
    holder.rotation.y = yaw;
    holder.add(line);
    root.add(holder);
    const gate = new THREE.Group();
    gate.position.set(p.x, p.base, p.z);
    gate.rotation.y = yaw;
    const postGeo = new THREE.BoxGeometry(0.7, 7.5, 0.7).translate(0, 3.75, 0);
    const postMat = toon({ color: 0x26262c });
    for (const sg of [-1, 1]) {
      const m = new THREE.Mesh(postGeo, postMat);
      m.position.set(0, 0, sg * (wd + 0.8));
      m.castShadow = true;
      gate.add(m);
    }
    const bt = bannerTex();
    // ±x yüzleri pist boyunca bakar; yazı oralarda.
    const bm = new THREE.MeshBasicMaterial({ map: bt });
    const ban = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.9, wd * 2 + 2.3), [bm, bm, postMat, postMat, postMat, postMat]);
    ban.position.set(0, 6.8, 0);
    ban.castShadow = true;
    gate.add(ban);
    root.add(gate);
  }

  // ---------------------------------------------------- süsler: biyom ortak + piste özgü
  root.add(buildDecor(track, env, groundAt));
  def.decorate(track, root, { groundAt });

  // ---------------------------------------------------- kare güncellemesi ve kalite
  const fwd = new THREE.Vector3(), ctr = new THREE.Vector3();
  const lr = new THREE.Vector3(), lu = new THREE.Vector3();
  lr.crossVectors(new THREE.Vector3(0, 1, 0), sunDir).normalize();
  lu.crossVectors(sunDir, lr).normalize();
  let shadowSize = q.shadowSize;

  const world: World = {
    root,
    track,
    groundAt,
    sun,
    cell,
    waterAt: (x, z) => waterLevelAt(waters, x, z),
    update(dt, cam) {
      windUniforms.uWindT.value += dt;
      waterTime.value += dt;
      if (cloudGroup) cloudGroup.rotation.y += dt * 0.004;
      if (!sun.castShadow) return;
      // Gölge kutusu kameranın baktığı yere; ışık uzayında texel'e yuvarlanır (kayarken titremesin).
      cam.getWorldDirection(fwd);
      const cp = cam.position;
      const hgt = Math.max(1, cp.y - groundAt(cp.x, cp.z));
      const t = clamp(hgt / Math.max(0.2, -fwd.y), 10, 70) * 0.85;
      ctr.copy(cp).addScaledVector(fwd, t);
      ctr.y = groundAt(ctr.x, ctr.z);
      const texel = (SHADOW_HALF * 2) / shadowSize;
      const a = Math.round(ctr.dot(lr) / texel) * texel;
      const bb = Math.round(ctr.dot(lu) / texel) * texel;
      const c = ctr.dot(sunDir);
      ctr.copy(lr).multiplyScalar(a).addScaledVector(lu, bb).addScaledVector(sunDir, c);
      sun.target.position.copy(ctr);
      sun.position.copy(ctr).addScaledVector(sunDir, 150);
    },
    setQuality(nq) {
      sun.castShadow = nq.shadows;
      if (shadowSize !== nq.shadowSize) {
        shadowSize = nq.shadowSize;
        sun.shadow.mapSize.set(shadowSize, shadowSize);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      windUniforms.uWind.value = nq.wind ? env.wind : 0;
      root.traverse((o) => {
        const m = o as THREE.InstancedMesh;
        if (!m.isInstancedMesh || m.userData.lowKeep == null) return;
        const full = m.userData.full as number;
        m.count = nq.low ? Math.round(full * m.userData.lowKeep) : full;
        m.visible = m.count > 0;
      });
    },
  };
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  world.setQuality(q);
  return world;
}
