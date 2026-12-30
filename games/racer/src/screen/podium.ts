// Kürsü (plan #5): ilk üç araç 3B kürsüde, kamera etraflarında döner, konfeti; altta herkesin
// sırası ve süresi. Kendi küçük sahnesi var (pistten bağımsız): ağaç/arazi kamerayı kesmez,
// TV'de hafif kalır ve Paket 6 kupa sonunda aynen kullanılır. Arka plan podium-scene.ts'te.
//
//   podium.show(entries, { title: 'Kupa', env, foot })   // entries sıralı ya da place'li
//   podium.setFoot(html)                                 // alt satır (yönetici ipucu, kalan süre)
//   podium.hide()
//
// Çizim: main her karede `podium.active` ise `podium.frame(dt, renderer)` çağırır, pist sahnesini çizmez.
import * as THREE from 'three';
import { carModel } from './car';
import { events, type PodiumEntry } from './events';
import { esc } from './hud';
import { backdrop, groundShadow, tickBackdrop } from './podium-scene';
import type { Env } from './track';
import { FOREST } from './env/biomes';
import { skyDome } from './env/sky';
import { toon } from './env/toon';
import { clamp, fmtTime, lerp, smoothstep } from './util';

export type { PodiumEntry };

export interface PodiumOptions {
  /** Üst başlık (ör. pist adı, "Kupa"). */
  title: string;
  /** Gökyüzü/zemin/ışık renkleri (son pistin ortamı); yoksa nötr. */
  env?: Env;
  /** Alt satır (HTML; çağıran kaçışlar). */
  foot?: string;
}

/** Basamak yükseklikleri (1., 2., 3.) ve yerleri (kameranın ilk bakışına göre 2 solda, 3 sağda). */
const STEPS = [
  { h: 2.3, x: 0 },
  { h: 1.55, x: -4.5 },
  { h: 1.0, x: 4.5 },
];
const BLOCK_W = 4.3;
const BLOCK_D = 4.6;
const STAGE_R = 8.6;
/** Araçlar sırayla (3 → 2 → 1) basamağa iner. */
const DROP_AT = [1.0, 0.6, 0.2];
const DROP_TIME = 0.45;
const CONFETTI = 300;
const CONFETTI_BURST = 120;
const CONFETTI_RAIN = 7;

const ACCENT = '#ff5a36';
/** Ortam verilmezse (ör. pistsiz kupa sonu) ılık orman gökyüzü. */
const NEUTRAL: Env = FOREST;

