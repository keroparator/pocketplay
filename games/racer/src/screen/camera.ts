// Yarış kamerası. Herkes tek ekrana baktığı için grup kamerası:
// - hedef: öndekilere ağırlık veren grup merkezi (pist üzerinde, ilerleme mesafesiyle ağırlıklı ortalama)
// - yön: o noktanın ilerisindeki pist teğetlerinin ortalaması (virajda kamera önden döner)
// - mesafe: herkesin kadraja sığması için gereken en küçük uzaklık (yatay/dikey görüş açısından hesaplanır)
// Tüm değerler kritik sönümlü yaylarla izlenir; arazi kamerayı yukarı iter (asla içine girmez).
import * as THREE from 'three';
import type { Car } from './physics';
import type { World } from './world';
import { clamp, lerp, smoothstep, Spring } from './util';

export type CamMode = 'orbit' | 'intro' | 'group' | 'solo' | 'results';
export const INTRO_TIME = 2.8;

export interface CamSubject {
  car: Car;
  /** Çizilen (ara değerli) konum. */
  pos: THREE.Vector3;
}

const D_MIN = 13;
const D_MAX = 70;

export class RaceCamera {
  cam: THREE.PerspectiveCamera;
  world: World | null = null;
  private yaw = new Spring(0, 2.4);
  private dist = new Spring(20, 1.5);
  private pitch = new Spring(0.42, 1.5);
  private lx = new Spring(0, 4);
  private ly = new Spring(0, 2.6);
  private lz = new Spring(0, 4);
  private fov = new Spring(56, 2);
  private lift = new Spring(0, 5);
  private trauma = 0;
  /** Grup kamerasının baktığı ilerleme değeri (yakalama kuralı için). */
  centerDist = 0;
  private snapNext = true;
  private groupPos = new THREE.Vector3();
  private groupLook = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private proj = new THREE.Vector3();

  constructor(aspect: number) {
    this.cam = new THREE.PerspectiveCamera(56, aspect, 0.5, 2400);
  }

  setWorld(w: World) {
    this.world = w;
    this.snapNext = true;
  }

  snap() {
    this.snapNext = true;
  }

  shake(amount: number) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Kamera görüş alanı dışında mı (kenar payıyla)? */
  offscreen(p: THREE.Vector3, margin = 1.06) {
    this.proj.copy(p).project(this.cam);
    return this.proj.z > 1 || Math.abs(this.proj.x) > margin || Math.abs(this.proj.y) > margin;
  }

  /** Test: sabit kamera (konum, bakış). */
  debugPose: [THREE.Vector3, THREE.Vector3] | null = null;

