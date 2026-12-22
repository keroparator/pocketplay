// Three.js sahnesi: basit şekillerle okul bahçesi, karakterler, atışlar, bölge. Durum tutmaz, Sim'i çizer.
// Takım rengi gövdede ve yerdeki halkada, oyuncunun platform rengi şapkada.
import * as THREE from 'three';
import { fitCamera, type Vec } from '@pocketplay/arena';
import type { GraphicsQuality } from '@pocketplay/sdk';
import type { ArenaMap } from './map';
import type { Fighter, Sim, SimEvent } from './sim';
import { HOP_TIME, TEAMS, ZONE_WARN } from './tuning';

/** Dar açı + eğik bakış: arka sıra küçülmez, gövde (takım rengi) şapkanın altından görünür. */
const FOV = 16;
const PITCH = 47;
/** Üstte skor şeridine ayrılan ekran payı. */
const HUD_TOP = 0.15;
const DROPS = 260;
const SHOTS = 96;

const lambert = (color: string | number) => new THREE.MeshLambertMaterial({ color });
const flat = (color: string | number, opacity = 1) =>
  new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });

const PROP = { canteen: { h: 1.9, color: '#f2d9a0' }, bench: { h: 0.85, color: '#a8703f' }, planter: { h: 0.8, color: '#8d8f96' } };
const WET = new THREE.Color('#0d1016');

const G = {
  body: new THREE.CapsuleGeometry(0.5, 0.45, 4, 16),
  head: new THREE.SphereGeometry(0.32, 14, 10),
  crown: new THREE.CylinderGeometry(0.28, 0.32, 0.28, 16),
  brim: new THREE.CylinderGeometry(0.46, 0.46, 0.07, 20),
  gun: new THREE.BoxGeometry(0.75, 0.2, 0.2),
  ring: new THREE.RingGeometry(0.62, 0.92, 28).rotateX(-Math.PI / 2),
  drop: new THREE.SphereGeometry(1, 8, 6),
};