export class Podium {
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 900);
  active = false;
  entries: PodiumEntry[] = [];
  private t = 0;
  private el: HTMLElement;
  private tagEls: HTMLElement[] = [];
  private footEl!: HTMLElement;
  private show3: { root: THREE.Object3D; top: number; x: number }[] = [];
  private blocks = new THREE.Group();
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private ground: THREE.Mesh;
  private sky: THREE.Mesh | null = null;
  private scenery: THREE.Group | null = null;
  private confetti: Confetti;
  private v = new THREE.Vector3();

  constructor(hudRoot: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'podium hidden';
    hudRoot.append(this.el);

    const s = this.scene;
    this.hemi = new THREE.HemisphereLight();
    this.sun = new THREE.DirectionalLight();
    s.add(this.hemi, this.sun);
    s.fog = new THREE.Fog(0, 42, 180);
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(400, 48).rotateX(-Math.PI / 2), toon());
    s.add(this.ground);
    // Sahne: koyu antrasit disk, kenarında ince mercan halka.
    const stage = new THREE.Mesh(new THREE.CylinderGeometry(STAGE_R, STAGE_R + 0.4, 0.4, 56).translate(0, 0.2, 0), toon({ color: 0x2c2c33 }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(STAGE_R - 0.45, STAGE_R - 0.15, 56).rotateX(-Math.PI / 2).translate(0, 0.41, 0), new THREE.MeshBasicMaterial({ color: ACCENT }));
    s.add(groundShadow(), stage, ring, this.blocks);
    this.confetti = new Confetti(CONFETTI);
    s.add(this.confetti.mesh);
  }

  resize(aspect: number) {
    this.cam.aspect = aspect;
    this.cam.updateProjectionMatrix();
  }

  /** Pist yüklenirken (görünmeyen anda): arka planı kur, gölgelendiricilerini derle; açılışta takılmasın. */
  prepare(env: Env, renderer: THREE.WebGLRenderer) {
    renderer.compile(backdrop(env).root, this.cam, this.scene);
  }

  /** Kürsüyü aç. entries: herkes (sıralı ya da place alanına göre sıralanır). */
  show(list: PodiumEntry[], opt: PodiumOptions) {
    const entries = [...list].sort((a, b) => a.place - b.place);
    this.entries = entries;
    this.active = true;
    this.t = 0;
    const env = { ...NEUTRAL, ...opt.env };
    this.scene.background = new THREE.Color(env.fog);
    this.scene.fog = new THREE.Fog(env.fog, 42, 180);
    if (this.sky) {
      this.scene.remove(this.sky);
      this.sky.geometry.dispose();
      (this.sky.material as THREE.Material).dispose();
    }
    this.sky = skyDome(env, 700);
    this.scene.add(this.sky);
    this.hemi.color.setHex(env.hemiSky);
    this.hemi.groundColor.setHex(env.hemiGround);
    this.hemi.intensity = env.hemiIntensity;
    this.sun.color.setHex(env.sun);
    this.sun.intensity = env.sunIntensity;
    this.sun.position.set(...env.sunDir).multiplyScalar(50);
    const back = backdrop(opt.env);
    if (this.scenery) this.scene.remove(this.scenery);
    this.scene.add((this.scenery = back.root));
    (this.ground.material as THREE.MeshToonMaterial).color.setHex(back.ground);

    // Basamaklar ve araçlar (her açılışta yeniden: renkler değişir).
    this.clearBlocks();
    const top = entries.slice(0, 3);
    this.show3 = top.map((e, i) => {
      const st = STEPS[i];
      const block = new THREE.Mesh(new THREE.BoxGeometry(BLOCK_W, st.h, BLOCK_D).translate(0, st.h / 2 + 0.4, 0), blockMaterials(i + 1, e.color, st.h));
      block.position.x = st.x;
      this.blocks.add(block);
      const car = carModel(e.color);
      // Burun kameraya (+z); yanlardakiler hafif içe dönük.
      car.rotation.y = -Math.PI / 2 + (i === 1 ? 0.35 : i === 2 ? -0.35 : 0);
      car.position.set(st.x, 50, 0);
      this.blocks.add(car);
      return { root: car, top: st.h + 0.4, x: st.x };
    });
    this.confetti.start(top.map((e) => e.color), STEPS.slice(0, top.length));

    // Yazılar: başlık, ilk üçün isim etiketi, altta herkesin sırası ve süresi.
    const cols = entries.length > 4 ? 2 : 1;
    const rows = Math.ceil(entries.length / cols);
    const winner = entries.find((e) => e.place === 1)?.time ?? null;
    const row = (e: PodiumEntry) => {
      const val = e.value ?? (e.time == null ? 'bitiremedi' : e.place === 1 || winner == null ? fmtTime(e.time) : `+${(e.time - winner).toFixed(2)}`);
      const dim = e.value == null && e.time == null;
      return `<div class="pr${e.place <= 3 ? ' top' : ''}"><span class="pl">${e.place}</span><span class="dot" style="background:${e.color}"></span><span class="nm">${esc(e.name)}</span><span class="tm${dim ? ' dnf' : ''}">${esc(val)}</span></div>`;
    };
    this.el.innerHTML = `<h2 class="ptitle">${esc(opt.title)}</h2><div class="ptags"></div><div class="ptable panel" style="--cols:${cols};--rows:${rows}">${entries.map(row).join('')}</div><div class="pfoot"></div>`;
    const tags = this.el.querySelector('.ptags')!;
    this.tagEls = top.map((e, i) => {
      const t = document.createElement('div');
      t.className = `ptag p${i + 1}`;
      t.innerHTML = `<span class="pl">${i + 1}</span><span class="dot" style="background:${e.color}"></span><span>${esc(e.name)}</span>`;
      tags.append(t);
      return t;
    });
    this.footEl = this.el.querySelector('.pfoot')!;
    this.setFoot(opt.foot ?? '');
    this.el.classList.remove('hidden');
    events.emit('podium', { title: opt.title, entries });
  }

  setFoot(html: string) {
    if (this.footEl && this.footEl.innerHTML !== html) this.footEl.innerHTML = html;
  }

  hide() {
    if (!this.active) return;
    this.active = false;
    this.el.classList.add('hidden');
    this.el.innerHTML = '';
    this.tagEls = [];
    this.clearBlocks();
    this.confetti.stop();
  }

  private clearBlocks() {
    for (const o of [...this.blocks.children]) {
      this.blocks.remove(o);
      // Araç modeli: kendi gövde kopyası atılır, paylaşılan tekerlek geometrisi kalır.
      if (o instanceof THREE.Group)
        o.traverse((m) => {
          if (m instanceof THREE.Mesh && !m.geometry.userData.shared) m.geometry.dispose();
        });
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        for (const m of [o.material].flat()) {
          (m as THREE.MeshLambertMaterial).map?.dispose();
          m.dispose();
        }
      }
    }
  }

  /** Bir kare: kamera, iniş, konfeti, etiketler ve çizim. */
  frame(dt: number, renderer: THREE.WebGLRenderer, W: number, H: number) {
    this.t += dt;
    const t = this.t;
    // Kamera: yukarıdan süzülerek yaklaşır, sonra kürsünün önünde yavaşça bir yana bir yana döner
    // (tam tur yerine ±24°: yandan bakışta isim etiketleri üst üste biner).
    const k = smoothstep(0, 2.6, t);
    const a = 0.42 * Math.sin(t * 0.3 - 1.1);
    const R = lerp(36, 23, k);
    const y = lerp(15, 5.4, k);
    this.cam.position.set(Math.sin(a) * R, y, Math.cos(a) * R);
    // Kürsü ekranın üst yarısında kalır, alttaki tabloya yer kalır.
    this.cam.lookAt(0, lerp(1.5, 0.9, k), 0);
    this.cam.updateMatrixWorld();

    // Araçlar sırayla basamağa iner (küçük sekme).
    this.show3.forEach((c, i) => {
      const u = clamp((t - DROP_AT[i]) / DROP_TIME, 0, 1);
      const fall = (1 - u) * (1 - u) * 7;
      const bounce = u >= 1 ? Math.max(0, Math.sin((t - DROP_AT[i] - DROP_TIME) * 14) * 0.25 * Math.exp(-(t - DROP_AT[i] - DROP_TIME) * 6)) : 0;
      c.root.position.set(c.x, c.top + fall + bounce, 0);
      c.root.visible = t >= DROP_AT[i];
    });
    this.confetti.update(dt, t);
    tickBackdrop(t);

    // İsim etiketleri araçların üstünde. Uzun isimler birbirine binmesin: yandakiler ortayı geçmez
    // (dışa kayar), birincinin etiketi yandakine değiyorsa onun üstüne çıkar.
    const at = this.show3.slice(0, this.tagEls.length).map((c, i) => {
      this.v.set(c.x, c.top + 3.2, 0).project(this.cam);
      const el = this.tagEls[i];
      return { x: (this.v.x * 0.5 + 0.5) * W, y: (-this.v.y * 0.5 + 0.5) * H, w: el.offsetWidth, h: el.offsetHeight };
    });
    const gap = W * 0.006;
    const [first, ...sides] = at;
    for (const s of sides) {
      const out = (s.w + gap) / 2;
      s.x = s.x < first.x ? Math.min(s.x, first.x - out) : Math.max(s.x, first.x + out);
    }
    for (const s of sides) if (Math.abs(s.x - first.x) < (s.w + first.w) / 2 + gap) first.y = Math.min(first.y, s.y - s.h - gap);
    at.forEach((p, i) => {
      const el = this.tagEls[i];
      el.style.opacity = t >= DROP_AT[i] + DROP_TIME * 0.6 ? '1' : '0';
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
    });
    renderer.render(this.scene, this.cam);
  }
}

