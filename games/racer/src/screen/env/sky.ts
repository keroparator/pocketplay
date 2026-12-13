// Gökyüzü (üç duraklı geçiş + güneş parlaması), bulutlar ve uzak dağ halkaları (plan #15).
// Hepsi sissiz çizilir; uzaklık hissi katman renklerinin ufka doğru açılmasından gelir. Toplam
// 1 (gök) + 1 (bulut) + katman sayısı kadar çizim; düşük kalitede de açık (ucuz).
import * as THREE from 'three';
import type { Biome } from './biome';
import { instanced, merge, mesaGeo, tint, type Placement } from '../props';
import { toon } from './toon';
import { rng } from '../util';

export interface Bounds { minX: number; maxX: number; minZ: number; maxZ: number; minY: number }

export function skyDome(b: Biome, radius = 1800) {
  const sun = new THREE.Vector3(...b.sunDir).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(b.skyTop) },
      mid: { value: new THREE.Color(b.skyMid) },
      hor: { value: new THREE.Color(b.skyHorizon) },
      low: { value: new THREE.Color(b.fog) },
      glow: { value: new THREE.Color(b.sunGlow) },
      sunDir: { value: sun },
    },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform vec3 top; uniform vec3 mid; uniform vec3 hor; uniform vec3 low; uniform vec3 glow; uniform vec3 sunDir;
      varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        float h = d.y;
        vec3 c = mix(mid, top, smoothstep(0.1, 0.65, h));
        c = mix(hor, c, smoothstep(0.0, 0.16, h));
        c = mix(low, c, smoothstep(-0.02, 0.03, h));
        float s = max(dot(d, sunDir), 0.0);
        c += glow * (pow(s, 64.0) * 2.2 + pow(s, 8.0) * 0.22);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(radius, 24, 14), mat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  return sky;
}

/** Ezik ikosahedron kümesi: üstü beyaz, altı gölge tonunda; tek örnekli çizim. */
function cloudGeo(seed: number, color: number, shade: number) {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const n = 5;
  for (let i = 0; i < n; i++) {
    const s = 0.55 + r() * 0.5 - Math.abs(i - (n - 1) / 2) * 0.08;
    const g = new THREE.IcosahedronGeometry(s, 1).scale(1.2, 0.72, 1).translate((i - (n - 1) / 2) * 0.75, r() * 0.25, (r() - 0.5) * 0.6);
    parts.push(g);
  }
  const g = merge(parts);
  const p = g.attributes.position as THREE.BufferAttribute;
  // Alt yüzeyi düzleştir (bulut tabanı), rengi yüksekliğe göre.
  const col = new Float32Array(p.count * 3);
  const ca = new THREE.Color(color), cb = new THREE.Color(shade), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = Math.max(p.getY(i), -0.12);
    p.setY(i, y);
    c.copy(cb).lerp(ca, THREE.MathUtils.smoothstep(y, -0.1, 0.35));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export function clouds(b: Biome, bounds: Bounds) {
  const cfg = b.clouds;
  if (!cfg) return null;
  const r = rng(91);
  const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2;
  const R = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2;
  const items: Placement[] = [];
  for (let i = 0; i < cfg.count; i++) {
    const a = (i / cfg.count) * Math.PI * 2 + r() * 0.5;
    const rr = R * 0.5 + 120 + r() * (R + 360);
    items.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, y: bounds.minY + 150 + r() * 120, s: 26 + r() * 30, sy: 0.8 + r() * 0.4, ry: r() * 6 });
  }
  const m = toon({ vertexColors: true, flat: true, emissive: new THREE.Color(cfg.shade).multiplyScalar(0.35) });
  m.fog = false;
  const mesh = instanced(cloudGeo(5, cfg.color, cfg.shade), items, m);
  mesh.frustumCulled = false;
  const group = new THREE.Group();
  group.position.set(cx, 0, cz);
  group.add(mesh);
  return group;
}

