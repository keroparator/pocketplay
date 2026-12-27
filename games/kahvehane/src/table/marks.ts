// Çuhanın üstündeki işaretler: sırası gelen koltuğun yeri ve çarpma efekti (halka + toz).
import * as THREE from 'three';
import { roundRect } from './geo';
import { placeYaw, seatSpot, type Place } from './layout';
import { clamp01, ease, lerp } from './tween';
import { COLORS as C, IMPACT, LAYOUT as L, TIME } from './tuning';
import type { CaptureKind } from '../pisti/types';

const flat = (color: string, opacity: number) => new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity, depthWrite: false });

/** Sıra işareti: elin altında oyuncu renginde dolu yer ve krem kenar; yavaşça soluk alır. */
export class TurnMark {
  readonly group = new THREE.Group();
  private fill = flat('#ffffff', 0);
  private edge = flat(C.turnEdge, 0);
  private level = 0;
  private on = false;
  private t = 0;

  constructor() {
    const w = 3.9;
    const d = 2.12;
    const rim = roundRect(new THREE.Shape(), w + 0.24, d + 0.24, 0.52);
    rim.holes.push(roundRect(new THREE.Path(), w, d, 0.42));
    const add = (s: THREE.Shape, m: THREE.Material, y: number) => {
      const mesh = new THREE.Mesh(new THREE.ShapeGeometry(s, 5).rotateX(-Math.PI / 2), m);
      mesh.position.y = L.feltY + y;
      this.group.add(mesh);
    };
    add(roundRect(new THREE.Shape(), w, d, 0.42), this.fill, 0.014);
    add(rim, this.edge, 0.016);
    this.group.visible = false;
  }

  set(seat: { place: Place; color: string } | null) {
    this.on = !!seat;
    if (!seat) return;
    const s = seatSpot(seat.place, 0, L.fanInset);
    this.group.position.set(s.x, 0, s.z);
    this.group.rotation.y = placeYaw(seat.place);
    this.fill.color.set(seat.color);
    this.level = this.t = 0;
  }

  update(dt: number) {
    this.t += dt;
    this.level = clamp01(this.level + ((this.on ? 1 : -1) * dt) / TIME.turnFade);
    this.group.visible = this.level > 0;
    const breath = 0.5 + 0.5 * Math.cos((this.t / TIME.turnPulse) * Math.PI * 2);
    this.fill.opacity = this.level * (0.82 + 0.18 * breath);
    this.edge.opacity = this.level * (0.75 + 0.25 * breath);
  }
}

const DUST = 24;

/** Çarpma: çuhada açılan halka ve kenarlara sıçrayan küçük toz topları. */
export class ImpactFx {
  readonly group = new THREE.Group();
  private ringMat = flat(C.cream, 0);
  private ring = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), this.ringMat);
  private dust = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: C.cream, emissive: C.cream, emissiveIntensity: 0.45 }), DUST);
  private bits = Array.from({ length: DUST }, () => ({ a: 0, v: 0, up: 0, size: 0 }));
  private t = 99;
  private radius = 0;
  private count = 0;

  constructor() {
    this.dust.frustumCulled = false;
    this.ring.position.y = L.feltY + 0.03;
    this.group.add(this.ring, this.dust);
    this.update(0);
  }

  /** `x`: çarpılan kartların ortası. */
  hit(kind: 'play' | CaptureKind, x: number) {
    this.radius = IMPACT.ring[kind];
    this.count = IMPACT.dust[kind];
    if (!this.radius) return;
    this.group.position.x = x;
    this.t = 0;
    this.bits.forEach((b, i) => {
      b.a = ((i + Math.random() * 0.6) / Math.max(1, this.count)) * Math.PI * 2;
      b.v = IMPACT.dustSpeed * (0.6 + Math.random() * 0.5);
      b.up = 1.2 + Math.random() * 1.8;
      b.size = IMPACT.dustSize * (0.6 + Math.random() * 0.8);
    });
  }

  clear() {
    this.t = 99;
  }

  update(dt: number) {
    this.t += dt;
    const k = clamp01(this.t / IMPACT.ringTime);
    this.ring.visible = k < 1;
    this.ring.scale.setScalar(lerp(IMPACT.start, this.radius, ease.out(k)));
    this.ringMat.opacity = 0.85 * (1 - k);
    const d = clamp01(this.t / IMPACT.dustTime);
    this.dust.visible = d < 1 && this.count > 0;
    if (!this.dust.visible) return;
    this.dust.count = this.count;
    for (let i = 0; i < this.count; i++) {
      const b = this.bits[i];
      // Kartın kenarından başlar, yavaşlayarak açılır.
      const r = IMPACT.start + b.v * IMPACT.dustTime * 0.5 * ease.out(d);
      const s = b.size * (1 - d) * Math.min(1, d * 12);
      M.makeScale(s, s, s).setPosition(Math.cos(b.a) * r, L.feltY + 0.1 + b.up * Math.sin(Math.PI * d) * 0.5, Math.sin(b.a) * r);
      this.dust.setMatrixAt(i, M);
    }
    this.dust.instanceMatrix.needsUpdate = true;
  }
}
const M = new THREE.Matrix4();
