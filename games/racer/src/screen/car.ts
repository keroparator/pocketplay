// Araç (plan #13): "oyuncak buggy". Oranlar 3–4 m'den okunmak için abartılı: büyük arka tekerlek,
// tekerlek kemerleri, kalın koyu kafes, kafesin içinde büyük kask. Oyuncu rengi üstten en çok görünen
// yüzeylerde: kask, kaput, yan gövde, çamurluklar, kanat. Kafes/şasi/motor koyu (renk kontrastı),
// kaskta beyaz şerit ve koyu vizör (yön okunur), iki krom egzoz (boost alevi oradan çıkar).
//
// Çizim (performans): bütün araçlar için gövde tek InstancedMesh (oyuncu rengi `paint` maskeli
// örnek rengi), dış çizgi tek, tekerlekler tek, blob gölgeler tek çizim; lastik izi de tek çizim.
// Boost: alev + başlangıç halkası tek örnekli çizim, yerdeki boost izi tek çizim (yalnız boost
// varken). 8 araç ≈ 5–7 çizim (önceden ~48). CarView eski arayüzünü korur (root/shadow/update/bump); örnek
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

const SKID_MAX = 2400;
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
          gl_FragColor = vec4(ink, 0.55 * vA);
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
  add(prev: THREE.Vector3, p: THREE.Vector3, t: number, edge: Float32Array, w = SKID_W) {
    const dx = p.x - prev.x, dz = p.z - prev.z;
    const L = Math.hypot(dx, dz) || 1;
    const nx = (-dz / L) * w * 0.5, nz = (dx / L) * w * 0.5;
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

// ------------------------------------------------------------------ boost görünümü

/**
 * Boost rengi (kırmızı-turuncu): alevin dış bandı, iz ve başlangıç patlaması; fx.ts parçacıkları da
 * bunu kullanır (oradan yeniden dışa verilir).
 */
export const BOOST_COLOR = 0xff3a12;
const FLAME_MID = 0xff9a1c;
const FLAME_CORE = 0xfff0a0;
/**
 * Alev ve iz ölçüsü tek yerden (m, rad). Güç farkı (ör. zayıf rüzgâr tüneli boostu) için
 * `boostLook` araç başına ölçek döndürür: rüzgâr tüneli boostu (+%15, diğerleri +%30) daha küçük alevle görünür.
 */
export const BOOST_LOOK = { len: 4.2, width: 0.52, tilt: -0.08, trailW: 1.05 };
function boostLook(c: Car) {
  return c.boostMul < 1.2 ? 0.75 : 1;
}
/** Başlangıç "pof"u (halka + parlama + alevin bir an büyümesi + burun kalkışı) süresi, sn. */
const POP_TIME = 0.36;
/** İz parçasının ömrü (sn), parça aralığı (m; düşük kalitede iki katı), tampon. */
const TRAIL_LIFE = 0.3;
const TRAIL_STEP = 0.9;
const TRAIL_MAX = 320;

/**
 * Alev + pof geometrisi (araç başına tek örnek): her egzoza bir şerit (u boyunca 8 dilim, v = ±1
 * kenar) ve egzozların arkasında bir halka dörtgeni. Konumlar gölgelendiricide kurulur: şerit,
 * alev ekseni etrafında kameraya dönük (eksenli billboard; arkadan bakan kamerada da enine tam
 * genişlik), halka tam kameraya dönük. `fx` = (u, v, tür: 0 alev, 1 halka).
 */
function flameFxGeo() {
  const base: number[] = [], fx: number[] = [], idx: number[] = [];
  const SEG = 8;
  for (const e of EXHAUSTS) {
    const o = base.length / 3;
    for (let k = 0; k <= SEG; k++) {
      for (const v of [-1, 1]) {
        base.push(e[0], e[1], e[2]);
        fx.push(k / SEG, v, 0);
      }
      if (k < SEG) {
        const a = o + k * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const o = base.length / 3;
  for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    base.push(EXHAUSTS[0][0] - 0.5, EXHAUSTS[0][1] - 0.1, 0);
    fx.push(x, y, 1);
  }
  idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(base, 3));
  g.setAttribute('fx', new THREE.Float32BufferAttribute(fx, 3));
  g.setIndex(idx);
  return g;
}

const hex = (c: number) => new THREE.Color(c);

/**
 * Alev: toon bantlı (dış kırmızı, orta turuncu, çekirdek sarı-beyaz), uzunluğu titreşir, kenarı ve
 * ekseni dalgalanır; çekirdek HDR (yüksek kalitede bloom'da parlar, düşükte renk/boyutla okunur).
 * Normal karışım: kar ve açık zeminde de kırmızı kalır (toplamalı karışım beyazda kaybolurdu).
 * Örnek başına `iFx` = (faz, pof 1→0, ölçek).
 */
function flameFxMaterial() {
  const tilt = BOOST_LOOK.tilt;
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      t: { value: 0 },
      dir: { value: new THREE.Vector3(-Math.cos(tilt), Math.sin(tilt), 0) },
      len: { value: BOOST_LOOK.len },
      wid: { value: BOOST_LOOK.width },
      cOut: { value: hex(BOOST_COLOR) },
      cMid: { value: hex(FLAME_MID) },
      cCore: { value: hex(FLAME_CORE) },
    },
    vertexShader: `
      attribute vec3 fx; attribute vec3 iFx;
      uniform float t; uniform vec3 dir; uniform float len; uniform float wid;
      varying vec3 vFx; varying float vPh; varying float vPop;
      void main(){
        float ph = iFx.x, pop = iFx.y, str = iFx.z;
        vFx = fx; vPh = ph; vPop = pop;
        mat4 m = modelMatrix * instanceMatrix;
        vec3 base = (m * vec4(position, 1.0)).xyz;
        if (fx.z > 0.5) {
          // Pof halkası: kameraya dönük, 0,6 → 3,1 m büyür (pop 1 → 0).
          float R = pop > 0.0 ? (0.6 + 2.5 * sqrt(1.0 - pop)) * str : 0.0;
          vec4 mv = viewMatrix * vec4(base, 1.0);
          mv.xy += fx.xy * R;
          gl_Position = projectionMatrix * mv;
          return;
        }
        vec3 ax = normalize(mat3(m) * dir);
        float u = fx.x;
        // Uzunluk titreşimi; pofta bir an iki katına yakın.
        float fl = 1.0 + 0.16 * sin(t * 31.0 + ph) + 0.09 * sin(t * 57.0 + ph * 2.3);
        float L = len * str * fl * (1.0 + 0.7 * pop);
        vec3 p = base + ax * (u * L);
        vec3 s = cross(ax, normalize(cameraPosition - p));
        if (dot(s, s) < 1e-4) s = cross(ax, vec3(0.0, 1.0, 0.0));
        s = normalize(s);
        // Genişlik: ağızda dolgun, çeyrekte en geniş, uca doğru sivrilir; eksen dalgalanır.
        float w = wid * str * (1.0 + 0.35 * pop) * (0.62 + 0.38 * smoothstep(0.0, 0.22, u)) * pow(1.0 - u, 0.6);
        float wob = sin(u * 7.0 - t * 26.0 + ph) * 0.08 * u * str;
        p += s * (fx.y * w + wob);
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float t; uniform vec3 cOut; uniform vec3 cMid; uniform vec3 cCore;
      varying vec3 vFx; varying float vPh; varying float vPop;
      void main(){
        vec3 c; float a;
        if (vFx.z > 0.5) {
          // Halka: kalın başlar, incelerek söner; ilk anda içi sarı-beyaz parlama.
          float r = length(vFx.xy);
          float age = 1.0 - vPop;
          float th = 0.08 + 0.4 * vPop;
          if (r > 1.0) discard;
          if (r > 1.0 - th) { c = r > 1.0 - th * 0.45 ? cOut * 1.2 : cMid * 1.5; a = 0.9 * vPop + 0.1; }
          else if (age < 0.35) { c = cCore * 1.8; a = (1.0 - age / 0.35) * 0.85; }
          else discard;
        } else {
          float u = vFx.x, r = abs(vFx.y);
          float n = sin(u * 13.0 - t * 38.0 + vPh) * sin(u * 5.0 - t * 21.0 + vPh * 1.7);
          float edge = 1.0 - 0.3 * u * (0.5 + 0.5 * n);
          if (r > edge) discard;
          float core = (0.5 - 0.42 * u) * edge + 0.06 * n;
          float mid = (0.8 - 0.3 * u) * edge;
          c = r < core ? cCore * 2.0 : r < mid ? cMid * 1.4 : cOut * 1.15;
          a = 0.95 * (1.0 - smoothstep(0.82, 1.0, u));
        }
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * Boost izi: boostlu araçların arkasında yere yakın parlak şerit (tek çizim, halka tampon). Parça
 * yaşlandıkça bant kenardan ortaya daralır (sert kenarlı, toon) ve söner.
 */
class BoostTrail {
  mesh: THREE.Mesh;
  step = TRAIL_STEP;
  private pos = new Float32Array(TRAIL_MAX * 4 * 3);
  private birth = new Float32Array(TRAIL_MAX * 4).fill(-1e9);
  private next = 0;
  private used = 0;
  private last = -1e9;
  private dirty = false;
  private mat: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('birth', new THREE.BufferAttribute(this.birth, 1));
    const side = new Float32Array(TRAIL_MAX * 4);
    for (let i = 0; i < side.length; i++) side[i] = i % 2 ? -1 : 1;
    g.setAttribute('side', new THREE.BufferAttribute(side, 1));
    const idx = new Uint16Array(TRAIL_MAX * 6);
    for (let i = 0; i < TRAIL_MAX; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -6,
      uniforms: { t: { value: 0 }, cOut: { value: hex(BOOST_COLOR) }, cMid: { value: hex(FLAME_MID) }, cCore: { value: hex(FLAME_CORE) } },
      vertexShader: `
        attribute float birth; attribute float side; uniform float t; varying float vK; varying float vS;
        void main(){
          vK = clamp(1.0 - (t - birth) / ${TRAIL_LIFE.toFixed(2)}, 0.0, 1.0);
          vS = side;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 cOut; uniform vec3 cMid; uniform vec3 cCore; varying float vK; varying float vS;
        void main(){
          float r = abs(vS);
          float w = pow(vK, 0.7);
          if (vK <= 0.0 || r > w) discard;
          vec3 c = r < w * 0.22 ? cCore * 1.3 : r < w * 0.55 ? cMid * 1.25 : cOut * 1.1;
          gl_FragColor = vec4(c, 0.92 * smoothstep(0.0, 0.25, vK));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
  }

  clear() {
    this.birth.fill(-1e9);
    this.next = this.used = 0;
    this.last = -1e9;
    this.mesh.geometry.setDrawRange(0, 0);
    this.dirty = true;
  }

  /** prev → p parçası; edge = önceki parçanın uç kenarı + doğum zamanı (dikişsiz daralma), güncellenir. */
  add(prev: THREE.Vector3, p: THREE.Vector3, t: number, edge: Float32Array, width: number) {
    const dx = p.x - prev.x, dz = p.z - prev.z;
    const L = Math.hypot(dx, dz) || 1;
    const nx = (-dz / L) * width * 0.5, nz = (dx / L) * width * 0.5;
    const i = this.next, o = i * 12;
    const join = edge[6] === 1;
    if (join) this.pos.set(edge.subarray(0, 6), o);
    else this.pos.set([prev.x + nx, prev.y, prev.z + nz, prev.x - nx, prev.y, prev.z - nz], o);
    this.pos.set([p.x + nx, p.y, p.z + nz, p.x - nx, p.y, p.z - nz], o + 6);
    this.birth.fill(join ? edge[7] : t, i * 4, i * 4 + 2);
    this.birth.fill(t, i * 4 + 2, i * 4 + 4);
    edge.set([p.x + nx, p.y, p.z + nz, p.x - nx, p.y, p.z - nz, 1, t]);
    this.last = t;
    this.next = (i + 1) % TRAIL_MAX;
    this.used = Math.min(TRAIL_MAX, this.used + 1);
    this.dirty = true;
  }

  frame(t: number) {
    this.mat.uniforms.t.value = t;
    // Son parça da söndüyse hiç çizilmez (boostsuz karelerde maliyet yok).
    this.mesh.visible = t - this.last < TRAIL_LIFE;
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
  /** Boost alevi + pof halkası: boostlu/pof süren araç başına bir örnek (tek çizim). */
  readonly flames: THREE.InstancedMesh;
  readonly trail = new BoostTrail();
  readonly skids = new Skids();
  track: Track | null = null;
  time = 0;
  private n = 0;
  private nf = 0;
  private cycle = 1;
  private blobMat: THREE.MeshBasicMaterial;
  private flameMat = flameFxMaterial();
  private flameFx = new Float32Array(CAP * 3);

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
    const fg = flameFxGeo();
    fg.setAttribute('iFx', new THREE.InstancedBufferAttribute(this.flameFx, 3));
    this.flames = new THREE.InstancedMesh(fg, this.flameMat, CAP);
    this.flames.frustumCulled = false;
    this.flames.count = 0;
    this.flames.renderOrder = 3;
    this.root.add(this.flames, this.trail.mesh);
  }

  /** Bu karede boost alevi/pof çizilecek araç: m = gövde dönüşümü, pop 1 → 0, str ölçek. */
  flame(m: THREE.Matrix4, phase: number, pop: number, str: number) {
    if (this.nf >= CAP) return;
    this.flames.setMatrixAt(this.nf, m);
    this.flameFx.set([phase, pop, str], this.nf * 3);
    this.nf++;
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
    // Düşükte iz parçaları seyrek (yarı köşe güncellemesi); görünüş aynı.
    this.trail.step = q.low ? TRAIL_STEP * 2 : TRAIL_STEP;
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
    this.flames.count = this.nf;
    this.flames.visible = this.nf > 0;
    if (this.nf) {
      this.flames.instanceMatrix.needsUpdate = true;
      this.flames.geometry.attributes.iFx.needsUpdate = true;
      this.flameMat.uniforms.t.value = this.time;
    }
    this.trail.frame(this.time);
    this.nf = 0;
    this.n = 0;
    this.cycle++;
  }
}

/** Bütün araçların ortak örnekli çizimi (yarış sahnesine `fleet.attach(scene)` ile bağlanır). */
export const fleet = new Fleet();

// ------------------------------------------------------------------ araç görünümü

const _m = new THREE.Matrix4(), _b = new THREE.Matrix4(), _w = new THREE.Matrix4();
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

export class CarView {
  /** Konum/yön tutucu (sahnede; alev ve kalkan çocukları). Görünürlük ve etiketler bunu okur. */
  root = new THREE.Group();
  /** Süspansiyon/eğim için gövdenin yerel dönüşümü (çizim örnekli). */
  body = new THREE.Group();
  /** Eski arayüz uyumu: blob gölge artık örnekli çizilir; bu boş bir yer tutucu. */
  shadow = new THREE.Object3D();
  shield: THREE.Mesh;
  slot = -1;
  cycle = 0;
  private color: THREE.Color;
  private spin = 0;
  private susp = 0;
  private suspV = 0;
  private lastV = 0;
  private lastVy = 0;
  /** Boost başlangıcı: son görülen boostSeq, kalan pof süresi, burun kalkışı yayı. */
  private seq: number;
  private pop = 0;
  private kick = 0;
  private kickV = 0;
  private phase = Math.random() * 100;
  private trailPrev: THREE.Vector3 | null = null;
  private trailEdge = new Float32Array(8);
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
    this.seq = car.boostSeq;
    if (fleet.track !== track) {
      fleet.track = track;
      fleet.skids.clear();
      fleet.trail.clear();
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
    // Boost başlangıcı (her kaynakta aynı): pof ve burun bir an kalkar (sönümlü yay).
    if (c.boostSeq !== this.seq) {
      this.seq = c.boostSeq;
      this.pop = POP_TIME;
      this.kickV += 2.4;
    }
    this.pop = Math.max(0, this.pop - dt);
    this.kickV += (-160 * this.kick - 13 * this.kickV) * dt;
    this.kick = clamp(this.kick + this.kickV * dt, -0.05, 0.16);
    this.body.position.y = this.susp + rough + this.kick * 1.4;
    this.body.rotation.z = clamp(acc * 0.003, -0.06, 0.06) + this.kick;
    this.body.rotation.x = clamp(-c.steer * Math.abs(c.v) * 0.0025, -0.07, 0.07);
    this.spin += (c.v * dt) / FRONT_R;

    this.shield.visible = c.shield > 0;
    if (c.shield > 0) {
      const m = this.shield.material as THREE.MeshBasicMaterial;
      m.opacity = (0.2 + Math.sin(time * 14) * 0.06) * Math.min(1, c.shield / 0.5);
      this.shield.rotation.y = time * 2;
    }

    fleet.time = time;
    if (!visible) {
      this.skidPrev[0] = this.skidPrev[1] = null;
      this.trailPrev = null;
      this.trailEdge[6] = 0;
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
    const str = boostLook(c);
    if (c.turbo > 0 || this.pop > 0) fleet.flame(_b, this.phase, this.pop / POP_TIME, str);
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

    // Boost izi: arka ortadan, yere yakın; havada ve geri konmada kopar.
    if (c.turbo > 0 && !c.air && c.respawn <= 0) {
      const p = _v.set(-1.7, 0.07, 0).applyMatrix4(this.root.matrix);
      if (!this.trailPrev) this.trailPrev = p.clone();
      else if (this.trailPrev.distanceToSquared(p) >= fleet.trail.step * fleet.trail.step) {
        // Boost biterken iz incelir (kesik geniş uç kalmasın).
        const w = BOOST_LOOK.trailW * str * clamp(c.turbo / 0.35, 0.15, 1);
        fleet.trail.add(this.trailPrev, p, time, this.trailEdge, w);
        this.trailPrev.copy(p);
      }
    } else {
      this.trailPrev = null;
      this.trailEdge[6] = 0;
    }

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
      fleet.skids.add(prev, p, time, this.skidEdge[j], c.drift ? SKID_W * 2 : SKID_W);
      prev.copy(p);
    }
  }
}
