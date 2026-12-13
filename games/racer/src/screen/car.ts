// Araç (plan #13): "oyuncak buggy". Oranlar 3–4 m'den okunmak için abartılı: büyük arka tekerlek,
// tekerlek kemerleri, kalın koyu kafes, kafesin içinde büyük kask. Oyuncu rengi üstten en çok görünen
// yüzeylerde: kask, kaput, yan gövde, çamurluklar, kanat. Kafes/şasi/motor koyu (renk kontrastı),
// kaskta beyaz şerit ve koyu vizör (yön okunur), iki krom egzoz (boost alevi oradan çıkar).
//
// Çizim (performans): bütün araçlar için gövde tek InstancedMesh (oyuncu rengi `paint` maskeli
// örnek rengi), dış çizgi tek, tekerlekler tek, blob gölgeler tek çizim; lastik izi de tek çizim.
// 8 araç ≈ 5 çizim (önceden ~48). CarView eski arayüzünü korur (root/shadow/update/bump); örnek
// yuvaları her karede doldurulur, sahne çizilmeden hemen önce (scene.onBeforeRender) sayılar kesinleşir.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Car } from './physics';
import type { Track } from './track';
import { toon } from './env/toon';
import type { Quality } from './quality';
import { clamp } from './util';

// ------------------------------------------------------------------ geometri

/** Parça: düz renk + boya maskesi (1 = oyuncu rengiyle çarpılır; renk o zaman ton çarpanıdır). */
function part(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, paint = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  const c = new THREE.Color(color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(n).fill(paint), 1));
  return g;
}

function mergeParts(parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts, false)!;
  g.computeVertexNormals();
  return g;
}

/** Üst kenarları içe pahlanmış kutu (yuvarlatılmış gövde hissi). */
function chamferBox(w: number, h: number, d: number, inset: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) > 0) p.setXYZ(i, p.getX(i) - Math.sign(p.getX(i)) * inset, p.getY(i), p.getZ(i) - Math.sign(p.getZ(i)) * inset);
  }
  return g;
}

/** a'dan b'ye silindir çubuk (kafes, egzoz, yay). */
function bar(a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, r: number, seg = 6) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r, r, va.distanceTo(vb), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()));
  const m = va.add(vb).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}

const DARK = '#2a2a31';
const CAGE = '#33333b';
const CHROME = '#80868f';
const WHITE = '#f6f6f7';

/**
 * Kask: büyük küre (enlem-boylam ızgarası, yüzler satır/sütun merkezine göre boyanır: vizör düz bir
 * bant olur); oyuncu renginde, önde koyu vizör ve üstünde parlak yansıma şeridi, tepeden önden
 * arkaya beyaz şerit.
 */
