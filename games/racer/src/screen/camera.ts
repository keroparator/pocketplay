// Yarış kamerası. Herkes tek ekrana baktığı için grup kamerası:
// - hedef: öndekilere ağırlık veren grup merkezi (pist üzerinde, ilerleme mesafesiyle ağırlıklı ortalama)
// - yön: o noktanın ilerisindeki pist teğetlerinin ortalaması (virajda kamera önden döner)
// - mesafe: herkesin kadraja sığması için gereken en küçük uzaklık (yatay/dikey görüş açısından hesaplanır)
// Tüm değerler kritik sönümlü yaylarla izlenir; arazi kamerayı yukarı iter (asla içine girmez).
import * as THREE from 'three';
import type { IntroShot } from './events';
import type { Car } from './physics';
import type { World } from './world';
import { clamp, lerp, smoothstep, Spring } from './util';

export type CamMode = 'orbit' | 'intro' | 'group' | 'solo';

/**
 * Açılış turu (plan #4): genel çekim → atlama üstünden alçak geçiş → araç tanıtımı (isimlerle) →
 * grid (yarış kamerasına süzülür). Süreler eski planın 2,0/1,8/1,7/1,0 önerisine yakın; tanıtım
 * 8 araç okunabilsin diye biraz uzun.
 */
export const INTRO_SHOTS: readonly { shot: IntroShot; dur: number }[] = [
  { shot: 'overview', dur: 1.9 },
  { shot: 'feature', dur: 1.7 },
  { shot: 'cars', dur: 2.2 },
  { shot: 'grid', dur: 1.0 },
];
export const INTRO_TIME = INTRO_SHOTS.reduce((a, b) => a + b.dur, 0);