  update(dt: number, time: number, mode: CamMode, subjects: CamSubject[], introT = 0) {
    const w = this.world;
    if (!w) return;
    if (this.debugPose) {
      this.cam.position.copy(this.debugPose[0]);
      this.cam.lookAt(this.debugPose[1]);
      this.cam.updateMatrixWorld();
      return;
    }
    const track = w.track;
    const cam = this.cam;
    const snap = this.snapNext;
    this.snapNext = false;
    const step = (s: Spring, v: number) => (snap ? (s.snap(v), v) : s.step(v, dt));
    const stepA = (s: Spring, v: number) => (snap ? (s.snap(v), v) : s.stepAngle(v, dt));

    if (mode === 'orbit') {
      // Seçim ekranı: pistin üstünde yavaş uçuş.
      const s = time * 14;
      const p = track.at(s);
      const sideX = -p.tz, sideZ = p.tx;
      const pos = this.tmp.set(p.x - sideX * 14 - p.tx * 10, p.y + 24, p.z - sideZ * 14 - p.tz * 10);
      const ahead = track.world(s + 55, 0, this.tmp2);
      this.applyPose(pos, ahead, dt, 58, snap);
      return;
    }
    if (mode === 'results') {
      const c0 = track.at(0);
      const a = time * 0.12;
      const pos = this.tmp.set(c0.x + Math.cos(a) * 42, c0.y + 20, c0.z + Math.sin(a) * 42);
      this.applyPose(pos, this.tmp2.set(c0.x, c0.y + 2, c0.z), dt, 54, snap);
      return;
    }

    // ---- grup / tek oyuncu hedefi (giriş sırasında da hesaplanır ki geçiş yumuşak olsun)
    let focus = subjects.filter((x) => x.car.finished == null && x.car.respawn <= 0);
    if (!focus.length) focus = subjects.filter((x) => x.car.respawn <= 0);
    if (!focus.length) focus = subjects;
    const solo = mode === 'solo' || (subjects.length === 1 && mode !== 'intro');

    if (solo && focus.length) {
      const c = focus[0].car;
      const P = focus[0].pos;
      // Düşerken/yeniden konurken kamera yerinde kalır (çukura girmez).
      const hold = c.respawn > 0;
      const yaw = hold ? this.yaw.x : track.heading(c.s) + (c.v >= 0 ? c.beta : c.psi);
      const yy = stepA(this.yaw, yaw);
      const fx = Math.cos(yy), fz = Math.sin(yy);
      const lx = hold ? this.lx.x : step(this.lx, P.x + fx * 4);
      const lz = hold ? this.lz.x : step(this.lz, P.z + fz * 4);
      const ly = hold ? this.ly.x : step(this.ly, Math.max(P.y, track.at(c.s).y) + 1.4);
      const D = step(this.dist, 10 + Math.abs(c.v) * 0.06);
      const ph = step(this.pitch, 0.36);
      this.groupLook.set(lx, ly, lz);
      this.groupPos.set(lx - fx * D * Math.cos(ph), ly + D * Math.sin(ph), lz - fz * D * Math.cos(ph));
    } else if (focus.length) {
      let lead = -Infinity;
      for (const f of focus) lead = Math.max(lead, f.car.dist);
      let sw = 0, sd = 0, sl = 0, sv = 0;
      for (const f of focus) {
        const wgt = 0.7 + Math.exp(-(lead - f.car.dist) / 45);
        sw += wgt;
        sd += f.car.dist * wgt;
        sl += f.car.d * wgt;
        sv += Math.abs(f.car.v) / focus.length;
      }
      const cS = sd / sw;
      this.centerDist = cS;
      const cD = (sl / sw) * 0.5;
      // Yön: ilerideki teğetlerin ortalaması.
      let tx = 0, tz = 0;
      for (let o = 2; o <= 38; o += 6) {
        const p = track.at(cS + o);
        const wgt = 1.2 - o / 50;
        tx += p.tx * wgt;
        tz += p.tz * wgt;
      }
      const yaw = stepA(this.yaw, Math.atan2(tz, tx));
      const fx = Math.cos(yaw), fz = Math.sin(yaw);
      const L = track.world(cS + 5, cD, this.tmp2);
      const lx = step(this.lx, L.x), lz = step(this.lz, L.z);
      const ly = step(this.ly, L.y + 1.2);
      // Gerekli uzaklık.
      const ph = this.pitch.x;
      const vf = THREE.MathUtils.degToRad(this.fov.x) / 2;
      const hTan = Math.tan(vf) * cam.aspect * 0.8;
      const back = 1 / Math.max(0.2, Math.cos(ph) - Math.sin(ph) / Math.tan(ph + vf * 0.72));
      let need = D_MIN;
      for (const f of focus) {
        const dx = f.pos.x - lx, dz = f.pos.z - lz;
        const fwd = dx * fx + dz * fz;
        const r = Math.abs(-dx * fz + dz * fx) + 2.5;
        need = Math.max(need, (r / hTan - fwd) / Math.cos(ph), (-fwd + 3) * back);
      }
      need = clamp(need, D_MIN, D_MAX);
      // Uzaklaşma çabuk, yakınlaşma yavaş (göz yormasın).
      this.dist.omega = need > this.dist.x ? 2.2 : 0.9;
      const D = step(this.dist, need);
      const phT = lerp(0.4, 0.56, smoothstep(D_MIN, D_MAX, D));
      const ph2 = step(this.pitch, phT);
      this.groupLook.set(lx, ly, lz);
      this.groupPos.set(lx - fx * D * Math.cos(ph2), ly + D * Math.sin(ph2), lz - fz * D * Math.cos(ph2));
      this.fov.step(56 + 7 * smoothstep(14, 32, sv), dt);
    }

    let fov = this.fov.x;
    const pos = this.tmp.copy(this.groupPos);
    const look = this.tmp2.copy(this.groupLook);
    if (mode === 'intro') {
      // Sinematik giriş: pistin ilerisinden yüksekten başlayıp gruba doğru süzülür.
      const t = clamp(introT / INTRO_TIME, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      const s = lerp(260, 10, e);
      const p = track.at(s);
      const sx = -p.tz, sz = p.tx;
      const side = lerp(34, 6, e);
      const ip = new THREE.Vector3(p.x + sx * side, p.y + lerp(60, 12, e), p.z + sz * side);
      const il = track.world(s - lerp(70, 22, e), 0, new THREE.Vector3());
      const k = smoothstep(0.72, 1, t);
      pos.lerpVectors(ip, pos, k);
      look.lerpVectors(il, look, k);
      fov = lerp(50, fov, k);
    }
    this.applyPose(pos, look, dt, fov, false);
  }

  private applyPose(pos: THREE.Vector3, look: THREE.Vector3, dt: number, fov: number, snap: boolean) {
    const w = this.world!;
    // Arazi: kamera ve görüş çizgisinin ortası arazinin üstünde kalsın.
    let need = 0;
    for (const t of [0, 0.25, 0.5]) {
      const x = lerp(pos.x, look.x, t), z = lerp(pos.z, look.z, t);
      const y = lerp(pos.y, look.y, t);
      const g = w.groundAt(x, z) + (t === 0 ? 2.8 : 1.5);
      need = Math.max(need, g - y);
    }
    const lift = snap ? (this.lift.snap(need), need) : this.lift.step(need, dt);
    pos.y += Math.max(0, lift, need - 0.5);

    // Sarsıntı.
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const sh = this.trauma * this.trauma;
    const t = performance.now() / 1000;
    if (sh > 0) {
      pos.x += Math.sin(t * 47.3) * sh * 0.9;
      pos.y += Math.sin(t * 53.1 + 1) * sh * 0.7;
      pos.z += Math.sin(t * 41.7 + 2) * sh * 0.9;
    }
    this.cam.position.copy(pos);
    this.cam.lookAt(look);
    if (sh > 0) this.cam.rotateZ(Math.sin(t * 31) * sh * 0.04);
    if (Math.abs(this.cam.fov - fov) > 0.01) {
      this.cam.fov = fov;
      this.cam.updateProjectionMatrix();
    }
    this.cam.updateMatrixWorld();
  }
}