/** Basamak yüzü: koyu zemin, üstte oyuncu rengi şerit, ortada sıra rakamı (1 mercan). */
function blockMaterials(place: number, color: string, h: number) {
  const W = 430, Hh = Math.round(h * 100);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = Hh;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2a2a30';
  g.fillRect(0, 0, W, Hh);
  g.fillStyle = color;
  g.fillRect(0, 0, W, 16);
  g.fillStyle = place === 1 ? ACCENT : '#f4f4f5';
  const fs = Math.min(Hh * 0.72, 150);
  g.font = `800 ${fs}px Lexend, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(place), W / 2, 8 + (Hh - 8) / 2 + fs * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  // Rakam her açıdan okunsun: doku hafif kendi ışığıyla.
  const side = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.45 });
  const top = new THREE.MeshLambertMaterial({ color: 0x34343c });
  // BoxGeometry yüz sırası: +x, -x, +y, -y, +z, -z.
  return [side, side, top, top, side, side];
}

// ------------------------------------------------------------------ konfeti
/**
 * Konfeti: küçük renkli kâğıtlar (InstancedMesh, tek çizim). Önce basamaklardan yukarı patlama,
 * sonra birkaç saniye yukarıdan yağmur; yere/basamağa düşen kâğıt orada yatar.
 */
class Confetti {
  mesh: THREE.InstancedMesh;
  private p = new Float32Array(CONFETTI * 3);
  private vel = new Float32Array(CONFETTI * 3);
  private rot = new Float32Array(CONFETTI * 3);
  private spin = new Float32Array(CONFETTI * 3);
  private at = new Float32Array(CONFETTI);
  private rest = new Uint8Array(CONFETTI);
  private steps: { h: number; x: number }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private pos = new THREE.Vector3();
  private sc = new THREE.Vector3(1, 1, 1);
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(n: number) {
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.3, 0.18), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), n);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  start(colors: string[], steps: { h: number; x: number }[]) {
    this.steps = steps;
    const pal = [...colors, ACCENT, '#ffc933', '#f4f4f5', '#4cc3ff'];
    const col = new THREE.Color();
    for (let i = 0; i < CONFETTI; i++) {
      col.set(pal[i % pal.length]);
      this.mesh.setColorAt(i, col);
      this.rest[i] = 0;
      for (let k = 0; k < 3; k++) {
        this.rot[i * 3 + k] = Math.random() * Math.PI * 2;
        this.spin[i * 3 + k] = (Math.random() - 0.5) * 14;
      }
      if (i < CONFETTI_BURST) {
        // Patlama: kazananın inişinde basamakların üstünden yukarı ve dışa.
        const s = steps[i % Math.max(1, steps.length)] ?? { h: 1, x: 0 };
        const a = Math.random() * Math.PI * 2;
        const sp = 2 + Math.random() * 4;
        this.at[i] = DROP_AT[0] + DROP_TIME + Math.random() * 0.15;
        this.p.set([s.x + (Math.random() - 0.5) * 3, s.h + 1, (Math.random() - 0.5) * 3], i * 3);
        this.vel.set([Math.cos(a) * sp, 9 + Math.random() * 7, Math.sin(a) * sp], i * 3);
      } else {
        // Yağmur: yukarıdan, sahnenin üstüne.
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * (STAGE_R + 2);
        this.at[i] = DROP_AT[0] + Math.random() * CONFETTI_RAIN;
        this.p.set([Math.cos(a) * r, 13 + Math.random() * 4, Math.sin(a) * r], i * 3);
        this.vel.set([0, -1.5, 0], i * 3);
      }
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.mesh.visible = true;
  }

  stop() {
    this.mesh.visible = false;
  }

  private floor(x: number, z: number) {
    if (Math.abs(z) < BLOCK_D / 2) for (const s of this.steps) if (Math.abs(x - s.x) < BLOCK_W / 2) return s.h + 0.42;
    return Math.hypot(x, z) < STAGE_R ? 0.42 : 0.02;
  }

  update(dt: number, t: number) {
    if (!this.mesh.visible) return;
    const drag = Math.exp(-3.2 * dt);
    for (let i = 0; i < CONFETTI; i++) {
      if (t < this.at[i]) {
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      const o = i * 3;
      if (!this.rest[i]) {
        // Hafif kâğıt: güçlü sürüklenme (son hız ~1,7 m/s), yanlara salınım.
        this.vel[o] *= drag;
        this.vel[o + 1] = (this.vel[o + 1] - 6 * dt) * drag;
        this.vel[o + 2] *= drag;
        const sway = Math.sin(t * 3 + i) * 0.9;
        this.p[o] += (this.vel[o] + sway) * dt;
        this.p[o + 1] += this.vel[o + 1] * dt;
        this.p[o + 2] += (this.vel[o + 2] + Math.cos(t * 2.6 + i * 1.7) * 0.6) * dt;
        for (let k = 0; k < 3; k++) this.rot[o + k] += this.spin[o + k] * dt;
        const f = this.floor(this.p[o], this.p[o + 2]);
        if (this.vel[o + 1] < 0 && this.p[o + 1] <= f) {
          this.p[o + 1] = f;
          this.rest[i] = 1;
          this.rot[o] = -Math.PI / 2;
          this.rot[o + 2] = 0;
        }
      }
      this.e.set(this.rot[o], this.rot[o + 1], this.rot[o + 2]);
      this.q.setFromEuler(this.e);
      this.m.compose(this.pos.set(this.p[o], this.p[o + 1], this.p[o + 2]), this.q, this.sc);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