/** Açılış turunun t anındaki çekimi ve çekim içindeki ilerleme (0..1). */
export function introShotAt(t: number) {
  let t0 = 0;
  for (let i = 0; i < INTRO_SHOTS.length; i++) {
    const d = INTRO_SHOTS[i].dur;
    if (t < t0 + d || i === INTRO_SHOTS.length - 1) return { index: i, shot: INTRO_SHOTS[i].shot, u: clamp((t - t0) / d, 0, 1) };
    t0 += d;
  }
  return { index: 0, shot: INTRO_SHOTS[0].shot, u: 0 };
}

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

    // ---- grup / tek oyuncu hedefi (giriş sırasında da hesaplanır ki geçiş yumuşak olsun)
    let focus = subjects.filter((x) => x.car.finished == null && x.car.respawn <= 0);
    if (!focus.length) focus = subjects.filter((x) => x.car.respawn <= 0);
    if (!focus.length) focus = subjects;
    // Tek araçta açılış turu da tek oyuncu pozuna süzülür (sayımda kamera kıpırdamasın).
    const solo = mode === 'solo' || subjects.length === 1;

    if (solo && focus.length) {
      const c = focus[0].car;
      const P = focus[0].pos;
      // Düşerken/yeniden konurken kamera yerinde kalır (çukura girmez).
      const hold = c.respawn > 0;
      const cp = track.path(c.br);
      const yaw = hold ? this.yaw.x : cp.heading(c.s) + (c.v >= 0 ? c.beta : c.psi);
      const yy = stepA(this.yaw, yaw);
      const fx = Math.cos(yy), fz = Math.sin(yy);
      const lx = hold ? this.lx.x : step(this.lx, P.x + fx * 4);
      const lz = hold ? this.lz.x : step(this.lz, P.z + fz * 4);
      const ly = hold ? this.ly.x : step(this.ly, Math.max(P.y, cp.at(c.s).y) + 1.4);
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
    let cut = false;
    if (mode === 'intro') {
      const { index, u } = introShotAt(introT);
      cut = index !== this.introIdx;
      this.introIdx = index;
      if (index < 3) fov = this.introPose(index, u, subjects, pos, look);
      else {
        // Grid: tanıtımın son karesinden yarış kamerasına (sayımda sabit duracak poz) süzül.
        const f2 = this.introPose(2, 1, subjects, this.ip, this.il);
        const k = smoothstep(0, 1, u);
        pos.lerpVectors(this.ip, pos, k);
        look.lerpVectors(this.il, look, k);
        fov = lerp(f2, fov, k);
      }
    } else this.introIdx = -1;
    this.applyPose(pos, look, dt, fov, cut || snap);
  }

  private introIdx = -1;
  private ip = new THREE.Vector3();
  private il = new THREE.Vector3();

  /** Açılış çekimi i'nin u anındaki pozu; FOV döner. */
  private introPose(i: number, u: number, subjects: CamSubject[], pos: THREE.Vector3, look: THREE.Vector3) {
    const track = this.world!.track;
    if (i === 0) {
      // Genel çekim: pistin tamamı, yüksekten yavaş dönüş.
      const b = track.bounds;
      const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2, cy = (b.minY + b.maxY) / 2;
      const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
      const p0 = track.at(0);
      const a = Math.atan2(p0.z - cz, p0.x - cx) + 0.5 + lerp(-0.14, 0.14, u);
      const R = span * lerp(0.62, 0.55, u);
      pos.set(cx + Math.cos(a) * R, cy + span * 0.46, cz + Math.sin(a) * R);
      look.set(cx, cy - span * 0.05, cz);
      return 52;
    }
    if (i === 1) {
      const g = track.gaps[0];
      if (g) {
        // Atlama: boşluğun yarığının içinden alçak yan çekim (yarıkta ağaç yok), bakış rampadan
        // karşı kıyıya kayar; kamera hafifçe yaklaşır.
        const m = track.at((g.s0 + g.s1) / 2);
        const sx = -m.tz, sz = m.tx;
        const off = lerp(34, 24, u), along = lerp(-6, 4, u);
        pos.set(m.x + sx * off + m.tx * along, m.base + lerp(10, 6.5, u), m.z + sz * off + m.tz * along);
        const q = track.at(lerp(g.rampS - 6, g.s1 + 8, u));
        look.set(q.x, q.base + 1.2, q.z);
        return 50;
      }
      // Atlama yoksa rampa ya da köprü: yolun üstünden alçak geçiş.
      const [s0, s1] = featureSpan(track);
      const s = lerp(s0, s1, u);
      const p = track.at(s);
      const h = Math.max(p.y, p.base);
      pos.set(p.x + p.tz * track.hw * 0.35, h + 8.5, p.z - p.tx * track.hw * 0.35);
      const q = track.at(s + 24);
      look.set(q.x, Math.max(q.y, q.base) - 1, q.z);
      return 58;
    }
    // Araç tanıtımı: gridin yanından, arkadan öne doğru alçak kaydırma; isimler okunur.
    let back = 0, front = -Infinity;
    for (const f of subjects) {
      back = Math.min(back, f.car.dist);
      front = Math.max(front, f.car.dist);
    }
    if (!Number.isFinite(front)) front = 0;
    const s = lerp(back - 3, front + 1, smoothstep(0, 1, u) * 0.85 + u * 0.15);
    const p = track.at(s);
    const side = track.hw + 3.5;
    pos.set(p.x - p.tz * side - p.tx * 4, p.y + 5.2, p.z + p.tx * side - p.tz * 4);
    const q = track.at(s + 3);
    look.set(q.x, q.y + 0.6, q.z);
    return 46;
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

/** Atlama boşluğu olmayan pistte öne çıkan yer (s aralığı): rampa > köprü. */
function featureSpan(track: World['track']): [number, number] {
  const r = track.ramps[0];
  if (r) return [r.s0 - 30, r.s1 + 20];
  const b = track.bridges[0];
  if (b) return [b.s0 - 30, b.s1 + 10];
  return [track.L * 0.3, track.L * 0.3 + 50];
}