function peakGeo(seed: number, color: THREE.Color, snow?: number, snowLine = 0.92) {
  const g = new THREE.ConeGeometry(1, 1.3, 7, 2).translate(0, 0.65, 0).toNonIndexed();
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.sin(x * 12.9 + z * 78.2 + y * 3.1 + seed) * 43758.5;
    const f = 0.85 + (h - Math.floor(h)) * 0.3;
    if (y > 0.05 && y < 1.25) p.setXYZ(i, x * f, y * (0.95 + (f - 0.85) * 0.4), z * f);
  }
  g.computeVertexNormals();
  const col = new Float32Array(p.count * 3);
  const sn = snow != null ? new THREE.Color(snow) : null;
  const dark = color.clone().multiplyScalar(0.86);
  // Yüz başına renk (köşe üçlüsü): zirveye yakın yüzler karlı.
  for (let i = 0; i < p.count; i += 3) {
    const ym = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const c = sn && ym > snowLine ? sn : ym < 0.3 ? dark : color;
    for (let k = 0; k < 3; k++) col.set([c.r, c.g, c.b], (i + k) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Uzak dağ halkaları; her halka tek örnekli çizim. İçteki halka koyu, dıştakiler sise doğru açık. */
export function mountains(b: Biome, bounds: Bounds, margin: number) {
  const group = new THREE.Group();
  const r = rng(77);
  const cx = (bounds.minX + bounds.maxX) / 2, cz = (bounds.minZ + bounds.maxZ) / 2;
  const R0 = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + margin + 60;
  const cfg = b.mountains;
  cfg.layers.forEach((L, li) => {
    const items: Placement[] = [];
    for (let i = 0; i < L.count; i++) {
      const a = (i / L.count) * Math.PI * 2 + r() * 0.15 + li * 0.37;
      const rr = R0 + L.dist + r() * 110;
      const s = cfg.kind === 'peak' ? L.height * (0.55 + r() * 0.6) : cfg.kind === 'mesa' ? L.height * (0.7 + r() * 0.6) : L.height * (0.25 + r() * 0.2);
      const sy = cfg.kind === 'peak' ? 0.55 + r() * 0.55 : cfg.kind === 'mesa' ? 0.35 + r() * 0.3 : 1.6 + r() * 2.2;
      items.push({ x: cx + Math.cos(a) * rr, z: cz + Math.sin(a) * rr, y: bounds.minY - 12, s, sy, ry: r() * 6 });
    }
    const col = new THREE.Color(L.color);
    const geo = cfg.kind === 'mesa' ? mesaBands(col) : cfg.kind === 'city' ? towersGeo(li * 7, col) : peakGeo(li * 11, col, cfg.snow, cfg.snowLine);
    // Uzak katman ışıktan daha az etkilenir (gölge yüzü sise gömülmüş gibi açık kalır).
    const lift = 0.18 + li * 0.2;
    const m = toon({ vertexColors: true, flat: true, emissive: col.clone().multiplyScalar(lift), color: new THREE.Color(1, 1, 1).multiplyScalar(1 - lift * 0.6) });
    m.fog = false;
    const mesh = instanced(geo, items, m);
    mesh.frustumCulled = false;
    group.add(mesh);
  });
  return group;
}

/** Uzak şehir: üç farklı yükseklikte kuleden küme (taban ~1 m, en yüksek ~1 m). */
function towersGeo(seed: number, c: THREE.Color) {
  const r = rng(seed + 5);
  const parts: THREE.BufferGeometry[] = [];
  const dark = c.clone().multiplyScalar(0.86);
  for (let i = 0; i < 3; i++) {
    const w = 0.35 + r() * 0.3, h = 0.45 + r() * 0.55;
    const g = new THREE.BoxGeometry(w, h, w).translate((i - 1) * 0.42, h / 2, (r() - 0.5) * 0.4);
    parts.push(tint(g, i === 1 ? c : dark));
  }
  return merge(parts);
}

function mesaBands(c: THREE.Color) {
  const g = mesaGeo();
  // mesaGeo kendi kızıl tonlarını taşır; katman rengine kaydır (ton farkı korunur).
  const a = g.attributes.color as THREE.BufferAttribute;
  const ref = new THREE.Color('#c0663a');
  for (let i = 0; i < a.count; i++) {
    a.setXYZ(i, (a.getX(i) / ref.r) * c.r, (a.getY(i) / ref.g) * c.g, (a.getZ(i) / ref.b) * c.b);
  }
  return g;
}
