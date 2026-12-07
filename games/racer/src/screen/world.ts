// Pistten dünya üretimi: gökyüzü, ışık, arazi, yol şeritleri, bariyer, köprü, su, başlangıç kapısı.
import * as THREE from 'three';
import { F_BRIDGE, F_GAP, F_RAMP, SHOULDER, type TerrainNear, type Track } from './track';
import { instanced, merge, tint, type Placement } from './props';
import { clamp, rng } from './util';

export interface World {
  root: THREE.Group;
  track: Track;
  /** Arazi yüksekliği (önbellekli ızgaradan, kamera için hızlı). */
  groundAt(x: number, z: number): number;
}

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
  // Başlangıcı bir boşluk/filtre dışı örnekten seç ki koşular bölünmesin.
  let start = 0;
  for (let i = 0; i < n; i++) if (!filter(i)) { start = i; break; }
  const allOn = (() => { for (let i = 0; i < n; i++) if (!filter(i)) return false; return true; })();
  let prevBase = -1;
  const total = allOn ? n + 1 : n;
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
      const vv = (allOn ? k : k) * track.ds / vScale;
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

function addMesh(root: THREE.Group, g: THREE.BufferGeometry | null, m: THREE.Material) {
  if (!g) return null;
  // Kesit sütunları iki yanda ters sırada olabilir; çift yüzlü çiz.
  m.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(g, m);
  root.add(mesh);
  return mesh;
}

// ------------------------------------------------------------ dünya

