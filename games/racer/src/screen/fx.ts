// Parçacıklar: toz, patlama, kıvılcım, iniş halkası. Tek Points nesnesi, sabit havuz.
// MechFx: drift kıvılcımı, rüzgâr çizgileri ve boost patlaması (araç durumundan okunur).
import * as THREE from 'three';
import type { Car } from './physics';
import { DRAFT_TIME, DRIFT_CHARGE } from './tuning';

const MAX = 1200;

export class Particles {
  points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private max = new Float32Array(MAX);
  private grow = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private drag = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private amax = new Float32Array(MAX);
  private next = 0;
  private c = new THREE.Color();

  constructor(pixelRatio: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 600 * pixelRatio } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color;
        varying vec3 vC; varying float vA;
        uniform float scale;
        void main(){
          vC = color; vA = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = alpha > 0.0 ? size * scale / -mv.z : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA;
        void main(){
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d);
          if (r > 0.25) discard;
          gl_FragColor = vec4(vC, vA * smoothstep(0.25, 0.12, r));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
  }

  emit(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    color: number, size: number, life: number,
    o: { grow?: number; drag?: number; grav?: number; alpha?: number } = {},
  ) {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.c.setHex(color);
    this.col[i * 3] = this.c.r; this.col[i * 3 + 1] = this.c.g; this.col[i * 3 + 2] = this.c.b;
    this.size[i] = size;
    this.life[i] = life;
    this.max[i] = life;
    this.grow[i] = o.grow ?? 1.5;
    this.drag[i] = o.drag ?? 2;
    this.grav[i] = o.grav ?? 0;
    this.amax[i] = o.alpha ?? 0.7;
  }

  burst(p: THREE.Vector3, color: number, n: number, speed: number, size: number, life = 0.7, up = 0.5) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const e = (Math.random() - 0.2) * up;
      const v = speed * (0.35 + Math.random() * 0.65);
      this.emit(p.x, p.y, p.z, Math.cos(a) * v, Math.abs(e) * v + Math.random() * speed * 0.3, Math.sin(a) * v, color, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.6), { drag: 3, grav: -4 });
    }
  }

  explosion(p: THREE.Vector3) {
    this.burst(p, 0xffd35a, 18, 14, 1.3, 0.45, 1.2);
    this.burst(p, 0xff7a2e, 22, 10, 1.7, 0.7, 1.0);
    for (let k = 0; k < 12; k++) {
      this.emit(p.x + (Math.random() - 0.5) * 2, p.y + Math.random(), p.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4, 0x8a8580, 2.0, 1.2, { grow: 2, drag: 1.2, alpha: 0.6 });
    }
  }

  update(dt: number) {
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const t = Math.max(0, this.life[i] / this.max[i]);
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i * 3] *= k;
      this.vel[i * 3 + 1] *= k;
      this.vel[i * 3 + 1] += this.grav[i] * dt;
      this.vel[i * 3 + 2] *= k;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] *= 1 + (this.grow[i] - 1) * dt;
      this.alpha[i] = Math.min(1, t * 1.6) * this.amax[i];
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.size.needsUpdate = true;
    g.attributes.alpha.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ mekanik efektleri
/** Boost rengi: alev (car.ts), boost patlaması ve dolmuş drift kıvılcımı aynı renk ("şimdi bırakırsam boost"). */
export const BOOST_COLOR = 0x7ff3ff;
const SPARK_COLOR = 0xffa34d;
const WIND_MAX = 96;
const WIND_LIFE = 0.32;

interface Streak {
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  len: number;
}

export class MechFx {
  /** Rüzgâr çizgileri: ince uzun kutular (TV'den okunsun diye 1 px çizgi değil). */
  wind: THREE.InstancedMesh;
  private streaks: Streak[] = [];
  private seen = new WeakMap<Car, number>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private side = new THREE.Vector3();

