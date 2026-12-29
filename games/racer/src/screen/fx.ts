// Parçacıklar (plan #20): toz (kabaran, iki tonlu), damla (su sıçraması), parıltı. Tek Points, sabit
// havuz. Kıvılcımlar ayrı: hıza göre uzayan keskin çizgiler (Sparks, tek örnekli çizim).
// MechFx: drift kıvılcımı, rüzgâr çizgileri, boost patlaması, toz ve su sıçraması (araç durumundan).
import * as THREE from 'three';
import type { Car } from './physics';
import { DRAFT_TIME } from './tuning';
import { EXHAUSTS, REAR_CONTACTS } from './car';

const MAX = 1200;

/** Parçacık biçimi: 0 kabaran toz/duman (sert kenarlı, iki tonlu), 1 damla/kırıntı (sert disk), 2 parıltı (yıldız). */
export type PKind = 0 | 1 | 2;

export class Particles {
  points: THREE.Points;
  /** Keskin kıvılcımlar (hıza göre uzayan ince çizgiler); points'in çocuğu olarak çizilir. */
  sparks = new Sparks();
  /** Yayma oranı çarpanı (kalite). */
  rate = 1;
  private pos = new Float32Array(MAX * 3);
  private vel = new Float32Array(MAX * 3);
  private col = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private life = new Float32Array(MAX);
  private max = new Float32Array(MAX);
  private grow = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private kind = new Float32Array(MAX);
  private drag = new Float32Array(MAX);
  private grav = new Float32Array(MAX);
  private amax = new Float32Array(MAX);
  private next = 0;
  private c = new THREE.Color();
  private mat: THREE.ShaderMaterial;