interface Avatar {
  root: THREE.Group;
  /** Yuvarlanırken dönen kısım. */
  spin: THREE.Group;
  body: THREE.MeshLambertMaterial;
  hat: THREE.MeshLambertMaterial;
  team: THREE.Color;
  hop: number;
  kick: number;
}

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly cam = new THREE.PerspectiveCamera(FOV, 1, 1, 200);
  private world = new THREE.Group();
  private avatars = new Map<Fighter, Avatar>();
  private zone = new THREE.Group();
  private zoneFill = flat('#ffffff', 0.25);
  private zoneEdge = flat('#ffffff');
  private next = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), flat('#ffd23f', 0.9));
  private shots = new THREE.InstancedMesh(G.drop, flat('#7fe0ff'), SHOTS);
  private drops = new THREE.InstancedMesh(G.drop, flat('#a6ebff'), DROPS);
  private drop = Array.from({ length: DROPS }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0 }));
  private dropAt = 0;
  private map: ArenaMap | null = null;
  private t = 0;
  private quality: GraphicsQuality = 'high';

  constructor(canvas: HTMLCanvasElement, quality: GraphicsQuality) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.scene.background = new THREE.Color('#57734f');
    const sun = new THREE.DirectionalLight('#fff4dd', 2.2);
    sun.position.set(-6, 14, 8);
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#9a917f', 1.9), sun, this.world, this.zone, this.next, this.shots, this.drops);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), this.zoneFill);
    const edge = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 48).rotateX(-Math.PI / 2), this.zoneEdge);
    disc.position.y = 0.02;
    edge.position.y = 0.03;
    this.next.position.y = 0.03;
    this.zone.add(disc, edge);
    this.shots.frustumCulled = this.drops.frustumCulled = false;
    this.setQuality(quality);
  }

  setQuality(q: GraphicsQuality) {
    this.quality = q;
    this.resize();
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    // İç çözünürlük yüksekte en fazla 1080p, düşükte 720p.
    const cap = (this.quality === 'low' ? 720 : 1080) / h;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, this.quality === 'low' ? 1 : 1.5, Math.max(cap, 0.5)));
    this.renderer.setSize(w, h, false);
    this.cam.aspect = w / h;
    this.fit();
  }

  /** Bütün arena kadrajda; kamera maç boyunca kıpırdamaz. */
  private fit() {
    if (this.map) {
      const { hw, hd } = this.map.bounds;
      const pts: [number, number, number][] = [];
      for (const x of [-hw, hw]) pts.push([x, 0, hd + 0.3], [x, 1.9, -hd]);
      const p = fitCamera(pts, { fov: FOV, pitch: PITCH, aspect: this.cam.aspect, top: HUD_TOP, bottom: 0.985, side: 0.015 });
      this.cam.position.set(0, p.y, p.z);
      this.cam.lookAt(0, 0, p.lookZ);
    }
    this.cam.updateProjectionMatrix();
    this.cam.updateMatrixWorld();
  }

  setMap(map: ArenaMap) {
    if (this.map === map) return;
    this.map = map;
    this.world.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
    this.world.clear();
    const { hw, hd } = map.bounds;
    const plane = (w: number, d: number, color: string, y: number, x = 0, z = 0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), lambert(color));
      m.position.set(x, y, z);
      this.world.add(m);
    };
    plane(hw * 2, hd * 2, '#cfc4b0', 0);
    // Basket sahası: zemin ve çizgiler.
    plane(hw * 1.1, hd * 1.25, '#8fae8b', 0.005);
    const line = (w: number, d: number, x: number, z: number) => plane(w, d, '#f3f1ea', 0.01, x, z);
    line(0.08, hd * 1.25, 0, 0);
    for (const s of [-1, 1]) {
      line(hw * 1.1, 0.08, 0, s * hd * 0.625);
      line(0.08, hd * 1.25, s * hw * 0.55, 0);
    }
    const box = (w: number, h: number, d: number, color: string, x: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lambert(color));
      m.position.set(x, h / 2, z);
      this.world.add(m);
    };
    // Bahçe duvarı.
    for (const s of [-1, 1]) {
      box(hw * 2 + 0.6, 0.35, 0.3, '#e9e4d8', 0, s * (hd + 0.15));
      box(0.3, 0.35, hd * 2, '#e9e4d8', s * (hw + 0.15), 0);
    }
    for (const w of map.walls) {
      const p = PROP[w.kind];
      if ('r' in w) {
        const pot = new THREE.Mesh(new THREE.CylinderGeometry(w.r, w.r * 0.9, p.h, 20), lambert(p.color));
        pot.position.set(w.x, p.h / 2, w.z);
        const bush = new THREE.Mesh(new THREE.SphereGeometry(w.r * 0.85, 12, 8), lambert('#4f9a4a'));
        bush.position.set(w.x, p.h, w.z);
        bush.scale.y = 0.6;
        this.world.add(pot, bush);
      } else {
        box(w.hw * 2, p.h, w.hd * 2, p.color, w.x, w.z);
        if (w.kind === 'canteen') box(w.hw * 2 + 0.3, 0.12, w.hd * 2 + 0.5, '#c8553d', w.x, w.z + 0.2);
      }
    }
    for (const t of map.taps) {
      const pool = new THREE.Mesh(new THREE.CircleGeometry(0.8, 24).rotateX(-Math.PI / 2), flat('#39b6e8', 0.75));
      pool.position.set(t.x, 0.015, t.z);
      this.world.add(pool);
      box(0.24, 1.1, 0.24, '#dfe5ea', t.x, t.z);
      box(0.6, 0.16, 0.16, '#39b6e8', t.x, t.z);
      this.world.children.at(-1)!.position.y = 1.05;
    }
    this.fit();
  }

  private avatar(f: Fighter): Avatar {
    let a = this.avatars.get(f);
    if (a) return a;
    const team = new THREE.Color(TEAMS[f.side].color);
    const body = lambert(TEAMS[f.side].color);
    const hat = lambert(f.slot.color);
    const root = new THREE.Group();
    const spin = new THREE.Group();
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z = 0) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y - 0.65, z);
      spin.add(o);
    };
    mesh(G.body, body, 0, 0.65);
    mesh(G.head, lambert('#f1c79b'), 0.05, 1.3);
    mesh(G.brim, hat, 0.06, 1.45);
    mesh(G.crown, hat, 0, 1.62);
    mesh(G.gun, lambert('#f7f7f2'), 0.65, 0.8, 0.28);
    spin.position.y = 0.65;
    const ring = new THREE.Mesh(G.ring, flat(TEAMS[f.side].color));
    ring.position.y = 0.04;
    root.add(spin, ring);
    this.scene.add(root);
    a = { root, spin, body, hat, team, hop: 0, kick: 0 };
    this.avatars.set(f, a);
    return a;
  }

  /** Karakterleri at (yeni maç). */
  clear() {
    for (const a of this.avatars.values()) this.scene.remove(a.root);
    this.avatars.clear();
    for (const d of this.drop) d.t = 0;
  }

  /** Karakteri yerinde zıplat (sayımda A'ya basınca: "ben buradayım"). */
  hop(f: Fighter) {
    this.avatar(f).hop = HOP_TIME;
  }

  splash(x: number, y: number, z: number, n: number, power = 3) {
    for (let i = 0; i < n; i++) {
      const d = this.drop[(this.dropAt = (this.dropAt + 1) % DROPS)];
      const a = Math.random() * Math.PI * 2;
      const v = power * (0.4 + Math.random() * 0.6);
      Object.assign(d, { x, y, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 1.5 + Math.random() * power, t: 0.5 });
    }
  }

  event(e: SimEvent) {
    if (e.type === 'splash') this.splash(e.x, 0.8, e.z, 5, 2);
    else if (e.type === 'hit') this.splash(e.f.x, 1, e.f.z, 8);
    else if (e.type === 'kill') this.splash(e.f.x, 1, e.f.z, 34, 6);
    else if (e.type === 'shot') this.avatar(e.f).kick = 0.1;
  }

  /** Dünya noktası → ekran pikseli. */
  screen(p: Vec, y: number): { x: number; y: number } {
    const v = new THREE.Vector3(p.x, y, p.z).project(this.cam);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }

  frame(sim: Sim, dt: number) {
    this.t += dt;
    const live = new Set(sim.fighters);
    for (const [f, a] of this.avatars)
      if (!live.has(f)) {
        this.scene.remove(a.root);
        this.avatars.delete(f);
      }
    for (const f of sim.fighters) {
      const a = this.avatar(f);
      // Dokunulmazken yanıp söner.
      a.root.visible = f.alive && (f.safe <= 0 || Math.floor(this.t * 9) % 3 > 0);
      if (!f.alive) continue;
      a.hop = Math.max(0, a.hop - dt);
      a.kick = Math.max(0, a.kick - dt);
      a.root.position.set(f.x, 0, f.z);
      a.root.rotation.y = -f.face;
      a.spin.position.y = 0.65 + Math.sin((a.hop / HOP_TIME) * Math.PI) * 1.1;
      a.spin.position.x = -a.kick * 1.2;
      a.spin.rotation.z = -f.rolling * 21;
      a.hat.color.set(f.slot.color);
      a.body.color.copy(a.team).lerp(WET, (f.wet / 100) * 0.4);
      // Islanan karakterden su damlar.
      if (f.wet > 5 && Math.random() < f.wet * 0.12 * dt) this.splash(f.x, 0.9, f.z, 1, 0.8);
    }
    const m = new THREE.Matrix4();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < SHOTS; i++) {
      const s = sim.shots[i];
      this.shots.setMatrixAt(i, s ? m.makeScale(0.2, 0.2, 0.2).setPosition(s.x, 0.8, s.z) : zero);
    }
    for (let i = 0; i < DROPS; i++) {
      const d = this.drop[i];
      if (d.t > 0) {
        d.t -= dt;
        d.vy -= 14 * dt;
        d.x += d.vx * dt;
        d.y = Math.max(0.05, d.y + d.vy * dt);
        d.z += d.vz * dt;
      }
      const s = Math.max(0, d.t) * 0.24;
      this.drops.setMatrixAt(i, s ? m.makeScale(s, s, s).setPosition(d.x, d.y, d.z) : zero);
    }
    this.shots.instanceMatrix.needsUpdate = this.drops.instanceMatrix.needsUpdate = true;

    const z = sim.zone;
    this.zone.position.set(z.at.x, 0, z.at.z);
    this.zone.scale.set(z.r, 1, z.r);
    const color = z.contested ? '#ffd23f' : z.owner === null ? '#ffffff' : TEAMS[z.owner].color;
    this.zoneFill.color.set(color);
    this.zoneFill.opacity = z.owner === null && !z.contested ? 0.28 : 0.42;
    this.zoneEdge.color.set(color);
    this.next.visible = !!z.next && Math.floor(this.t * 4) % 4 > 0;
    if (z.next) {
      this.next.position.set(z.next.x, 0.03, z.next.z);
      const k = z.r * (1 + 0.25 * Math.max(0, z.left / ZONE_WARN));
      this.next.scale.set(k, 1, k);
    }
    this.renderer.render(this.scene, this.cam);
  }
}
