// Toon malzeme (plan #12): Lambert yerine yumuşak dört tonlu rampa; maliyeti Lambert'e yakın
// (parça başına bir doku okuma). Rüzgâr (plan #14): örnekli ağaç/çim/bayrak köşelerini vertex
// shader'da sallar; tek paylaşılan zaman uniform'u, düşük kalitede güç 0.
import * as THREE from 'three';

let grad: THREE.DataTexture | null = null;
/** Işık rampası: gölge yüzü koyu ama siyah değil, aydınlık yüz tam; NearestFilter zorunlu (sert bant). */
export function toonGradient() {
  if (grad) return grad;
  const v = new Uint8Array([120, 170, 222, 255]);
  grad = new THREE.DataTexture(v, v.length, 1, THREE.RedFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter;
  grad.generateMipmaps = false;
  grad.needsUpdate = true;
  return grad;
}

export interface ToonOpts {
  color?: THREE.ColorRepresentation;
  map?: THREE.Texture | null;
  vertexColors?: boolean;
  flat?: boolean;
  side?: THREE.Side;
  emissive?: THREE.ColorRepresentation;
  transparent?: boolean;
  opacity?: number;
}

export function toon(o: ToonOpts = {}) {
  const m = new THREE.MeshToonMaterial({
    color: o.color ?? 0xffffff,
    map: o.map ?? null,
    vertexColors: o.vertexColors ?? false,
    side: o.side ?? THREE.FrontSide,
    emissive: o.emissive ?? 0x000000,
    transparent: o.transparent ?? false,
    opacity: o.opacity ?? 1,
    gradientMap: toonGradient(),
  });
  // Tiplerde yok ama her malzemede çalışır (FLAT_SHADED: türev normali).
  (m as unknown as { flatShading: boolean }).flatShading = o.flat ?? false;
  return m;
}

const cache = new Map<string, THREE.Material>();
/** Paylaşılan vertex-color toon malzeme (aynı anahtar aynı program ve aynı nesne). */
export function toonVC(key = 'vc', wind?: WindMode): THREE.MeshToonMaterial {
  const k = wind ? `${key}:${wind}` : key;
  let m = cache.get(k) as THREE.MeshToonMaterial | undefined;
  if (!m) {
    m = toon({ vertexColors: true, flat: true });
    if (wind) addWind(m, wind);
    cache.set(k, m);
  }
  return m;
}

// ------------------------------------------------------------------ rüzgâr
export const windUniforms = { uWindT: { value: 0 }, uWind: { value: 1 } };
export type WindMode = 'tree' | 'grass' | 'flag';

const WIND_CODE: Record<WindMode, string> = {
  // Gövde sabit, tacın yüksekliğiyle artan salınım; örnek konumundan faz (komşular aynı anda sallanmaz).
  tree: `
    float wh = max(0.0, position.y - 2.2);
    float wph = uWindT * 1.5 + wIp.x * 0.11 + wIp.z * 0.13;
    transformed.x += sin(wph) * 0.034 * wh * uWind;
    transformed.z += cos(wph * 0.83 + 1.3) * 0.022 * wh * uWind;`,
  grass: `
    float wph = uWindT * 2.6 + wIp.x * 0.35 + wIp.z * 0.29;
    transformed.x += sin(wph) * 0.22 * position.y * uWind;
    transformed.z += cos(wph * 1.21) * 0.14 * position.y * uWind;`,
  // Bayrak: direkten (x = 0) uca doğru dalga.
  flag: `
    float wx = max(0.0, position.x);
    transformed.z += sin(uWindT * 7.0 - position.x * 3.2 + wIp.x) * 0.16 * wx * (0.4 + uWind * 0.6);`,
};

export function addWind(m: THREE.Material, mode: WindMode) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWindT = windUniforms.uWindT;
    sh.uniforms.uWind = windUniforms.uWind;
    sh.vertexShader = `uniform float uWindT;\nuniform float uWind;\n${sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wIp = instanceMatrix[3].xyz;
      #else
        vec3 wIp = vec3(0.0);
      #endif
      ${WIND_CODE[mode]}`,
    )}`;
  };
  m.customProgramCacheKey = () => `wind-${mode}`;
}