  constructor(pixelRatio: number) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute('kind', new THREE.BufferAttribute(this.kind, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { scale: { value: 600 * pixelRatio } },
      vertexShader: `
        attribute float size; attribute float alpha; attribute vec3 color; attribute float kind;
        varying vec3 vC; varying float vA; varying float vK;
        uniform float scale;
        void main(){
          vC = color; vA = alpha; vK = kind;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = alpha > 0.0 ? size * scale / -mv.z : 0.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA; varying float vK;
        void main(){
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          vec3 c = vC;
          float a = vA;
          if (vK < 0.5) {
            // Toz: sert kenarlı kabarık top, sağ-alt yarısı bir ton koyu (çizgi film hacmi).
            if (r > 0.5) discard;
            a *= smoothstep(0.5, 0.44, r);
            c *= (d.x + d.y > 0.08) ? 0.82 : 1.0;
          } else if (vK < 1.5) {
            // Damla: sert disk, sol üstte küçük parlak nokta.
            if (r > 0.5) discard;
            if (length(d + vec2(0.16, 0.16)) < 0.12) c = mix(c, vec3(1.0), 0.7);
          } else {
            // Parıltı: dört köşeli yıldız, merkez beyaz.
            float ax = abs(d.x), ay = abs(d.y);
            if (ax + ay > 0.5 || (min(ax, ay) > 0.07 && ax + ay > 0.2)) discard;
            c = mix(c, vec3(1.6), smoothstep(0.18, 0.0, ax + ay));
          }
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.add(this.sparks.mesh);
  }

  /** Çizim tamponu yüksekliğine göre nokta boyu ölçeği (iç çözünürlük değişince). */
  setViewport(bufferHeight: number) {
    this.mat.uniforms.scale.value = bufferHeight * 0.85;
    this.sparks.setViewport(bufferHeight);
  }

  emit(
    x: number, y: number, z: number,
    vx: number, vy: number, vz: number,
    color: number, size: number, life: number,
    o: { grow?: number; drag?: number; grav?: number; alpha?: number; kind?: PKind; hdr?: number } = {},
  ) {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.c.setHex(color).multiplyScalar(o.hdr ?? 1);
    this.col[i * 3] = this.c.r; this.col[i * 3 + 1] = this.c.g; this.col[i * 3 + 2] = this.c.b;
    this.size[i] = size;
    this.life[i] = life;
    this.max[i] = life;
    this.grow[i] = o.grow ?? 1.5;
    this.drag[i] = o.drag ?? 2;
    this.grav[i] = o.grav ?? 0;
    this.amax[i] = o.alpha ?? 0.7;
    this.kind[i] = o.kind ?? 0;
  }

  burst(p: THREE.Vector3, color: number, n: number, speed: number, size: number, life = 0.7, up = 0.5, kind: PKind = 0) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const e = (Math.random() - 0.2) * up;
      const v = speed * (0.35 + Math.random() * 0.65);
      this.emit(p.x, p.y, p.z, Math.cos(a) * v, Math.abs(e) * v + Math.random() * speed * 0.3, Math.sin(a) * v, color, size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.6), { drag: 3, grav: -4, kind, alpha: kind ? 1 : 0.7 });
    }
  }

  /** Keskin kıvılcım patlaması (çarpma, sürtme, patlama). */
  sparkBurst(p: THREE.Vector3, color: number, n: number, speed: number, up = 0.6) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.sparks.emit(p.x, p.y, p.z, Math.cos(a) * v, (0.3 + Math.random()) * up * speed, Math.sin(a) * v, color, 0.25 + Math.random() * 0.25);
    }
  }

  /** Su sıçraması: beyaz ve açık mavi damlalar yukarı, yere düşer; yüzeyde köpük halkası. */
  splash(p: THREE.Vector3, foam = 0xffffff, water = 0x9be3f2) {
    const n = Math.round(34 * this.rate);
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2;
      const v = 2 + Math.random() * 5;
      this.emit(p.x, p.y + 0.2, p.z, Math.cos(a) * v, 6 + Math.random() * 7, Math.sin(a) * v, k % 3 ? foam : water, 0.32 + Math.random() * 0.3, 0.7 + Math.random() * 0.4, { drag: 0.8, grav: -22, kind: 1, alpha: 1, grow: 1 });
    }
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      this.emit(p.x + Math.cos(a) * 1.2, p.y + 0.15, p.z + Math.sin(a) * 1.2, Math.cos(a) * 3, 0.6, Math.sin(a) * 3, foam, 1.1, 0.8, { drag: 3, grow: 2.2, alpha: 0.85 });
    }
  }

  explosion(p: THREE.Vector3) {
    this.burst(p, 0xffd35a, 14, 14, 1.3, 0.45, 1.2);
    this.burst(p, 0xff7a2e, 18, 10, 1.7, 0.7, 1.0);
    this.sparkBurst(p, 0xffc04a, 26, 18, 0.8);
    for (let k = 0; k < 12; k++) {
      this.emit(p.x + (Math.random() - 0.5) * 2, p.y + Math.random(), p.z + (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 4, 2 + Math.random() * 3, (Math.random() - 0.5) * 4, k % 2 ? 0x8a8580 : 0x6e6a66, 2.0, 1.2, { grow: 2, drag: 1.2, alpha: 0.75 });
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
      // Toz önce kabarır (hızlı belirir), sonra söner; damla/parıltı sonda söner.
      const rise = this.kind[i] === 0 ? Math.min(1, (1 - t) * 7) : 1;
      this.alpha[i] = Math.min(1, t * 1.6) * rise * this.amax[i];
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.size.needsUpdate = true;
    g.attributes.alpha.needsUpdate = true;
    g.attributes.color.needsUpdate = true;
    g.attributes.kind.needsUpdate = true;
    this.sparks.update(dt);
  }
}

const SPARKS = 480;

/**
 * Kıvılcım: hız yönünde uzayan ince parlak çizgi (örnekli dörtgen, tek çizim). Uç = konum,
 * kuyruk = konum − hız × k; genişlik görüş uzayında. Toplamalı karışım + HDR renk (bloom'da parlar).
 */
export class Sparks {
  mesh: THREE.Mesh;
  private pos = new Float32Array(SPARKS * 3);
  private vel = new Float32Array(SPARKS * 3);
  private col = new Float32Array(SPARKS * 3);
  private life = new Float32Array(SPARKS);
  private max = new Float32Array(SPARKS);
  private lf = new Float32Array(SPARKS);
  private next = 0;
  private c = new THREE.Color();
  private mat: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0], 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(this.pos, 3));
    g.setAttribute('iVel', new THREE.InstancedBufferAttribute(this.vel, 3));
    g.setAttribute('iCol', new THREE.InstancedBufferAttribute(this.col, 3));
    g.setAttribute('iLife', new THREE.InstancedBufferAttribute(this.lf, 1));
    g.instanceCount = SPARKS;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { px: { value: 1 / 720 } },
      vertexShader: `
        attribute vec3 iPos; attribute vec3 iVel; attribute vec3 iCol; attribute float iLife;
        uniform float px;
        varying vec3 vC; varying float vA; varying float vY;
        void main(){
          vC = iCol; vA = iLife; vY = position.y;
          vec4 head = viewMatrix * vec4(iPos, 1.0);
          vec4 tail = viewMatrix * vec4(iPos - iVel * 0.06, 1.0);
          vec3 dir = head.xyz - tail.xyz;
          if (dot(dir, dir) < 1e-6) dir = vec3(0.0, 1.0, 0.0);
          vec3 side = normalize(cross(normalize(dir), vec3(0.0, 0.0, 1.0)));
          vec4 p = mix(tail, head, position.x);
          // Ekranda en az ~2 px kalınlık (uzakta kaybolmasın), ömrüyle incelir.
          float w = max(0.05, -p.z * px * 2.4) * (0.5 + 0.5 * iLife);
          p.xyz += side * position.y * w * step(0.001, iLife);
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA; varying float vY;
        void main(){
          float edge = 1.0 - vY * vY;
          gl_FragColor = vec4(mix(vC, vec3(1.6), edge * edge * 0.18) * edge, vA);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
  }

  setViewport(bufferHeight: number) {
    this.mat.uniforms.px.value = 1 / Math.max(240, bufferHeight);
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, life: number, hdr = 2.4) {
    const i = this.next;
    this.next = (i + 1) % SPARKS;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.c.setHex(color).multiplyScalar(hdr);
    this.col.set([this.c.r, this.c.g, this.c.b], i * 3);
    this.life[i] = this.max[i] = life;
  }

  update(dt: number) {
    const drag = Math.exp(-1.6 * dt);
    for (let i = 0; i < SPARKS; i++) {
      if (this.life[i] <= 0) {
        this.lf[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const o = i * 3;
      this.vel[o] *= drag;
      this.vel[o + 1] = this.vel[o + 1] * drag - 20 * dt;
      this.vel[o + 2] *= drag;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      this.lf[i] = Math.max(0, this.life[i] / this.max[i]);
    }
    const g = this.mesh.geometry;
    for (const n of ['iPos', 'iVel', 'iCol', 'iLife']) g.attributes[n].needsUpdate = true;
  }
}

// ------------------------------------------------------------------ mekanik efektleri
/** Boost rengi (kırmızı-turuncu; tek kaynak car.ts: alev, iz, pof halkası). Başka kullanan için buradan da verilir. */
export { BOOST_COLOR } from './car';
/** Boost patlamasının sıcak kıvılcımları (alevin orta bandı). */
const BOOST_SPARK = 0xffa62a;
const SPARK_COLOR = 0xff8a2a;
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
  private dark = new THREE.Color();
  private dry = new WeakMap<Car, boolean>();
  private hsl = { h: 0, s: 0, l: 0 };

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
      // Boost başlangıcı: her kaynakta aynı. Halka, parlama ve burun kalkışı car.ts'te (pof); burada
      // egzozlardan sıcak kıvılcımlar.
      if (c.boostSeq !== (this.seen.get(c) ?? 0)) {
        this.seen.set(c, c.boostSeq);
        if (r.visible) {
          for (const e of EXHAUSTS) {
            this.v.set(...e).applyMatrix4(r.matrix);
            P.sparkBurst(this.v, BOOST_SPARK, Math.round(12 * P.rate), 12, 0.7);
          }
        }
      }
      if (!r.visible || c.respawn > 0) continue;
      this.fwd.set(1, 0, 0).applyQuaternion(r.quaternion);
      this.side.set(0, 0, 1).applyQuaternion(r.quaternion);
      const p = r.position;
      // Drift: arka tekerleklerden dolgun lastik dumanı ve kıvılcım, drift bitene kadar.
      if (c.drift && !c.air) {
        const puffs = Math.floor(50 * P.rate * dt + Math.random());
        for (let k = 0; k < puffs; k++) {
          const w = REAR_CONTACTS[k % 2];
          P.emit(
            p.x + this.fwd.x * w[0] + this.side.x * w[2] + (Math.random() - 0.5) * 0.6, p.y + 0.35, p.z + this.fwd.z * w[0] + this.side.z * w[2] + (Math.random() - 0.5) * 0.6,
            (Math.random() - 0.5) * 2.4, 0.6 + Math.random(), (Math.random() - 0.5) * 2.4,
            Math.random() < 0.5 ? 0xf2f2f4 : 0xb4bac6, 0.9 + Math.random() * 0.5, 0.7, { grow: 2.4, drag: 2, alpha: 0.6 },
          );
        }
        const n = Math.floor(55 * P.rate * dt + Math.random());
        for (let k = 0; k < n; k++) {
          const w = REAR_CONTACTS[k % 2];
          const sgn = Math.sign(w[2]);
          const back = 5 + Math.random() * 8;
          const out = (2 + Math.random() * 5) * sgn;
          P.sparks.emit(
            p.x + this.fwd.x * w[0] + this.side.x * w[2], p.y + 0.12, p.z + this.fwd.z * w[0] + this.side.z * w[2],
            -this.fwd.x * back + this.side.x * out + (Math.random() - 0.5) * 2, 3 + Math.random() * 5, -this.fwd.z * back + this.side.z * out + (Math.random() - 0.5) * 2,
            SPARK_COLOR, 0.26 + Math.random() * 0.14, 1.7,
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

  /**
   * Zemin efektleri: yerdeki hızlı araçların arkasından iki tonlu toz, suya
   * girişte sıçrama. waterAt: dünyanın su yüzeyi sorgusu.
   *
   * Toz küçük, kısa ömürlü ve yere yakın. Asfaltta (biyomun toz rengi gri: düşük doygunluk, kar
   * kadar açık değil) toz yok; toprak ve karda hafif toz. Çamur/buz ayrı (drift dumanı `frame`de).
   */
  surface(dt: number, cars: Car[], root: (c: Car) => THREE.Object3D, dust: number, waterAt: (x: number, z: number) => number | null) {
    const P = this.particles;
    const dark = this.dark.setHex(dust).multiplyScalar(0.8).getHex();
    const hsl = this.dark.setHex(dust).getHSL(this.hsl);
    const paved = hsl.s < 0.15 && hsl.l < 0.9;
    for (const c of cars) {
      const r = root(c);
      const p = r.position;
      // Su: yüzeyin üstünden altına geçişte bir kez.
      const wy = waterAt(p.x, p.z);
      const above = wy == null || p.y > wy + 0.2;
      if (wy != null && !above && this.dry.get(c) !== false) P.splash(this.v.set(p.x, wy, p.z));
      this.dry.set(c, above);
      if (c.air || c.respawn > 0 || Math.abs(c.v) < 9 || !r.visible) continue;
      // Çamurda koyu kahve sıçrama, buzda kayarken beyaz kar tozu; ikisi de yoğun.
      const mud = c.ground === 'mud', ice = c.ground === 'ice' && Math.abs(c.beta - c.psi) > 0.12;
      const loose = mud || ice;
      const rate = loose ? 0.9 : paved ? 0 : 0.2;
      if (Math.random() < rate * P.rate * dt * 60) {
        const yaw = Math.atan2(c.pos.z - c.prevPos.z, c.pos.x - c.prevPos.x);
        const col = mud ? (Math.random() < 0.5 ? 0x5a3c22 : 0x7a5634) : ice ? 0xf4fbff : Math.random() < 0.5 ? dust : dark;
        const big = loose;
        P.emit(p.x - Math.cos(yaw) * 1.9 + (Math.random() - 0.5), p.y + 0.18, p.z - Math.sin(yaw) * 1.9 + (Math.random() - 0.5), (Math.random() - 0.5) * 1.6, 0.3 + Math.random() * 0.5, (Math.random() - 0.5) * 1.6, col, big ? 0.7 : 0.45, big ? 0.5 : 0.35, { grow: 1.8, drag: 2, alpha: 0.55 });
      }
    }
  }

  reset() {
    this.streaks = [];
    this.wind.count = 0;
  }
}
