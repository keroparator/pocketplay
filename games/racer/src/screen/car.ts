// Düşük poli buggy modeli: oyuncu renginde gövde, roll-bar kafes, kask, dönen büyük tekerlekler,
// süspansiyon sallanması, blob gölge, kalkan balonu ve turbo alevi.
import * as THREE from 'three';
import type { Car } from './physics';
import { merge, tint } from './props';
import type { Track } from './track';
import { clamp } from './util';

let shadowTex: THREE.Texture | null = null;
function blobTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 31);
  grd.addColorStop(0, 'rgba(0,0,0,0.75)');
  grd.addColorStop(0.6, 'rgba(0,0,0,0.45)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

const wheelGeo = (() => {
  const tire = tint(new THREE.CylinderGeometry(0.52, 0.52, 0.46, 10).rotateX(Math.PI / 2), '#1f1f23');
  const hub = tint(new THREE.CylinderGeometry(0.24, 0.24, 0.5, 6).rotateX(Math.PI / 2), '#d8d8dc');
  return merge([tire, hub]);
})();
const vcMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

function bodyGeo(color: string) {
  const c = new THREE.Color(color);
  const dark = c.clone().multiplyScalar(0.62);
  const parts: THREE.BufferGeometry[] = [];
  // Taban ve yan paneller.
  parts.push(tint(new THREE.BoxGeometry(2.7, 0.32, 1.45).translate(0, 0.62, 0), '#2a2a30'));
  parts.push(tint(new THREE.BoxGeometry(2.1, 0.42, 1.6).translate(-0.1, 0.92, 0), c));
  // Burun (eğimli kaput).
  const nose = new THREE.BoxGeometry(0.9, 0.42, 1.4);
  const p = nose.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) if (p.getX(i) > 0 && p.getY(i) > 0) p.setY(i, p.getY(i) - 0.22);
  parts.push(tint(nose.translate(1.25, 0.92, 0), c));
  parts.push(tint(new THREE.BoxGeometry(0.18, 0.3, 1.7).translate(1.72, 0.72, 0), '#2a2a30'));
  // Motor ve egzoz.
  parts.push(tint(new THREE.BoxGeometry(0.7, 0.55, 1.0).translate(-1.05, 1.25, 0), dark));
  parts.push(tint(new THREE.CylinderGeometry(0.12, 0.12, 0.5, 6).rotateZ(Math.PI / 2).translate(-1.5, 1.2, 0.3), '#9a9aa2'));
  // Koltuk ve sürücü.
  parts.push(tint(new THREE.BoxGeometry(0.6, 0.6, 0.7).translate(-0.3, 1.35, 0), '#26262c'));
  parts.push(tint(new THREE.IcosahedronGeometry(0.36, 1).translate(-0.15, 1.95, 0), '#f4f4f5'));
  parts.push(tint(new THREE.BoxGeometry(0.12, 0.16, 0.5).translate(0.13, 1.97, 0), '#1c1c20'));
  // Roll-bar kafes.
  const bar = '#3a3a42';
  for (const z of [-0.62, 0.62]) {
    parts.push(tint(new THREE.CylinderGeometry(0.06, 0.06, 1.15, 5).translate(-0.7, 1.65, z), bar));
    parts.push(tint(new THREE.CylinderGeometry(0.06, 0.06, 1.25, 5).rotateZ(-0.75).translate(0.25, 1.6, z), bar));
    parts.push(tint(new THREE.CylinderGeometry(0.06, 0.06, 0.9, 5).rotateZ(Math.PI / 2).translate(-0.25, 2.22, z), bar));
  }
  parts.push(tint(new THREE.CylinderGeometry(0.06, 0.06, 1.3, 5).rotateX(Math.PI / 2).translate(-0.7, 2.22, 0), bar));
  // Spoiler bayrağı.
  parts.push(tint(new THREE.BoxGeometry(0.5, 0.08, 1.5).translate(-1.45, 1.7, 0), c));
  parts.push(tint(new THREE.BoxGeometry(0.08, 0.35, 0.08).translate(-1.4, 1.5, 0.5), '#2a2a30'));
  parts.push(tint(new THREE.BoxGeometry(0.08, 0.35, 0.08).translate(-1.4, 1.5, -0.5), '#2a2a30'));
  return merge(parts);
}

const WHEELS: [number, number][] = [
  [1.05, 0.95],
  [1.05, -0.95],
  [-1.0, 0.98],
  [-1.0, -0.98],
];

/** Hareketsiz araç modeli (kürsü için): gövde + tekerlekler, burun +x yönünde, tekerlekler yerde. */
export function carModel(color: string) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(bodyGeo(color), vcMat));
  for (const [x, z] of WHEELS) {
    const w = new THREE.Mesh(wheelGeo, vcMat);
    w.position.set(x, 0.52, z);
    g.add(w);
  }
  return g;
}

