// Görünüm malzemeleri: basamaklı toon, ince koyu dış çizgi, yumuşak yer lekesi. Roket Ralli ile aynı dil.
import * as THREE from 'three';
import { COLORS } from './tuning';

/** Dört basamaklı ışık rampası; NearestFilter şart (sert bant). */
export const ramp = (() => {
  const t = new THREE.DataTexture(new Uint8Array([120, 170, 222, 255]), 4, 1, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();

/** Köşe renkli toon. Örnek rengi (instanceColor) yalnız `paint` = 1 köşeleri boyar. */
export function toonMaterial() {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = `attribute float paint;\n${sh.vertexShader.replace(
      '#include <color_vertex>',
      `vColor = vec4( color, 1.0 );
      #ifdef USE_INSTANCING_COLOR
        vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, paint );
      #endif`,
    )}`;
  };
  return m;
}

/** Dış çizgi: arka yüzler `onormal` boyunca şişer. `uWidth`: bir birim uzaklıkta kaç birim (ekranda sabit kalınlık). */
export function outlineMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uInk: { value: new THREE.Color(COLORS.outline) }, uWidth: { value: 0 } },
    vertexShader: `
      attribute vec3 onormal;
      uniform float uWidth;
      void main(){
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = m * instanceMatrix;
        #endif
        vec4 p = viewMatrix * m * vec4(position, 1.0);
        p.xyz += normalize(mat3(viewMatrix) * mat3(m) * onormal) * -p.z * uWidth;
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: `
      uniform vec3 uInk;
      void main(){
        gl_FragColor = vec4(uInk, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** Kenarı yumuşak leke dokusu: `square` 0 daire, 1 köşeleri yuvarlak kare. */
export function blobTexture(square: number) {
  const n = 64;
  const px = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    const x = Math.abs(((i % n) + 0.5) / n - 0.5) * 2;
    const y = Math.abs((Math.floor(i / n) + 0.5) / n - 0.5) * 2;
    const p = 2 + square * 5;
    const d = (x ** p + y ** p) ** (1 / p);
    const a = THREE.MathUtils.smoothstep(1 - d, 0, square ? 0.3 : 0.75);
    px.set([255, 255, 255, a * 255], i * 4);
  }
  const t = new THREE.DataTexture(px, n, n);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