function helmetGeo(r: number) {
  const g = new THREE.SphereGeometry(r, 16, 12).toNonIndexed();
  g.deleteAttribute('uv');
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = p.count;
  const col = new Float32Array(n * 3);
  const paint = new Float32Array(n);
  const V = new THREE.Color('#141419'), H = new THREE.Color('#9fe9ff'), W = new THREE.Color(WHITE), P = new THREE.Color(1, 1, 1);
  const deg = Math.PI / 180;
  for (let i = 0; i < n; i += 3) {
    // Satır (enlem, kutuptan açı) ve sütun (önden boylam) aralığının ortası: dörtgenin iki üçgeni aynı.
    let t0 = 9, t1 = -9, a0 = 9, a1 = -9;
    for (let k = 0; k < 3; k++) {
      const x = p.getX(i + k), y = p.getY(i + k), z = p.getZ(i + k);
      const t = Math.acos(THREE.MathUtils.clamp(y / r, -1, 1));
      t0 = Math.min(t0, t);
      t1 = Math.max(t1, t);
      if (Math.hypot(x, z) > 1e-4) {
        const a = Math.atan2(z, x);
        a0 = Math.min(a0, a);
        a1 = Math.max(a1, a);
      }
    }
    const th = (t0 + t1) / 2;
    const az = a1 - a0 > Math.PI ? Math.PI : (a0 + a1) / 2; // arka dikiş
    let c = P, pt = 1;
    const front = Math.abs(az) < 58 * deg;
    if (front && th > 75 * deg && th < 105 * deg) c = V, pt = 0;
    else if (front && th > 60 * deg && th < 75 * deg) c = H, pt = 0;
    else if (th < 75 * deg && (Math.abs(az) < 12 * deg || Math.abs(az) > 168 * deg)) c = W, pt = 0;
    for (let k = 0; k < 3; k++) {
      col.set([c.r, c.g, c.b], (i + k) * 3);
      paint[i + k] = pt;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('paint', new THREE.BufferAttribute(paint, 1));
  return g;
}

/** Tekerlek kemeri: tekerleğin üstünü saran yarım halka bant (torus yayı), tekerlek merkezinde. */
function arch(x: number, y: number, z: number, r: number, width: number, arc: number, start: number) {
  return new THREE.TorusGeometry(r, 0.09, 4, 9, arc).rotateZ(start).scale(1, 1, width / 0.18).translate(x, y, z);
}

export const FRONT_R = 0.6;
export const REAR_R = 0.7;
/** [x, z, yarıçap, genişlik] — ön ve arka (arka büyük: buggy karakteri). */
const WHEELS: [number, number, number, number][] = [
  [1.1, 0.98, FRONT_R, 0.44],
  [1.1, -0.98, FRONT_R, 0.44],
  [-1.02, 1.04, REAR_R, 0.58],
  [-1.02, -1.04, REAR_R, 0.58],
];
/** Arka tekerlek temas noktaları (drift kıvılcımı, lastik izi). */
export const REAR_CONTACTS: THREE.Vector3Tuple[] = [
  [-1.02, 0.05, 1.04],
  [-1.02, 0.05, -1.04],
];
/** Egzoz uçları (alev ve boost parçacığı buradan). */
export const EXHAUSTS: THREE.Vector3Tuple[] = [
  [-1.86, 1.52, 0.3],
  [-1.86, 1.52, -0.3],
];

function bodyGeo() {
  const P: THREE.BufferGeometry[] = [];
  // Şasi tabanı ve ön tampon/kızak (koyu).
  P.push(part(new THREE.BoxGeometry(2.6, 0.22, 1.2).translate(0, 0.52, 0), DARK));
  P.push(part(new THREE.BoxGeometry(0.2, 0.24, 1.55).translate(1.78, 0.6, 0), DARK));
  P.push(part(new THREE.BoxGeometry(0.5, 0.08, 1.1).rotateZ(0.5).translate(1.62, 0.42, 0), DARK));
  // Gövde küveti (boya) + koyu boyalı etek.
  P.push(part(chamferBox(2.05, 0.46, 1.5, 0.13).translate(-0.08, 0.86, 0), '#ffffff', 1));
  P.push(part(new THREE.BoxGeometry(2.15, 0.16, 1.58).translate(-0.08, 0.6, 0), new THREE.Color(0.58, 0.58, 0.58), 1));
  // Kaput: önü alçalan kama (boya) + beyaz yarış şeridi.
  const nose = new THREE.BoxGeometry(0.9, 0.4, 1.32);
  const np = nose.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < np.count; i++) if (np.getX(i) > 0 && np.getY(i) > 0) np.setY(i, np.getY(i) - 0.2);
  P.push(part(nose.translate(1.3, 0.85, 0), '#ffffff', 1));
  const stripe = new THREE.BoxGeometry(1.0, 0.04, 0.3);
  const sp = stripe.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < sp.count; i++) sp.setY(i, sp.getY(i) - Math.max(0, sp.getX(i) + 0.05) * 0.24);
  P.push(part(stripe.translate(1.25, 1.06, 0), WHITE));
  // Farlar.
  for (const z of [-0.42, 0.42]) P.push(part(new THREE.CylinderGeometry(0.13, 0.13, 0.06, 8).rotateZ(Math.PI / 2).translate(1.76, 0.86, z), '#fff4c8'));
  // Tekerlek kemerleri (boya): önde tam yay, arkada üst-arka yay.
  for (const [x, z, r, w] of WHEELS) {
    const front = x > 0;
    P.push(part(arch(x, r, z, r + 0.1, w + 0.08, front ? Math.PI : Math.PI * 0.72, front ? 0 : Math.PI * 0.2), '#ffffff', 1));
  }
  // Süspansiyon yayları (sarı, görünür).
  for (const [x, z, r] of WHEELS) {
    const sz = Math.sign(z);
    P.push(part(bar([x, r * 0.95, sz * 0.62], [x - Math.sign(x) * 0.12, 1.05, sz * 0.5], 0.07, 5), '#ffc933'));
  }
  // Koltuk, sürücü gövdesi ve kolları, kask.
  P.push(part(new THREE.BoxGeometry(0.5, 0.62, 0.74).translate(-0.42, 1.28, 0), DARK));
  P.push(part(chamferBox(0.44, 0.5, 0.62, 0.08).translate(-0.18, 1.36, 0), '#3a3a44'));
  for (const z of [-0.22, 0.22]) P.push(part(bar([-0.05, 1.5, z * 1.4], [0.42, 1.16, z * 1.7], 0.07, 5), '#3a3a44'));
  P.push(helmetGeo(0.44).translate(-0.12, 1.98, 0));
  // Kafes (koyu, kalın): arka ana çember, ön direkler, üst yan çubuklar, çapraz.
  const cr = 0.07;
  const top = 2.52, bx = -0.62, fx = 0.3;
  for (const z of [-0.66, 0.66]) {
    P.push(part(bar([bx, 1.02, z], [bx, top, z * 0.92], cr), CAGE));
    P.push(part(bar([0.95, 1.06, z], [fx, top, z * 0.92], cr), CAGE));
    P.push(part(bar([fx, top, z * 0.92], [bx, top, z * 0.92], cr), CAGE));
  }
  P.push(part(bar([bx, top, -0.62], [bx, top, 0.62], cr), CAGE));
  P.push(part(bar([fx, top, -0.62], [fx, top, 0.62], cr), CAGE));
  // Motor bloğu, hava filtresi, iki yukarı kıvrık krom egzoz.
  P.push(part(chamferBox(0.72, 0.5, 0.92, 0.06).translate(-1.18, 1.12, 0), '#3b3b44'));
  P.push(part(new THREE.CylinderGeometry(0.17, 0.17, 0.14, 8).translate(-1.1, 1.44, 0), CHROME));
  for (const [ex, ey, ez] of EXHAUSTS) P.push(part(bar([-1.45, 1.18, ez], [ex + 0.04, ey, ez], 0.075, 6), CHROME));
  // Kanat (boya) iki dikmeyle, koyu uç plakaları.
  P.push(part(new THREE.BoxGeometry(0.58, 0.09, 1.86).translate(-1.6, 2.0, 0), '#ffffff', 1));
  for (const z of [-0.95, 0.95]) P.push(part(new THREE.BoxGeometry(0.66, 0.36, 0.06).translate(-1.6, 1.96, z), DARK));
  for (const z of [-0.4, 0.4]) P.push(part(new THREE.BoxGeometry(0.1, 0.62, 0.08).translate(-1.45, 1.66, z), DARK));
  return mergeParts(P);
}

