// Araç fiziği pist koordinatlarında: s (pist boyunca), d (sağa sapma), psi (pist teğetine göre burun açısı),
// beta (hız yönü; psi'den geride kalınca kayma/drift olur). Dikeyde y ve vy: rampada havalanma, balistik uçuş.
import * as THREE from 'three';
import type { ItemKind } from '../protocol';
import { F_BOOST, F_GAP, F_RAMP, type Track } from './track';
import { angDiff, clamp } from './util';

export const STEP = 1 / 120;
export const LAPS = 3;
export const MAX_SPEED = 27;
export const TURBO_SPEED = 37;
export const ACCEL = 13;
export const BRAKE = 30;
export const REVERSE = 8;
export const GRAVITY = 26;
export const TURN = 2.15;
export const CAR_R = 1.2;
export const STUN_TIME = 1.2;
export const SHIELD_TIME = 3;
export const TURBO_TIME = 2;
export const RESPAWN_TIME = 1.5;

export interface Car {
  id: string;
  name: string;
  color: string;
  bot: boolean;
  /** Durum */
  s: number;
  d: number;
  psi: number;
  beta: number;
  v: number;
  y: number;
  vy: number;
  air: boolean;
  airT: number;
  /** Toplam ilerleme (tur sayımı için; başlangıç çizgisinin gerisi negatif). */
  dist: number;
  finished: number | null;
  place: number;
  steer: number;
  /** Girdi */
  inS: number;
  inB: boolean;
  inAt: number;
  item: ItemKind | null;
  shield: number;
  turbo: number;
  /** Etkin eşyanın toplam süresi (activeT oranı için). */
  activeMax: number;
  stun: number;
  spin: number;
  respawn: number;
  respawnS: number;
  /** Gruba geri getirmede kesin ilerleme değeri (yoksa s farkından hesaplanır). */
  respawnDist: number | null;
  falling: boolean;
  ghost: number;
  offT: number;
  /** Çizim için: dünya konumu/yönü (önceki ve şimdiki adım). */
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  quat: THREE.Quaternion;
  prevQuat: THREE.Quaternion;
  up: THREE.Vector3;
  pitch: number;
  /** Bot */
  skill: number;
  lane: number;
  itemT: number;
  /** Son tur bildirimi gönderildi mi. */
  lastLap: boolean;
  /** Bir önceki adımda kenara sürtündü mü (kıvılcım için). */
  scrape: number;
}

export function createCar(p: { id: string; name: string; color: string }, bot: boolean): Car {
  return {
    id: p.id, name: p.name, color: p.color, bot,
    s: 0, d: 0, psi: 0, beta: 0, v: 0, y: 0, vy: 0, air: false, airT: 0,
    dist: 0, finished: null, place: 1, steer: 0,
    inS: 0, inB: false, inAt: 0,
    item: null, shield: 0, turbo: 0, activeMax: 1, stun: 0, spin: 0,
    respawn: 0, respawnS: 0, respawnDist: null, falling: false, ghost: 0, offT: 0,
    pos: new THREE.Vector3(), prevPos: new THREE.Vector3(), quat: new THREE.Quaternion(), prevQuat: new THREE.Quaternion(),
    up: new THREE.Vector3(0, 1, 0), pitch: 0,
    skill: 1, lane: 0, itemT: 0, lastLap: false, scrape: 0,
  };
}

export type PhysEvent =
  | { type: 'land'; car: Car; impact: number }
  | { type: 'fall'; car: Car }
  | { type: 'boost'; car: Car }
  | { type: 'scrape'; car: Car };

/** İki s arasındaki en kısa işaretli fark (b - a). */
export function sDelta(track: Track, a: number, b: number) {
  let x = (b - a) % track.L;
  if (x > track.L / 2) x -= track.L;
  if (x < -track.L / 2) x += track.L;
  return x;
}