export class CarView {
  root = new THREE.Group();
  body = new THREE.Group();
  wheels: THREE.Mesh[] = [];
  shadow: THREE.Mesh;
  shield: THREE.Mesh;
  flame: THREE.Mesh;
  private spin = 0;
  private susp = 0;
  private suspV = 0;
  private lastV = 0;
  private lastVy = 0;

  constructor(public car: Car, private track: Track) {
    this.body.add(new THREE.Mesh(bodyGeo(car.color), vcMat));
    for (const [x, z] of WHEELS) {
      const w = new THREE.Mesh(wheelGeo, vcMat);
      w.position.set(x, 0.52, z);
      w.rotation.order = 'YXZ';
      this.root.add(w);
      this.wheels.push(w);
    }
    this.root.add(this.body);
    this.shield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(2.1, 1),
      new THREE.MeshBasicMaterial({ color: 0x66e0ff, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.shield.position.y = 1.1;
    this.shield.scale.set(1.15, 0.8, 0.9);
    this.root.add(this.shield);
    this.flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.28, 1.4, 7).rotateZ(Math.PI / 2).translate(-0.7, 0, 0),
      new THREE.MeshBasicMaterial({ color: 0x7ff3ff, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    this.flame.position.set(-1.6, 1.2, 0.3);
    this.body.add(this.flame);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 2.6).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.8 }),
    );
    this.shadow.renderOrder = 1;
  }

  /** İniş: süspansiyonu çök. */
  bump(v: number) {
    this.suspV -= v;
  }

  update(alpha: number, dt: number, time: number) {
    const c = this.car;
    const visible = !(c.respawn > 0 && !c.falling) && !(c.ghost > 0 && Math.floor(time * 12) % 2 === 0);
    this.root.visible = visible;
    this.root.position.lerpVectors(c.prevPos, c.pos, alpha);
    this.root.quaternion.slerpQuaternions(c.prevQuat, c.quat, alpha);

    // Süspansiyon: ivme ve dikey hız değişimine tepki, kritik altı sönümlü yay.
    const acc = (c.v - this.lastV) / Math.max(dt, 1e-3);
    this.lastV = c.v;
    if (!c.air && this.lastVy - c.vy > 2) this.suspV -= (this.lastVy - c.vy) * 0.02;
    this.lastVy = c.vy;
    const k = 140, damp = 9;
    this.suspV += (-k * this.susp - damp * this.suspV) * dt;
    this.susp = clamp(this.susp + this.suspV * dt, -0.35, 0.3);
    const rough = c.air ? 0 : Math.sin(time * 37 + c.s) * 0.012 * Math.min(1, Math.abs(c.v) / 20);
    this.body.position.y = this.susp + rough;
    this.body.rotation.z = clamp(acc * 0.003, -0.06, 0.06);
    this.body.rotation.x = clamp(-c.steer * Math.abs(c.v) * 0.0025, -0.07, 0.07);

    this.spin += (c.v * dt) / 0.52;
    this.wheels.forEach((w, i) => {
      w.rotation.z = -this.spin;
      w.rotation.y = i < 2 ? -c.steer * 0.45 : 0;
      w.position.y = 0.52 + (c.air ? -0.12 : Math.min(0, this.susp) * 0.5);
    });

    this.shield.visible = c.shield > 0;
    if (c.shield > 0) {
      const m = this.shield.material as THREE.MeshBasicMaterial;
      m.opacity = (0.2 + Math.sin(time * 14) * 0.06) * Math.min(1, c.shield / 0.5);
      this.shield.rotation.y = time * 2;
    }
    this.flame.visible = c.turbo > 0;
    if (c.turbo > 0) this.flame.scale.set(0.8 + Math.random() * 0.5, 1, 1);

    // Blob gölge: aracın altındaki yola, yükseldikçe küçülür ve solar.
    const sh = this.shadow;
    const ground = this.track.roadY(c.s, c.d);
    const hgt = this.root.position.y - ground;
    sh.visible = visible && hgt < 12 && hgt > -1;
    if (sh.visible) {
      sh.position.set(this.root.position.x, ground + 0.12, this.root.position.z);
      const e = new THREE.Euler().setFromQuaternion(this.root.quaternion, 'YXZ');
      sh.rotation.set(0, e.y, 0);
      const f = clamp(1 - hgt / 12, 0.25, 1);
      sh.scale.setScalar(0.6 + f * 0.4);
      (sh.material as THREE.MeshBasicMaterial).opacity = 0.75 * f;
    }
  }
}