/** Tekerlek (ön ölçüde; arka örnek ölçekle büyür): tırnaklı lastik, açık jant, koyu göbek. */
function wheelGeo() {
  const r = FRONT_R, w = 0.44, seg = 14;
  const tire = new THREE.CylinderGeometry(r, r, w, seg, 1).rotateX(Math.PI / 2);
  // Tırnak: her ikinci kenar dilimi dışarı (çark silüeti, uzaktan arazi lastiği okunur).
  const p = tire.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    if (Math.hypot(x, y) > r * 0.99) {
      const k = Math.round((Math.atan2(y, x) / (Math.PI * 2)) * seg);
      const f = ((k % 2) + 2) % 2 ? 1.07 : 1;
      p.setXY(i, x * f, y * f);
    }
  }
  return mergeParts([
    part(tire, '#25252b'),
    part(new THREE.CylinderGeometry(0.34, 0.34, w + 0.04, 10).rotateX(Math.PI / 2), '#e9e9ee'),
    part(new THREE.CylinderGeometry(0.13, 0.13, w + 0.08, 6).rotateX(Math.PI / 2), '#2b2b33'),
  ]);
}

/** Ters gövde dış çizgisi için yumuşak normal (aynı konumdaki köşelerin ortalaması). */
function addOutlineNormals(g: THREE.BufferGeometry) {
  const p = g.attributes.position as THREE.BufferAttribute;
  const n = g.attributes.normal as THREE.BufferAttribute;
  const acc = new Map<string, [number, number, number]>();
  const key = (i: number) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const a = acc.get(k) ?? [0, 0, 0];
    a[0] += n.getX(i);
    a[1] += n.getY(i);
    a[2] += n.getZ(i);
    acc.set(k, a);
  }
  const on = new Float32Array(p.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const a = acc.get(key(i))!;
    v.set(a[0], a[1], a[2]).normalize();
    on.set([v.x, v.y, v.z], i * 3);
  }
  g.setAttribute('onormal', new THREE.BufferAttribute(on, 3));
}

