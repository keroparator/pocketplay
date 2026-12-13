// Çizim kurulumu: WebGLRenderer, iç çözünürlük, tone mapping, gölge ve ?debug=1
// göstergesi. Kalite (quality.ts) değişince yeniden kurmadan uygulanır.
//
// İç çözünürlük: yükseklik en fazla 1080 px (4K ekranda da; tuval CSS ile büyür), yüksek modda
// ekran yoğunluğu ≤1,5; düşükte ≤1 ve ardından ×0,7.
import * as THREE from 'three';
import type { Quality } from './quality';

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
    this.resize();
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
          `${s.width}×${s.height} · ${this.q.level}${this.q.shadows ? ' · gölge' : ''}`;
      }
    }
  }

  draw(scene: THREE.Scene, cam: THREE.Camera) {
    this.renderer.render(scene, cam);
  }
}
