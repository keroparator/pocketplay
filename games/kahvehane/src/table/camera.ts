// Kamera: üç hazır çekim (menü, masa, sayım), aralarında yumuşak geçiş, karta yaklaşma ve sarsıntı.
import * as THREE from 'three';
import { fitCamera } from '@pocketplay/arena';
import { seatSpot, type Place } from './layout';
import { Glide, ease, lerp } from './tween';
import { CAMERA as C, LAYOUT as L } from './tuning';

export type Shot = 'menu' | 'table' | 'score';

interface Frame {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  /** Görüntünün sağa kayması (ekran eninin oranı). */
  shift: number;
}
const frame = (): Frame => ({ pos: new THREE.Vector3(), look: new THREE.Vector3(), shift: 0 });
const rad = THREE.MathUtils.degToRad;

export class CameraRig {
  readonly cam = new THREE.PerspectiveCamera(C.fov, 16 / 9, 6, 120);
  private shots: Record<Shot, Frame> = { menu: frame(), table: frame(), score: frame() };
  private shot: Shot | null = null;
  private from = frame();
  private base = frame();
  private blend = new Glide(1);
  /** Yaklaşma payı ve hedefi (yerdeki kartlar). */
  private push = new Glide(0);
  private focus = new THREE.Vector3(0, L.feltY, 0);
  private drift = new Glide(0);
  private driftT = 0;
  private quake = 0;
  private quakeT = C.shake.time;
  private look = new THREE.Vector3();
  private w = 1;
  private h = 1;

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    const aspect = w / h;
    this.cam.aspect = aspect;
    const hw = L.feltW / 2 + L.rim;
    const hd = L.feltD / 2 + L.rim;
    const y = L.feltY;
    for (const k of ['table', 'score'] as const) {
      const p = fitCamera([[-hw, y, -hd], [-hw, y, hd]], { fov: C.fov, aspect, ...C[k] });
      this.shots[k].pos.set(0, p.y, p.z);
      this.shots[k].look.set(0, 0, p.lookZ);
    }
    const m = C.menu;
    // Dar ekranda oda eninden sığsın diye uzaklaşır.
    const d = m.distance * Math.max(1, 16 / 9 / aspect);
    const f = this.shots.menu;
    f.look.set(...m.look);
    f.pos.setFromSphericalCoords(d, rad(90 - m.pitch), rad(m.yaw)).add(f.look);
    f.shift = m.shift;
  }

  setShot(s: Shot) {
    if (s === this.shot) return;
    this.from.pos.copy(this.base.pos);
    this.from.look.copy(this.base.look);
    this.from.shift = this.base.shift;
    const first = !this.shot;
    this.shot = s;
    this.blend.value = 0;
    this.blend.go(1, first ? 0 : C.blend);
    this.drift.go(s === 'table' ? 0 : 1, first ? 0 : C.blend);
  }

  /** Karta yaklaş. `x`: bakılan kartların ortası. */
  pushTo(amount: number, dur: number, x = 0) {
    this.focus.x = x;
    this.push.go(amount, dur, ease.inOut);
  }
  /** Masa çekimine dön. */
  pushBack() {
    this.push.go(0, C.pushOut, ease.inOut);
  }
  shake(amount: number) {
    this.quake = amount;
    this.quakeT = 0;
  }
  reset() {
    this.push.go(0, 0.3);
    this.quakeT = C.shake.time;
  }

  update(dt: number) {
    if (!this.shot) this.setShot('table');
    this.blend.update(dt);
    this.push.update(dt);
    this.drift.update(dt);
    this.driftT += dt;
    this.quakeT += dt;
    const to = this.shots[this.shot!];
    const k = this.blend.value;
    const b = this.base;
    b.pos.lerpVectors(this.from.pos, to.pos, k);
    b.look.lerpVectors(this.from.look, to.look, k);
    b.shift = lerp(this.from.shift, to.shift, k);

    const p = this.push.value;
    this.cam.position.lerpVectors(b.pos, this.focus, p);
    this.look.lerpVectors(b.look, this.focus, Math.min(1, p * C.aim));
    // Menü ve sayımda bakış noktasının çevresinde yavaş salınım.
    const a = rad(C.drift.angle) * this.drift.value * Math.sin((this.driftT / C.drift.period) * Math.PI * 2);
    this.cam.position.sub(this.look).applyAxisAngle(this.cam.up, a).add(this.look);
    const s = Math.max(0, 1 - this.quakeT / C.shake.time) ** 2 * this.quake;
    if (s > 0) {
      const y = Math.cos(this.quakeT * 62) * s;
      const x = Math.sin(this.quakeT * 47) * s * 0.5;
      this.cam.position.y += y;
      this.look.y += y;
      this.cam.position.x += x;
      this.look.x += x;
    }
    this.cam.lookAt(this.look);
    this.cam.setViewOffset(this.w, this.h, -b.shift * this.w, 0, this.w, this.h);
  }

  /** İsim kutularının yeri: masa çekimine göre hesaplanır, kamera yaklaşınca kıpırdamaz. */
  anchors(out: { x: number; y: number }[]) {
    const cam = new THREE.PerspectiveCamera(C.fov, this.cam.aspect, 1, 200);
    cam.position.copy(this.shots.table.pos);
    cam.lookAt(this.shots.table.look);
    cam.updateMatrixWorld();
    const v = new THREE.Vector3();
    for (const place of [0, 1, 2, 3] as Place[]) {
      const off = L.rim + (place === 0 ? L.anchorFront : place === 2 ? L.anchorBack : L.anchorSide);
      const s = seatSpot(place, 0, -off);
      v.set(s.x, L.feltY, s.z).project(cam);
      out[place].x = ((v.x + 1) / 2) * this.w;
      out[place].y = ((1 - v.y) / 2) * this.h;
    }
  }
}
