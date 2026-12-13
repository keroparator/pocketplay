// Çizim kurulumu: WebGLRenderer, iç çözünürlük, tone mapping, gölge, post-processing ve ?debug=1
// göstergesi. Kalite (quality.ts) değişince yeniden kurmadan uygulanır.
//
// İç çözünürlük: yükseklik en fazla 1080 px (4K ekranda da; tuval CSS ile büyür), yüksek modda
// ekran yoğunluğu ≤1,5; düşükte ≤1 ve ardından ×0,7.
//
// Post-processing (plan #21, yalnız yüksek): sahne yarı-float hedefe çizilir; 1/4 çözünürlükte
// parlaklık eşiği + iki yönlü bulanıklık (bloom: yalnız HDR'ye taşan alev, kıvılcım, hız şeridi,
// güneş); tek son geçişte FXAA + bloom + doygunluk + vinyet + ACES tone mapping. Toplam 4 ek tam
// ekran çizim, üçü küçük hedefte. MSAA'lı hedef denendi: entegre GPU'da 1080p'de +4 ms (FXAA +1 ms'nin
// altında), bu yüzden FXAA. Yarı-float hedef desteklenmezse post kapanır (AA'sız çizim).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Quality } from './quality';

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

class Post {
  private rt: THREE.WebGLRenderTarget;
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private quad = new FullScreenQuad();
  private bright: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private final: THREE.ShaderMaterial;