  constructor(private particles: Particles) {
    this.wind = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 0.15, 0.15),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false, fog: false }),
      WIND_MAX,
    );
    this.wind.frustumCulled = false;
    this.wind.count = 0;
  }

  /** root: aracın çizimdeki (ara değerli) kökü. */
  update(dt: number, cars: Car[], root: (c: Car) => THREE.Object3D) {
    const P = this.particles;
    for (const c of cars) {
      const r = root(c);
      // Boost başlangıcı: her kaynakta aynı patlama.
      if (c.boostSeq !== (this.seen.get(c) ?? 0)) {
        this.seen.set(c, c.boostSeq);
        if (r.visible) P.burst(r.position, BOOST_COLOR, 14, 8, 0.8);
      }
      if (!r.visible || c.respawn > 0) continue;
      this.fwd.set(1, 0, 0).applyQuaternion(r.quaternion);
      this.side.set(0, 0, 1).applyQuaternion(r.quaternion);
      const p = r.position;
      // Drift kıvılcımı: arka tekerleklerden; DRIFT_CHARGE dolunca büyük, yoğun ve boost renginde (tek eşik).
      if (c.drift && !c.air) {
        const ready = c.driftT >= DRIFT_CHARGE;
        const n = Math.floor((ready ? 110 : 24) * dt + Math.random());
        for (let k = 0; k < n; k++) {
          const sgn = k % 2 ? 1 : -1;
          const back = 3 + Math.random() * 4;
          const out = (1 + Math.random() * 3) * sgn;
          P.emit(
            p.x - this.fwd.x * 1.1 + this.side.x * 0.98 * sgn, p.y + 0.25, p.z - this.fwd.z * 1.1 + this.side.z * 0.98 * sgn,
            -this.fwd.x * back + this.side.x * out, 2 + Math.random() * 3, -this.fwd.z * back + this.side.z * out,
            ready ? BOOST_COLOR : SPARK_COLOR, ready ? 0.42 : 0.26, ready ? 0.34 : 0.22,
            { grow: 0.4, drag: 2.5, grav: -14, alpha: 1 },
          );
        }
      }
      // Rüzgâr çizgileri: tünel doldukça sıklaşır ve uzar.
      if (c.draftT > 0.05) {
        const f = Math.min(1, c.draftT / DRAFT_TIME);
        const n = Math.floor((14 + 50 * f) * dt + Math.random());
        const yaw = Math.atan2(this.fwd.z, this.fwd.x);
        const sp = Math.abs(c.v) * 0.45;
        for (let k = 0; k < n; k++) {
          if (this.streaks.length >= WIND_MAX) this.streaks.shift();
          const lat = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random() * 0.9);
          const ahead = -1 + Math.random() * 4;
          this.streaks.push({
            life: WIND_LIFE,
            x: p.x + this.fwd.x * ahead + this.side.x * lat,
            y: p.y + 0.5 + Math.random() * 1.6,
            z: p.z + this.fwd.z * ahead + this.side.z * lat,
            vx: this.fwd.x * sp,
            vz: this.fwd.z * sp,
            yaw,
            len: 1.6 + Math.random() * 1.8 + f * 1.2,
          });
        }
      }
    }
    // Çizgiler araçla aynı yönde ama daha yavaş gider: araca göre geriye akar.
    let i = 0;
    for (const s of this.streaks) {
      s.life -= dt;
      if (s.life <= 0) continue;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      const k = Math.sin((s.life / WIND_LIFE) * Math.PI); // doğup söner
      this.e.set(0, -s.yaw, 0);
      this.q.setFromEuler(this.e);
      this.sc.set(s.len * (0.5 + 0.5 * k), Math.max(0.01, k), Math.max(0.01, k));
      this.m.compose(this.v.set(s.x, s.y, s.z), this.q, this.sc);
      this.wind.setMatrixAt(i++, this.m);
    }
    this.streaks = this.streaks.filter((s) => s.life > 0);
    this.wind.count = i;
    this.wind.instanceMatrix.needsUpdate = true;
  }

  reset() {
    this.streaks = [];
    this.wind.count = 0;
  }
}