export function buildWorld(track: Track, low: boolean): World {
  const def = track.def;
  const env = def.env;
  const root = new THREE.Group();
  const F = track.flags;

  // Gökyüzü kubbesi (dikey renk geçişi).
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1800, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new THREE.Color(env.skyTop) }, hor: { value: new THREE.Color(env.skyHorizon) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 top; uniform vec3 hor; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y * 2.2, 0.0, 1.0); gl_FragColor = vec4(mix(hor, top, pow(h, 0.7)), 1.0); }',
    }),
  );
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  root.add(sky);

  const hemi = new THREE.HemisphereLight(env.hemiSky, env.hemiGround, env.hemiIntensity);
  root.add(hemi);
  const sun = new THREE.DirectionalLight(env.sun, env.sunIntensity);
  sun.position.set(...env.sunDir).multiplyScalar(100);
  root.add(sun);

  // ---------------------------------------------------- arazi
  const b = track.bounds;
  const margin = 240;
  const cell = low ? 7 : 4.5;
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
    root.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  }

  // Uzak dağ halkası (ufuk).
  {
    const r = rng(77);
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const R = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + margin + 60;
    const items: Placement[] = [];
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + r() * 0.1;
      const rr = R + r() * 120;
      items.push({ x: cx + Math.cos(a) * rr, z: cz + Math.sin(a) * rr, y: b.minY - 10, s: 60 + r() * 70, sy: 0.5 + r() * 0.6, ry: r() * 6 });
    }
    const geo = tint(new THREE.ConeGeometry(1, 1.3, 6).translate(0, 0.65, 0), env.far);
    root.add(instanced(geo, items));
  }

  // ---------------------------------------------------- yol
  const hw = track.hw, wd = track.wallD;
  const notGap = (i: number) => !(F[i] & F_GAP);
  const plain = (i: number) => !(F[i] & (F_GAP | F_RAMP | F_BRIDGE));
  const dirt = dirtTex(def.info.id.length * 13);
  const roadMat = new THREE.MeshLambertMaterial({ color: env.road, map: dirt });
  const cols = (from: number, to: number, mode: YMode, dy: number, steps = 4): Col[] =>
    Array.from({ length: steps + 1 }, (_, k) => ({ d: from + ((to - from) * k) / steps, dy, mode }));

  addMesh(root, ribbon(track, cols(-hw, hw, 'road', 0.03), plain, 7), roadMat);
  // Rampalar: sarı-koyu ok deseni.
  const rampMat = new THREE.MeshLambertMaterial({ map: chevronTex('#3a2a1c', '#ffc933') });
  addMesh(root, ribbon(track, cols(-hw, hw, 'road', 0.03, 2), (i) => !!(F[i] & F_RAMP) && notGap(i), 5), rampMat);
  // Rampa yan yüzleri.
  const sideMat = new THREE.MeshLambertMaterial({ color: env.roadDark, flatShading: true });
  for (const sg of [-1, 1]) {
    addMesh(
      root,
      ribbon(track, [{ d: sg * hw, dy: 0.03, mode: 'road' }, { d: sg * hw, dy: -0.3, mode: 'base' }], (i) => !!(F[i] & F_RAMP) && notGap(i)),
      sideMat,
    );
  }
  // Köprü: tahta kalaslar.
  const plank = plankTex();
  addMesh(root, ribbon(track, cols(-wd, wd, 'base', 0.03, 2), (i) => !!(F[i] & F_BRIDGE), 3), new THREE.MeshLambertMaterial({ map: plank }));
  // Kenar şeridi (shoulder) + dış etek: arazi uyumsuzluğunu gizler.
  const shMat = new THREE.MeshLambertMaterial({ color: env.shoulder, map: dirt, flatShading: true });
  for (const sg of [-1, 1]) {
    addMesh(
      root,
      ribbon(
        track,
        [
          { d: sg * hw, dy: 0.0, mode: 'base' },
          { d: sg * wd, dy: 0.0, mode: 'base' },
          { d: sg * (wd + 0.6), dy: -0.4, mode: 'base' },
          { d: sg * (wd + 2.6), dy: -1.6, mode: 'base' },
        ],
        (i) => notGap(i) && !(F[i] & F_BRIDGE),
        5,
      ),
      shMat,
    );
    // Köprü ve yüksek yerlerde yan yüz (döşeme kalınlığı).
    addMesh(
      root,
      ribbon(track, [{ d: sg * wd, dy: 0.03, mode: 'base' }, { d: sg * wd, dy: -1.3, mode: 'base' }], (i) => !!(F[i] & F_BRIDGE)),
      sideMat,
    );
  }
  // Viraj bordürleri (kırmızı-beyaz).
  const kerbMat = new THREE.MeshLambertMaterial({ map: stripeTex('#e8463a', '#f4f4f5') });
  const curvy = (i: number) => {
    if (!plain(i)) return false;
    for (let o = -6; o <= 6; o += 3) if (Math.abs(track.k[(i + o + track.n) % track.n]) > 0.02) return true;
    return false;
  };
  for (const sg of [-1, 1]) {
    addMesh(root, ribbon(track, [{ d: sg * (hw - 0.7), dy: 0.06, mode: 'road' }, { d: sg * (hw + 0.5), dy: 0.06, mode: 'base' }], curvy, 4), kerbMat);
  }
  // Boşluk ağızları: dik toprak yüzü.
  {
    const parts: THREE.BufferGeometry[] = [];
    for (const gp of track.gaps) {
      for (const [s, dir] of [[gp.s0 - track.ds, 1], [gp.s1 + track.ds, -1]] as const) {
        const p = track.at(s);
        const top = p.y, bot = p.base - 14;
        const g = new THREE.PlaneGeometry(wd * 2 + 1, top - bot);
        g.rotateY(-Math.atan2(p.tz, p.tx) + (dir > 0 ? -Math.PI / 2 : Math.PI / 2));
        g.translate(p.x, (top + bot) / 2 + 0.02, p.z);
        parts.push(tint(g, env.roadDark));
      }
    }
    if (parts.length) root.add(new THREE.Mesh(merge(parts), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
  }

  // ---------------------------------------------------- bariyer
  const wallMat = new THREE.MeshLambertMaterial({ color: env.wall, flatShading: true });
  const fence = def.info.id === 'forest';
  for (const sg of [-1, 1]) {
    const d0 = sg * (wd + 0.05), d1 = sg * (wd + (fence ? 0.25 : 0.7));
    const lo = fence ? 0.45 : 0.0, hi = fence ? 0.95 : 0.75;
    addMesh(
      root,
      ribbon(
        track,
        [
          { d: d0, dy: lo, mode: 'base' },
          { d: d0, dy: hi, mode: 'base' },
          { d: d1, dy: hi, mode: 'base' },
          { d: d1, dy: lo - (fence ? 0 : 0.4), mode: 'base' },
        ],
        notGap,
        3,
        false,
      ),
      wallMat,
    );
  }
  {
    const posts: Placement[] = [];
    const step = fence ? 4 : 7;
    for (let s = 0; s < track.L; s += step) {
      if (track.isGap(s)) continue;
      const p = track.at(s);
      for (const sg of [-1, 1]) {
        const d = sg * (wd + 0.15);
        posts.push({ x: p.x - p.tz * d, y: p.base + p.bank * d - 0.2, z: p.z + p.tx * d, s: 1, ry: -Math.atan2(p.tz, p.tx) });
      }
    }
    const geo = fence
      ? tint(new THREE.BoxGeometry(0.28, 1.4, 0.28).translate(0, 0.6, 0), env.wallPost)
      : tint(new THREE.CylinderGeometry(0.5, 0.6, 1.1, 6).translate(0, 0.5, 0), env.wallPost);
    root.add(instanced(geo, posts));
  }

  // ---------------------------------------------------- su ve köprü ayakları
  for (const c of track.channels) {
    if (!c.water) continue;
    const g = new THREE.PlaneGeometry(c.halfW * 2 + 10, c.ext * 1.5);
    g.rotateX(-Math.PI / 2);
    const w = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: env.water ?? 0x3d8fb0, emissive: 0x0b2a3a }));
    w.position.set(c.x, c.bottom + 2.2, c.z);
    w.rotation.y = -Math.atan2(c.tz, c.tx);
    root.add(w);
  }
  {
    const legs: Placement[] = [];
    for (const br of track.bridges) {
      for (let s = br.s0 + 4; s < br.s1 - 2; s += 7) {
        const p = track.at(s);
        for (const sg of [-1, 1]) {
          const d = sg * (wd - 0.8);
          legs.push({ x: p.x - p.tz * d, y: p.base - 12, z: p.z + p.tx * d, s: 1 });
        }
      }
    }
    if (legs.length) root.add(instanced(tint(new THREE.CylinderGeometry(0.4, 0.5, 12, 6).translate(0, 6, 0), '#5a3c22'), legs));
  }

  // ---------------------------------------------------- hız şeritleri
  {
    const mat = new THREE.MeshBasicMaterial({ map: chevronTex('#0f6e8c', '#7ff3ff'), transparent: true, opacity: 0.95 });
    for (const bo of track.boosts) {
      const i0 = track.idx(bo.s0), i1 = track.idx(bo.s1);
      const g = ribbon(track, [{ d: bo.d - 2, dy: 0.08, mode: 'road' }, { d: bo.d + 2, dy: 0.08, mode: 'road' }], (i) => (i0 <= i1 ? i >= i0 && i <= i1 : i >= i0 || i <= i1), 2.5);
      addMesh(root, g, mat);
    }
  }

  // ---------------------------------------------------- başlangıç çizgisi ve kapı
  {
    const p = track.at(0);
    const yaw = -Math.atan2(p.tz, p.tx);
    const line = new THREE.Mesh(new THREE.PlaneGeometry(2.4, hw * 2), new THREE.MeshLambertMaterial({ map: checkerTex() }));
    line.rotation.set(-Math.PI / 2, 0, 0);
    const holder = new THREE.Group();
    holder.position.set(p.x, p.y + 0.06, p.z);
    holder.rotation.y = yaw;
    holder.add(line);
    root.add(holder);
    const gate = new THREE.Group();
    gate.position.set(p.x, p.base, p.z);
    gate.rotation.y = yaw;
    const postGeo = new THREE.BoxGeometry(0.7, 7.5, 0.7).translate(0, 3.75, 0);
    const postMat = new THREE.MeshLambertMaterial({ color: 0x26262c });
    for (const sg of [-1, 1]) {
      const m = new THREE.Mesh(postGeo, postMat);
      m.position.set(0, 0, sg * (wd + 0.8));
      gate.add(m);
    }
    const bt = bannerTex();
    // ±x yüzleri pist boyunca bakar; yazı oralarda.
    const bm = new THREE.MeshBasicMaterial({ map: bt });
    const ban = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.9, wd * 2 + 2.3), [bm, bm, postMat, postMat, postMat, postMat]);
    ban.position.set(0, 6.8, 0);
    gate.add(ban);
    root.add(gate);
  }

  def.decorate(track, root, low);

  return { root, track, groundAt };
}
