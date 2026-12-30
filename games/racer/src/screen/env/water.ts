// Stilize su (plan #18): tek ShaderMaterial, tek çizim. Derinlik dokusu yok: su ızgarasının her
// köşesine arazi yüksekliğinden "derinlik" yazılır; kıyıda (sığda) zamanla kıpırdayan köpük bandı,
// derin/sığ renk geçişi, akış yönünde kayan parıltı çizgileri, ufka doğru gökyüzü rengine fresnel.
import * as THREE from 'three';
import type { Biome } from './biome';
import { channelHalfW, type Channel } from '../track';

const NOISE = `
  float wHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float wNoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }`;

export const waterTime = { value: 0 };

export function waterMaterial(b: Biome) {
  const w = b.water ?? { deep: 0x1f7fb0, shallow: 0x4cc4d8, foam: 0xffffff };
  return new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      deep: { value: new THREE.Color(w.deep) },
      shallow: { value: new THREE.Color(w.shallow) },
      foam: { value: new THREE.Color(w.foam) },
      skyC: { value: new THREE.Color(b.skyHorizon) },
      t: waterTime,
    },
    vertexShader: `
      attribute float depth;
      varying float vDepth; varying vec2 vUv; varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vDepth = depth; vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 deep; uniform vec3 shallow; uniform vec3 foam; uniform vec3 skyC; uniform float t;
      varying float vDepth; varying vec2 vUv; varying vec3 vW;
      #include <fog_pars_fragment>
      ${NOISE}
      void main(){
        float d = vDepth;
        vec3 c = mix(shallow, deep, smoothstep(0.15, 2.4, d));
        // Akış: kanal boyunca (uv.y) kayan, enine sıkışık parıltı çizgileri.
        float s1 = wNoise(vec2(vUv.x * 9.0, vUv.y * 0.9 - t * 1.1));
        float s2 = wNoise(vec2(vUv.x * 13.0 + 3.7, vUv.y * 1.4 - t * 1.7));
        c += smoothstep(0.78, 0.84, s1) * 0.22 + smoothstep(0.82, 0.88, s2) * 0.16;
        // Fresnel: alçak bakışta gökyüzü rengi.
        vec3 V = normalize(cameraPosition - vW);
        c = mix(c, skyC, pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0) * 0.55);
        // Kıyı köpüğü: sığlıkta kıpırdayan eşik (sert kenar, çizgi film).
        float n = wNoise(vW.xz * 0.7 + vec2(t * 0.35, -t * 0.25));
        float edge = 1.0 - smoothstep(0.0, 0.55 + n * 0.35, d);
        c = mix(c, foam, step(0.55, edge));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

/** Kanal için su ızgarası (dünya koordinatında). groundAt arazi yüksekliği; derinlik oradan. */
export function waterMesh(c: Channel, mat: THREE.Material, groundAt: (x: number, z: number) => number) {
  // Kanalın tamamını kaplar (oyulmuş yatağın kıyısına kadar); kenarlar arazinin altında kalır.
  const W = c.halfW * 2 + 16, Lh = c.ext * 2;
  const nx = 24, nz = Math.max(8, Math.round(Lh / 3));
  const y = c.bottom + 2.2;
  const pos: number[] = [], uv: number[] = [], depth: number[] = [], idx: number[] = [];
  // Kanal teğete diktir: genişlik pist teğeti yönünde (tx, tz), uzunluk ona dik.
  for (let j = 0; j <= nz; j++)
    for (let i = 0; i <= nx; i++) {
      const l = (j / nz - 0.5) * Lh;
      // Izgara da kanalla birlikte daralır (kıyı yine arazinin altında kalır).
      const a = (i / nx - 0.5) * W * ((channelHalfW(c, Math.abs(l)) + 8) / (c.halfW + 8));
      const x = c.x + c.tx * a - c.tz * l, z = c.z + c.tz * a + c.tx * l;
      pos.push(x, y, z);
      uv.push(i / nx, (j / nz) * Lh / 6);
      depth.push(y - groundAt(x, z));
    }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, b = a + 1, cc = a + nx + 1, d = cc + 1;
      idx.push(a, cc, b, b, cc, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('depth', new THREE.Float32BufferAttribute(depth, 1));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return { mesh: new THREE.Mesh(g, mat), y };
}

/** Kanal içindeyse su yüzeyi yüksekliği, değilse null (sıçrama için). */
export function waterLevelAt(channels: { c: Channel; y: number }[], x: number, z: number): number | null {
  for (const { c, y } of channels) {
    const dx = x - c.x, dz = z - c.z;
    const across = Math.abs(dx * c.tx + dz * c.tz);
    const along = Math.abs(-dx * c.tz + dz * c.tx);
    if (across < channelHalfW(c, along) + 3 && along < c.ext * 0.75) return y;
  }
  return null;
}
