// Karakter hareketi: joystick yönüne ivmelenen daire, engel ve karakter çarpışması.
import { pushOut, type Bounds, type Vec, type Wall } from './geom';

export interface Body extends Vec {
  vx: number;
  vz: number;
  /** Yarıçap (m). */
  r: number;
}

/** Hızı istenen yöne (uzunluğu 0-1) taşır. `accel` m/s²: büyük değer = anında tepki. */
export function steer(b: Body, want: Vec, speed: number, accel: number, dt: number) {
  const dx = want.x * speed - b.vx;
  const dz = want.z * speed - b.vz;
  const d = Math.hypot(dx, dz);
  const k = d > accel * dt ? (accel * dt) / d : 1;
  b.vx += dx * k;
  b.vz += dz * k;
}

/** Bir adım ilerler; engele ve sınıra girmez (duvar boyunca kayar). */
export function moveBody(b: Body, walls: readonly Wall[], bounds: Bounds, dt: number) {
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  pushOut(b, b.r, walls, bounds);
}

/** Üst üste binen karakterleri yarı yarıya ayırır. */
export function separate(bodies: readonly Body[]) {
  for (let i = 0; i < bodies.length; i++)
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const min = a.r + b.r;
      const d = Math.hypot(dx, dz);
      if (d >= min) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const nz = d > 1e-6 ? dz / d : 0;
      const k = (min - d) / 2;
      a.x -= nx * k;
      a.z -= nz * k;
      b.x += nx * k;
      b.z += nz * k;
    }
}