const BODY = bodyGeo();
addOutlineNormals(BODY);
const WHEEL = wheelGeo();
/** Paylaşılan geometri (kürsü modeli atılırken dokunulmaz). */
WHEEL.userData.shared = true;

// ------------------------------------------------------------------ malzemeler

/** Toon + boya maskesi: örnek rengi yalnız `paint` > 0 köşelere uygulanır. */
function paintMaterial() {
  const m = toon({ vertexColors: true, flat: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = `attribute float paint;\n${sh.vertexShader.replace(
      '#include <color_vertex>',
      `#if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
        vColor = vec4( 1.0 );
      #endif
      #ifdef USE_COLOR
        vColor.rgb *= color;
      #endif
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, paint );
      #endif`,
    )}`;
  };
  m.customProgramCacheKey = () => 'car-paint';
  return m;
}

/** Ters gövde: arka yüzler, yumuşak normal boyunca ekranda ~sabit kalınlıkta şişirilmiş, koyu. */
function outlineMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ink: { value: new THREE.Color(0x15151a) }, k: { value: 0.0028 } },
    vertexShader: `
      attribute vec3 onormal;
      uniform float k;
      #include <common>
      #include <fog_pars_vertex>
      void main(){
        #ifdef USE_INSTANCING
          mat4 im = modelMatrix * instanceMatrix;
        #else
          mat4 im = modelMatrix;
        #endif
        vec4 wp = im * vec4(position, 1.0);
        vec3 wn = normalize(mat3(im) * onormal);
        float dist = -(viewMatrix * wp).z;
        wp.xyz += wn * clamp(dist * k, 0.025, 0.14);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 ink;
      #include <common>
      #include <fog_pars_fragment>
      void main(){
        gl_FragColor = vec4(ink, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

let blobTex: THREE.Texture | null = null;
function blobTexture() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  grd.addColorStop(0, 'rgba(0,0,0,0.75)');
  grd.addColorStop(0.6, 'rgba(0,0,0,0.45)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  return blobTex;
}

/** Hareketsiz araç modeli (kürsü için): gövde rengi pişirilmiş, tekerlekler yerde, burun +x yönünde. */
export function carModel(color: string) {
  const g = new THREE.Group();
  const geo = BODY.clone();
  const col = geo.attributes.color as THREE.BufferAttribute;
  const pt = geo.attributes.paint as THREE.BufferAttribute;
  const c = new THREE.Color(color);
  for (let i = 0; i < col.count; i++) {
    const k = pt.getX(i);
    col.setXYZ(i, col.getX(i) * (1 - k + k * c.r), col.getY(i) * (1 - k + k * c.g), col.getZ(i) * (1 - k + k * c.b));
  }
  const mat = toon({ vertexColors: true, flat: true });
  const body = new THREE.Mesh(geo, mat);
  body.castShadow = true;
  g.add(body);
  for (const [x, z, r, w] of WHEELS) {
    const wm = new THREE.Mesh(WHEEL, mat);
    wm.position.set(x, r, z);
    wm.scale.set(r / FRONT_R, r / FRONT_R, w / 0.44);
    wm.castShadow = true;
    g.add(wm);
  }
  return g;
}

// ------------------------------------------------------------------ lastik izi

const SKID_MAX = 1400;
const SKID_LIFE = 9;
const SKID_W = 0.34;

/** Halka tamponlu tek şerit geometri: drift/frende arka tekerlek izleri, zamanla söner. */
class Skids {
  mesh: THREE.Mesh;
  enabled = true;
  private pos = new Float32Array(SKID_MAX * 4 * 3);
  private birth = new Float32Array(SKID_MAX * 4).fill(-1e9);
  private next = 0;
  private used = 0;
  private dirty = false;
  private mat: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('birth', new THREE.BufferAttribute(this.birth, 1));
    const idx = new Uint16Array(SKID_MAX * 6);
    for (let i = 0; i < SKID_MAX; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      fog: true,
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), t: { value: 0 }, ink: { value: new THREE.Color(0x3d2a1a) } },
      vertexShader: `
        attribute float birth; uniform float t; varying float vA;
        #include <fog_pars_vertex>
        void main(){
          vA = clamp(1.0 - (t - birth) / ${SKID_LIFE.toFixed(1)}, 0.0, 1.0);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform vec3 ink; varying float vA;
        #include <fog_pars_fragment>
        void main(){
          gl_FragColor = vec4(ink, 0.36 * vA);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  setColor(c: number) {
    (this.mat.uniforms.ink.value as THREE.Color).setHex(c);
  }

  clear() {
    this.birth.fill(-1e9);
    this.next = this.used = 0;
    this.mesh.geometry.setDrawRange(0, 0);
    this.dirty = true;
  }

  /** prev → p parçası; edge önceki parçanın uç kenarı (dikiş görünmesin), güncellenir. */
  add(prev: THREE.Vector3, p: THREE.Vector3, t: number, edge: Float32Array) {
    const dx = p.x - prev.x, dz = p.z - prev.z;
    const L = Math.hypot(dx, dz) || 1;
    const nx = (-dz / L) * SKID_W * 0.5, nz = (dx / L) * SKID_W * 0.5;
    const i = this.next;
    const o = i * 12;
    if (edge[6] === 1) this.pos.set(edge.subarray(0, 6), o);
    else this.pos.set([prev.x + nx, prev.y, prev.z + nz, prev.x - nx, prev.y, prev.z - nz], o);
    this.pos.set([p.x + nx, p.y, p.z + nz, p.x - nx, p.y, p.z - nz], o + 6);
    edge.set([p.x + nx, p.y, p.z + nz, p.x - nx, p.y, p.z - nz, 1]);
    this.birth.fill(t, i * 4, i * 4 + 4);
    this.next = (i + 1) % SKID_MAX;
    this.used = Math.min(SKID_MAX, this.used + 1);
    this.dirty = true;
  }

  frame(t: number) {
    this.mat.uniforms.t.value = t;
    if (!this.dirty) return;
    this.dirty = false;
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.birth.needsUpdate = true;
    g.setDrawRange(0, this.used * 6);
  }
}

// ------------------------------------------------------------------ filo (örnekli çizim)

const CAP = 16;

class Fleet {
  readonly root = new THREE.Group();
  readonly body: THREE.InstancedMesh;
  readonly outline: THREE.InstancedMesh;
  readonly wheels: THREE.InstancedMesh;
  readonly blobs: THREE.InstancedMesh;
  readonly skids = new Skids();
  track: Track | null = null;
  time = 0;
  private n = 0;
  private cycle = 1;
  private blobMat: THREE.MeshBasicMaterial;

  constructor() {
    this.body = new THREE.InstancedMesh(BODY, paintMaterial(), CAP);
    this.body.setColorAt(0, new THREE.Color(1, 1, 1));
    this.outline = new THREE.InstancedMesh(BODY, outlineMaterial(), CAP);
    this.outline.instanceMatrix = this.body.instanceMatrix;
    this.wheels = new THREE.InstancedMesh(WHEEL, toon({ vertexColors: true, flat: true }), CAP * 4);
    this.blobMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.8, color: 0x000000 });
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.2, 2.8).rotateX(-Math.PI / 2), this.blobMat, CAP);
    this.blobs.renderOrder = 1;
    for (const m of [this.body, this.outline, this.wheels, this.blobs]) {
      m.frustumCulled = false;
      m.count = 0;
      this.root.add(m);
    }
    this.body.castShadow = this.wheels.castShadow = true;
    this.root.add(this.skids.mesh);
  }

  /** Yarış sahnesine bağla: sahne çizilmeden hemen önce bu karenin örnek sayıları kesinleşir. */
  attach(scene: THREE.Scene) {
    scene.add(this.root);
    const prev = scene.onBeforeRender.bind(scene);
    scene.onBeforeRender = (...a) => {
      this.flush();
      prev(...a);
    };
  }

  setQuality(q: Quality) {
    this.outline.visible = q.outline;
    this.skids.enabled = q.skids;
    if (!q.skids) this.skids.clear();
    // Gerçek gölge varken blob yalnız temas karartması.
    this.blobMat.opacity = q.shadows ? 0.5 : 0.8;
  }

  /** Bu karede görünen araç için yuva (aynı karede tekrar çağrılırsa aynı yuva). */
  slot(v: { slot: number; cycle: number }) {
    if (v.cycle !== this.cycle) {
      if (this.n >= CAP) return -1;
      v.slot = this.n++;
      v.cycle = this.cycle;
    }
    return v.slot;
  }

  private flush() {
    const n = this.n;
    this.body.count = this.outline.count = this.blobs.count = n;
    this.wheels.count = n * 4;
    this.body.instanceMatrix.needsUpdate = true;
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
    this.wheels.instanceMatrix.needsUpdate = true;
    this.blobs.instanceMatrix.needsUpdate = true;
    this.skids.frame(this.time);
    this.n = 0;
    this.cycle++;
  }
}

/** Bütün araçların ortak örnekli çizimi (yarış sahnesine `fleet.attach(scene)` ile bağlanır). */
export const fleet = new Fleet();

// ------------------------------------------------------------------ araç görünümü

const _m = new THREE.Matrix4(), _b = new THREE.Matrix4(), _w = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

/** Boost alevi: iki egzozdan, dış koni boost renginde, iç çekirdek beyaz; HDR (bloom'da parlar). */
function flameGeo() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, y, z] of EXHAUSTS) {
    const outer = new THREE.ConeGeometry(0.24, 1.3, 7).rotateZ(Math.PI / 2).translate(-0.65, 0, 0);
    const inner = new THREE.ConeGeometry(0.12, 0.75, 6).rotateZ(Math.PI / 2).translate(-0.37, 0, 0);
    for (const [g, c] of [[outer, '#7ff3ff'], [inner, '#ffffff']] as const) {
      g.rotateZ(-0.35).translate(x, y, z);
      parts.push(part(g, c));
    }
  }
  return mergeParts(parts);
}
const FLAME = flameGeo();

export class CarView {
  /** Konum/yön tutucu (sahnede; alev ve kalkan çocukları). Görünürlük ve etiketler bunu okur. */
  root = new THREE.Group();
  /** Süspansiyon/eğim için gövdenin yerel dönüşümü (çizim örnekli). */
  body = new THREE.Group();
  /** Eski arayüz uyumu: blob gölge artık örnekli çizilir; bu boş bir yer tutucu. */
  shadow = new THREE.Object3D();
  shield: THREE.Mesh;
  flame: THREE.Mesh;
  slot = -1;
  cycle = 0;
  private color: THREE.Color;
  private spin = 0;
  private susp = 0;
  private suspV = 0;
  private lastV = 0;
  private lastVy = 0;
  private skidPrev: (THREE.Vector3 | null)[] = [null, null];
  private skidEdge = [new Float32Array(7), new Float32Array(7)];

  constructor(public car: Car, private track: Track) {
    this.color = new THREE.Color(car.color);
    this.root.add(this.body);
    this.shield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.2, 1),
      new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.shield.position.y = 1.2;
    this.shield.scale.set(1.15, 0.85, 0.92);
    this.root.add(this.shield);
    this.flame = new THREE.Mesh(
      FLAME,
      new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.body.add(this.flame);
    if (fleet.track !== track) {
      fleet.track = track;
      fleet.skids.clear();
      fleet.skids.setColor(track.def.env.skid);
    }
  }

  /** İniş: süspansiyonu çök. */
  bump(v: number) {
    this.suspV -= v;
  }

  update(alpha: number, dt: number, time: number) {
    const c = this.car;
    const visible = !(c.respawn > 0 && !c.falling) && !(c.ghost > 0 && Math.floor(time * 12) % 2 === 0);
    this.root.visible = visible;
    this.root.position.lerpVectors(c.prevPos, c.pos, alpha);
    this.root.quaternion.slerpQuaternions(c.prevQuat, c.quat, alpha);

    // Süspansiyon: ivme ve dikey hız değişimine tepki, kritik altı sönümlü yay.
    const acc = (c.v - this.lastV) / Math.max(dt, 1e-3);
    this.lastV = c.v;
    if (!c.air && this.lastVy - c.vy > 2) this.suspV -= (this.lastVy - c.vy) * 0.02;
    this.lastVy = c.vy;
    const k = 140, damp = 9;
    this.suspV += (-k * this.susp - damp * this.suspV) * dt;
    this.susp = clamp(this.susp + this.suspV * dt, -0.35, 0.3);
    const rough = c.air ? 0 : Math.sin(time * 37 + c.s) * 0.012 * Math.min(1, Math.abs(c.v) / 20);
    this.body.position.y = this.susp + rough;
    this.body.rotation.z = clamp(acc * 0.003, -0.06, 0.06);
    this.body.rotation.x = clamp(-c.steer * Math.abs(c.v) * 0.0025, -0.07, 0.07);
    this.spin += (c.v * dt) / FRONT_R;

    this.shield.visible = c.shield > 0;
    if (c.shield > 0) {
      const m = this.shield.material as THREE.MeshBasicMaterial;
      m.opacity = (0.2 + Math.sin(time * 14) * 0.06) * Math.min(1, c.shield / 0.5);
      this.shield.rotation.y = time * 2;
    }
    this.flame.visible = c.turbo > 0;
    if (c.turbo > 0) this.flame.scale.set(0.8 + Math.random() * 0.5, 1, 1);

    fleet.time = time;
    if (!visible) {
      this.skidPrev[0] = this.skidPrev[1] = null;
      return;
    }
    const i = fleet.slot(this);
    if (i < 0) return;
    // Gövde: kök × yerel (süspansiyon, eğim).
    this.root.updateMatrix();
    this.body.updateMatrix();
    _b.multiplyMatrices(this.root.matrix, this.body.matrix);
    fleet.body.setMatrixAt(i, _b);
    fleet.body.setColorAt(i, this.color);
    // Tekerlekler: kök × (konum, direksiyon, dönüş, ölçek).
    const drop = c.air ? -0.12 : Math.min(0, this.susp) * 0.5;
    WHEELS.forEach(([x, z, r, w], j) => {
      _e.set(0, j < 2 ? -c.steer * 0.45 : 0, -this.spin * (FRONT_R / r), 'YXZ');
      _q.setFromEuler(_e);
      _w.compose(_v.set(x, r + drop, z), _q, _s.set(r / FRONT_R, r / FRONT_R, w / 0.44));
      _m.multiplyMatrices(this.root.matrix, _w);
      fleet.wheels.setMatrixAt(i * 4 + j, _m);
    });
    // Blob gölge: aracın altındaki yola, yükseldikçe küçülür.
    const ground = this.track.path(c.br).roadY(c.s, c.d);
    const hgt = this.root.position.y - ground;
    const f = hgt < 12 && hgt > -1 ? clamp(1 - hgt / 12, 0.25, 1) : 0;
    _e.setFromQuaternion(this.root.quaternion, 'YXZ');
    _q.setFromEuler(_e.set(0, _e.y, 0));
    _m.compose(_v.set(this.root.position.x, ground + 0.12, this.root.position.z), _q, _s.setScalar(f ? 0.6 + f * 0.4 : 0));
    fleet.blobs.setMatrixAt(i, _m);

    // Lastik izi: drift, kayma ya da sert frende arka tekerleklerin temas noktalarından.
    const skidding = fleet.skids.enabled && !c.air && c.respawn <= 0 && Math.abs(c.v) > 6 && (c.drift || Math.abs(c.beta) > 0.16 || (c.inB && Math.abs(c.v) > 14));
    for (let j = 0; j < 2; j++) {
      if (!skidding) {
        this.skidPrev[j] = null;
        this.skidEdge[j][6] = 0;
        continue;
      }
      const p = _v.set(...REAR_CONTACTS[j]).applyMatrix4(this.root.matrix);
      const prev = this.skidPrev[j];
      if (!prev) {
        this.skidPrev[j] = p.clone();
        continue;
      }
      if (prev.distanceToSquared(p) < 0.5) continue;
      fleet.skids.add(prev, p, time, this.skidEdge[j]);
      prev.copy(p);
    }
  }
}