/** Aracı pistin (s, d) noktasına koyar; ilerleme sayacını kısa yoldan kaydırır. */
export function placeCar(track: Track, c: Car, s: number, d: number, v: number) {
  c.dist += sDelta(track, c.s, s);
  c.s = track.wrap(s);
  c.d = d;
  c.psi = 0;
  c.beta = 0;
  c.v = v;
  c.y = track.roadY(c.s, d);
  c.vy = 0;
  c.air = false;
  c.airT = 0;
  c.falling = false;
  c.stun = 0;
  c.spin = 0;
  syncPose(track, c, true);
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();

/** Dünya konumu ve yönelimi (çizim/kamera için). */
export function syncPose(track: Track, c: Car, snap = false) {
  c.prevPos.copy(c.pos);
  c.prevQuat.copy(c.quat);
  const p = track.at(c.s);
  c.pos.set(p.x - p.tz * c.d, c.y, p.z + p.tx * c.d);
  // Yol düzlemi: teğet (eğimli) ve yanal (yatışlı).
  const yaw = Math.atan2(p.tz, p.tx) + c.psi + c.spin;
  const slope = p.flags & F_GAP ? 0 : clamp(p.slope, -0.6, 0.6);
  const groundPitch = Math.atan(slope) * Math.cos(c.psi);
  if (!c.air) c.pitch = groundPitch;
  else c.pitch += (clamp(Math.atan2(c.vy, Math.max(8, Math.abs(c.v))) * 0.6, -0.5, 0.45) - c.pitch) * 0.04;
  const fwd = _a.set(Math.cos(yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.sin(yaw) * Math.cos(c.pitch));
  // Yukarı vektörü: yerde yol normaline, havada dünya yukarısına yumuşakça.
  const bank = c.air ? 0 : p.bank;
  const right = _b.set(-p.tz, bank, p.tx).normalize();
  const n = _c.crossVectors(right, _a.set(p.tx, slope, p.tz)).normalize();
  if (c.air) n.set(0, 1, 0);
  c.up.lerp(n, snap ? 1 : 0.25).normalize();
  fwd.set(Math.cos(yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.sin(yaw) * Math.cos(c.pitch));
  const z = _b.crossVectors(fwd, c.up).normalize();
  const upO = _c.crossVectors(z, fwd).normalize();
  _m.makeBasis(fwd, upO, z);
  c.quat.setFromRotationMatrix(_m);
  if (snap) {
    c.prevPos.copy(c.pos);
    c.prevQuat.copy(c.quat);
  }
}

export interface StepOpts {
  racing: boolean;
  emit: (e: PhysEvent) => void;
}

export function stepCar(track: Track, c: Car, dt: number, o: StepOpts) {
  c.ghost = Math.max(0, c.ghost - dt);
  c.scrape = Math.max(0, c.scrape - dt);
  if (c.respawn > 0) {
    c.respawn -= dt;
    if (c.falling) {
      c.vy -= GRAVITY * dt;
      c.y += c.vy * dt;
      c.s = track.wrap(c.s + c.v * 0.3 * dt);
    }
    if (c.respawn <= 0) {
      placeCar(track, c, c.respawnS, 0, 14);
      if (c.respawnDist != null) c.dist = c.respawnDist;
      c.respawnDist = null;
      c.ghost = 1.5;
      c.respawn = 0;
    } else syncPose(track, c);
    return;
  }
  c.shield = Math.max(0, c.shield - dt);
  c.turbo = Math.max(0, c.turbo - dt);
  const p = track.at(c.s);
  const k = p.k, flags = p.flags;
  if (flags & F_BOOST && !c.air && c.turbo < 0.9) {
    c.turbo = Math.max(c.turbo, 1);
    c.activeMax = 1;
    o.emit({ type: 'boost', car: c });
  }

  let steerIn = 0, brake = false;
  if (c.stun > 0) {
    c.stun -= dt;
    c.spin += dt * 10 * Math.max(0.25, c.stun / STUN_TIME);
    if (c.stun <= 0) c.spin = 0;
  } else if (o.racing) {
    steerIn = c.inS;
    brake = c.inB;
  }
  // Dijital direksiyon yumuşatılır (kumanda -1/0/1 yollar).
  const rate = steerIn === 0 ? 9 : 6.5;
  c.steer += clamp(steerIn - c.steer, -rate * dt, rate * dt);

  // Hız hedefi.
  let vmax = MAX_SPEED * c.skill;
  if (c.turbo > 0) vmax = TURBO_SPEED;
  if (Math.abs(c.d) > track.hw + 0.3) vmax *= 0.82;
  if (c.finished != null) vmax = 16;
  if (!o.racing) vmax = 0;

  if (!c.air) {
    if (brake) {
      if (c.v > 0.5) c.v -= BRAKE * dt;
      else c.v = Math.max(-REVERSE, c.v - 12 * dt);
    } else if (c.v < vmax) {
      const a = c.turbo > 0 ? ACCEL * 2.2 : ACCEL * (1 - 0.55 * clamp(c.v / vmax, 0, 1));
      c.v = Math.min(vmax, c.v + a * dt);
    } else c.v = Math.max(vmax, c.v - 14 * dt);
    // Yokuşta hafif yavaşlama, inişte hızlanma.
    c.v -= GRAVITY * p.slope * 0.3 * dt;
  } else c.v *= 1 - 0.05 * dt;

  // Dönüş.
  const sp = Math.abs(c.v);
  let omega = c.steer * TURN * Math.min(1, sp / 7) * (1 - 0.33 * Math.min(1, sp / MAX_SPEED)) * Math.sign(c.v || 1);
  let grip = 9;
  if (c.air) {
    omega *= 0.4;
    grip = 0;
  } else if (brake && Math.abs(c.steer) > 0.3 && c.v > 14) {
    // Fren + direksiyon = drift: daha keskin döner, arka kayar.
    omega *= 1.45;
    grip = 2.6;
  }
  if (c.stun > 0) omega = 0;
  c.psi += omega * dt;
  c.psi = clamp(c.psi, -2.6, 2.6);
  if (grip > 0) {
    c.beta += angDiff(c.beta, c.psi) * (1 - Math.exp(-grip * dt));
    const slip = Math.abs(angDiff(c.beta, c.psi));
    c.v -= Math.sign(c.v) * slip * Math.abs(c.v) * 0.7 * dt;
  }

  // Hareket (pist koordinatında).
  const denom = Math.max(0.35, 1 - k * c.d);
  const ds = (c.v * Math.cos(c.beta) * dt) / denom;
  const dd = c.v * Math.sin(c.beta) * dt;
  const prevS = c.s;
  c.s = track.wrap(c.s + ds);
  c.dist += ds;
  c.d += dd;
  c.psi -= k * ds;
  c.beta -= k * ds;

  // Bariyer.
  const lim = track.wallD - 0.95;
  if (Math.abs(c.d) > lim) {
    const sg = Math.sign(c.d);
    c.d = sg * lim;
    const out = Math.sin(c.beta) * Math.sign(c.v || 1) * sg;
    if (out > 0) {
      c.v *= 1 - 0.45 * Math.min(1, out);
      c.beta *= 0.25;
      c.psi *= 0.6;
      if (out > 0.15 && c.scrape <= 0 && Math.abs(c.v) > 8) {
        c.scrape = 0.25;
        o.emit({ type: 'scrape', car: c });
      }
    }
  }

  // Dikey.
  const ry = track.roadY(c.s, c.d);
  if (!c.air) {
    const vyRoad = (ry - c.y) / dt;
    if (vyRoad < c.vy - GRAVITY * dt * 1.5) {
      c.air = true;
      c.airT = 0;
      c.vy -= GRAVITY * dt;
      c.y += c.vy * dt;
    } else {
      c.y = ry;
      c.vy = clamp(vyRoad, -30, 25);
    }
  } else {
    c.airT += dt;
    c.vy -= GRAVITY * dt;
    c.y += c.vy * dt;
    if (c.y <= ry) {
      if (ry - c.y > 1.3) {
        // Karşı yarın duvarına çarptı: geri sek, düşmeye devam et.
        c.dist -= ds;
        c.s = prevS;
        c.v = Math.min(c.v, 0) - 2;
      } else {
        const impact = -c.vy;
        c.y = ry;
        c.air = false;
        // Yolun o andaki dikey hızıyla in (0 verirsek iniş yokuşunda her karede yeniden havalanır).
        const ryAhead = track.roadY(c.s + c.v * Math.cos(c.psi) * dt, c.d);
        c.vy = clamp((ryAhead - ry) / dt, -30, 25);
        if (c.airT > 0.25 && impact > 6) {
          c.v *= 0.96;
          o.emit({ type: 'land', car: c, impact });
        }
      }
    }
  }
  // Boşluğa düştü mü?
  if (c.air && c.y < p.base - 3.5 && track.isGap(c.s)) {
    const g = track.gaps.find((g) => sDelta(track, g.rampS, c.s) >= -2 && sDelta(track, c.s, g.s1) >= -2);
    c.respawn = RESPAWN_TIME;
    c.falling = true;
    c.respawnS = (g ? g.s1 : c.s) + 8;
    c.turbo = 0;
    o.emit({ type: 'fall', car: c });
  }
  syncPose(track, c);
}

/** Araçlar birbirini iter (dünyada daire çarpışması, pist koordinatına geri çevrilir). */
export function collideCars(track: Track, cars: Car[]) {
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    if (a.respawn > 0 || a.ghost > 0) continue;
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (b.respawn > 0 || b.ghost > 0) continue;
      if (Math.abs(sDelta(track, a.s, b.s)) > 4) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= CAR_R * 2 || dist < 1e-4 || Math.abs(a.y - b.y) > 1.4) continue;
      const push = (CAR_R * 2 - dist) / 2;
      const nx = dx / dist, nz = dz / dist;
      const p = track.at((a.s + sDelta(track, a.s, b.s) / 2 + track.L) % track.L);
      const ns = nx * p.tx + nz * p.tz;
      const nd = -nx * p.tz + nz * p.tx;
      a.s = track.wrap(a.s - ns * push); a.dist -= ns * push; a.d -= nd * push;
      b.s = track.wrap(b.s + ns * push); b.dist += ns * push; b.d += nd * push;
      // Arkadan çarpan yavaşlar, öndeki biraz itilir; yandan çarpışmada yön sarsılır.
      // Yaklaşma hızı (pist yönündeki bileşen); esnek olmayan itiş, hız korunur.
      const rel = (a.v - b.v) * ns;
      if (rel > 0) {
        const j = rel * 0.6 * ns;
        a.v -= j;
        b.v += j;
      }
      a.beta -= nd * 0.06;
      b.beta += nd * 0.06;
    }
  }
}

/** Rampa/boşluk bölgesi mi? (yeniden koyma için güvenli değil) */
export function unsafeAt(track: Track, s: number) {
  for (let o = -6; o <= 14; o += 2) if (track.at(s + o).flags & (F_GAP | F_RAMP)) return true;
  return false;
}