  constructor(w: number, h: number) {
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: true });
    const lo = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.a = new THREE.WebGLRenderTarget(1, 1, lo);
    this.b = new THREE.WebGLRenderTarget(1, 1, lo);
    // 4×4 piksel kutu (4 çift doğrusal okuma) + yumuşak eşik: yalnız 1'in üstüne taşan parlaklık.
    this.bright = new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, texel: { value: new THREE.Vector2() }, thr: { value: 1.0 } },
      vertexShader: QUAD_VS,
      fragmentShader: `
        uniform sampler2D t; uniform vec2 texel; uniform float thr; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(t, vUv + texel * vec2(-1.0, -1.0)).rgb + texture2D(t, vUv + texel * vec2(1.0, -1.0)).rgb
                 + texture2D(t, vUv + texel * vec2(-1.0, 1.0)).rgb + texture2D(t, vUv + texel * vec2(1.0, 1.0)).rgb;
          c *= 0.25;
          float l = max(c.r, max(c.g, c.b));
          float k = clamp((l - thr) / max(l, 1e-4), 0.0, 1.0);
          gl_FragColor = vec4(min(c * k, vec3(8.0)), 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    // 9 dokulu gauss, 5 doğrusal okuma.
    this.blur = new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, dir: { value: new THREE.Vector2() } },
      vertexShader: QUAD_VS,
      fragmentShader: `
        uniform sampler2D t; uniform vec2 dir; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(t, vUv).rgb * 0.227027;
          c += (texture2D(t, vUv + dir * 1.384615).rgb + texture2D(t, vUv - dir * 1.384615).rgb) * 0.316216;
          c += (texture2D(t, vUv + dir * 3.230769).rgb + texture2D(t, vUv - dir * 3.230769).rgb) * 0.070270;
          gl_FragColor = vec4(c, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.final = new THREE.ShaderMaterial({
      uniforms: { t: { value: null }, bloom: { value: null }, texel: { value: new THREE.Vector2() }, strength: { value: 0.7 }, sat: { value: 1.04 }, vig: { value: 0.3 }, aspect: { value: 16 / 9 } },
      vertexShader: QUAD_VS,
      fragmentShader: `
        uniform sampler2D t; uniform sampler2D bloom; uniform vec2 texel; uniform float strength; uniform float sat; uniform float vig; uniform float aspect;
        varying vec2 vUv;
        // Kenar tespiti tone-map'lenmiş yaklaşık parlaklıkta (HDR değerleri kenarı bozmasın).
        float lum(vec3 c){ return dot(c / (1.0 + c), vec3(0.299, 0.587, 0.114)); }
        vec3 fxaa(){
          vec3 nw = texture2D(t, vUv + vec2(-1.0, -1.0) * texel).rgb;
          vec3 ne = texture2D(t, vUv + vec2(1.0, -1.0) * texel).rgb;
          vec3 sw = texture2D(t, vUv + vec2(-1.0, 1.0) * texel).rgb;
          vec3 se = texture2D(t, vUv + vec2(1.0, 1.0) * texel).rgb;
          vec3 m = texture2D(t, vUv).rgb;
          float lnw = lum(nw), lne = lum(ne), lsw = lum(sw), lse = lum(se), lm = lum(m);
          float lmin = min(lm, min(min(lnw, lne), min(lsw, lse)));
          float lmax = max(lm, max(max(lnw, lne), max(lsw, lse)));
          if (lmax - lmin < max(0.04, lmax * 0.12)) return m;
          vec2 dir = vec2(-((lnw + lne) - (lsw + lse)), (lnw + lsw) - (lne + lse));
          float red = max((lnw + lne + lsw + lse) * 0.03125, 1.0 / 128.0);
          dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + red), -8.0, 8.0) * texel;
          vec3 a = 0.5 * (texture2D(t, vUv - dir * 0.1667).rgb + texture2D(t, vUv + dir * 0.1667).rgb);
          vec3 b = a * 0.5 + 0.25 * (texture2D(t, vUv - dir * 0.5).rgb + texture2D(t, vUv + dir * 0.5).rgb);
          float lb = lum(b);
          return (lb < lmin || lb > lmax) ? a : b;
        }
        void main(){
          vec3 c = fxaa() + texture2D(bloom, vUv).rgb * strength;
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = max(mix(vec3(l), c, sat), 0.0);
          vec2 d = (vUv - 0.5) * vec2(aspect, 1.0);
          c *= 1.0 - vig * smoothstep(0.35, 1.05, length(d));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.setSize(w, h);
  }

  setSize(w: number, h: number) {
    this.rt.setSize(w, h);
    const bw = Math.max(1, Math.round(w / 4)), bh = Math.max(1, Math.round(h / 4));
    this.a.setSize(bw, bh);
    this.b.setSize(bw, bh);
    (this.bright.uniforms.texel.value as THREE.Vector2).set(1 / w, 1 / h);
    (this.final.uniforms.texel.value as THREE.Vector2).set(1 / w, 1 / h);
    this.final.uniforms.aspect.value = w / h;
  }

  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.Camera) {
    r.setRenderTarget(this.rt);
    r.render(scene, cam);
    const q = this.quad;
    q.material = this.bright;
    this.bright.uniforms.t.value = this.rt.texture;
    r.setRenderTarget(this.a);
    q.render(r);
    q.material = this.blur;
    const dir = this.blur.uniforms.dir.value as THREE.Vector2;
    for (const [src, dst, x, y] of [[this.a, this.b, 1, 0], [this.b, this.a, 0, 1]] as const) {
      this.blur.uniforms.t.value = src.texture;
      dir.set(x / src.width, y / src.height);
      r.setRenderTarget(dst);
      q.render(r);
    }
    q.material = this.final;
    this.final.uniforms.t.value = this.rt.texture;
    this.final.uniforms.bloom.value = this.a.texture;
    r.setRenderTarget(null);
    q.render(r);
  }

  dispose() {
    this.rt.dispose();
    this.a.dispose();
    this.b.dispose();
    this.quad.dispose();
    for (const m of [this.bright, this.blur, this.final]) m.dispose();
  }
}

export interface GfxStats {
  calls: number;
  tris: number;
  /** Ortalama kare aralığı (ms) ve fps, son ~0,5 sn. */
  frameMs: number;
  fps: number;
  width: number;
  height: number;
}

export class Gfx {
  readonly renderer: THREE.WebGLRenderer;
  q: Quality;
  stats: GfxStats = { calls: 0, tris: 0, frameMs: 0, fps: 0, width: 0, height: 0 };
  /** Çizim tamponu boyutu değişince (parçacık boyu vb.). */
  onResize: ((w: number, h: number) => void)[] = [];
  private post: Post | null = null;
  private canPost: boolean;
  private debugEl: HTMLElement | null = null;
  private acc = { n: 0, t: 0, last: 0, shown: 0 };

  constructor(canvas: HTMLCanvasElement, q: Quality, debug: boolean) {
    this.q = q;
    const r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.info.autoReset = false;
    this.renderer = r;
    this.canPost = r.capabilities.isWebGL2 && (r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float'));
    if (debug) {
      const el = document.createElement('div');
      el.style.cssText =
        'position:fixed;left:8px;bottom:8px;z-index:50;padding:4px 8px;border-radius:6px;background:rgba(18,18,20,.72);color:#f4f4f5;font:500 11px/1.35 ui-monospace,Menlo,monospace;pointer-events:none;white-space:pre';
      document.body.append(el);
      this.debugEl = el;
    }
    this.setQuality(q);
  }

  setQuality(q: Quality) {
    this.q = q;
    if (q.post && this.canPost && !this.post) this.post = new Post(1, 1);
    if (!(q.post && this.canPost) && this.post) {
      this.post.dispose();
      this.post = null;
    }
    this.resize();
  }

  get postOn() {
    return !!this.post;
  }

  /** Tuval CSS boyutu (pencere) → iç çözünürlük. */
  resize() {
    const w = innerWidth, h = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, this.q.maxDpr);
    const bh = Math.min(h * dpr, this.q.maxHeight) * this.q.scale;
    const pr = bh / h;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    const bw = Math.round(w * pr), bhh = Math.round(h * pr);
    this.post?.setSize(bw, bhh);
    this.stats.width = bw;
    this.stats.height = bhh;
    for (const f of this.onResize) f(bw, bhh);
  }

  /** Karenin başında: çizim sayaçlarını sıfırla (kürsü dahil bütün çizimler bu kareye sayılır). */
  beginFrame() {
    const r = this.renderer;
    this.stats.calls = r.info.render.calls;
    this.stats.tris = r.info.render.triangles;
    r.info.reset();
    const now = performance.now();
    const a = this.acc;
    if (a.last) {
      a.n++;
      a.t += now - a.last;
    }
    a.last = now;
    if (now - a.shown > 500 && a.n) {
      this.stats.frameMs = a.t / a.n;
      this.stats.fps = 1000 / this.stats.frameMs;
      a.n = a.t = 0;
      a.shown = now;
      if (this.debugEl) {
        const s = this.stats;
        this.debugEl.textContent =
          `${s.fps.toFixed(0)} fps · ${s.frameMs.toFixed(1)} ms\n${s.calls} çizim · ${(s.tris / 1000).toFixed(0)}k üçgen\n` +
          `${s.width}×${s.height} · ${this.q.level}${this.post ? ' · post' : ''}${this.q.shadows ? ' · gölge' : ''}`;
      }
    }
  }

  draw(scene: THREE.Scene, cam: THREE.Camera) {
    if (this.post) this.post.render(this.renderer, scene, cam);
    else this.renderer.render(scene, cam);
  }
}
