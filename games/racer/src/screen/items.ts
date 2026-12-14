// Eşya kutuları, roketler ve eşya seçimi (lidere mesafeye göre; oyuncu fark etmez).
import * as THREE from 'three';
import type { ItemKind } from '../protocol';
import { canBeHit, mech, sDelta, type Car } from './physics';
import type { Track } from './track';
import { ITEM_BANDS, ITEM_NO_ROCKET_TIME, ITEM_WEIGHTS } from './tuning';

export const BOX_RESPAWN = 3.5;
const ROCKET_SPEED = 62;
const ROCKET_LIFE = 3.4;

/** Lidere mesafe bandı: 0 (0–20 m) … 3 (100+ m). */
export function itemBand(gap: number) {
  let b = 0;
  while (b < ITEM_BANDS.length && gap >= ITEM_BANDS[b]) b++;
  return b;
}

const KINDS: ItemKind[] = ['rocket', 'turbo', 'shield', 'spring'];

/** Bant ağırlıklarıyla eşya (tuning.ts ITEM_WEIGHTS, gerekçesi orada); ilk ITEM_NO_ROCKET_TIME sn roket yok. */
export function rollItem(band: number, raceTime: number, rnd = Math.random): ItemKind {
  const w = ITEM_WEIGHTS[Math.min(band, ITEM_WEIGHTS.length - 1)];
  const weight = (k: ItemKind) => (k === 'rocket' && raceTime < ITEM_NO_ROCKET_TIME ? 0 : w[k]);
  let total = 0;
  for (const k of KINDS) total += weight(k);
  let r = rnd() * total;
  for (const k of KINDS) if ((r -= weight(k)) < 0) return k;
  return 'shield';
}

/** Kutuyu alan araç için eşya seçer (lider = bitirmemişler içinde en ilerideki). */
export function pickItem(c: Car, cars: Car[], raceTime: number): ItemKind {
  let lead = c.dist;
  for (const o of cars) if (o.finished == null && o.dist > lead) lead = o.dist;
  const band = itemBand(lead - c.dist);
  const kind = rollItem(band, raceTime);
  mech.items[band][kind]++;
  if (raceTime < ITEM_NO_ROCKET_TIME) {
    mech.earlyItems++;
    if (kind === 'rocket') mech.earlyRockets++;
  }
  return kind;
}

interface Box {
  s: number;
  d: number;
  t: number; // >0: yeniden çıkmayı bekliyor
  pos: THREE.Vector3;
}

function boxTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(0, 0, 64, 5);
  g.fillRect(0, 59, 64, 5);
  g.fillRect(0, 0, 5, 64);
  g.fillRect(59, 0, 5, 64);
  g.font = '800 44px Lexend, system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#1c1c20';
  g.fillText('?', 32, 35);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ItemBoxes {
  boxes: Box[] = [];
  mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private sc = new THREE.Vector3();

  constructor(private track: Track) {
    const hw = track.hw;
    for (const s of track.itemRows) {
      for (const f of [-0.6, -0.2, 0.2, 0.6]) {
        const pos = track.world(s, f * hw, new THREE.Vector3());
        this.boxes.push({ s, d: f * hw, t: 0, pos });
      }
    }
    const mat = new THREE.MeshLambertMaterial({ map: boxTexture(), emissive: 0x332200, transparent: true, opacity: 0.92 });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 1.3, 1.3), mat, Math.max(1, this.boxes.length));
    const cols = ['#ff5a36', '#ffc933', '#3ddc84', '#4cc3ff'];
    this.boxes.forEach((_, i) => this.mesh.setColorAt(i, new THREE.Color(cols[i % 4])));
    this.mesh.frustumCulled = false;
  }

  reset() {
    for (const b of this.boxes) b.t = 0;
  }

  /** Alınan kutular için çağrılır; eşya verilecekse true. */
  step(dt: number, cars: Car[], give: (c: Car) => void) {
    for (const b of this.boxes) {
      if (b.t > 0) {
        b.t -= dt;
        continue;
      }
      for (const c of cars) {
        if (c.respawn > 0 || c.item || c.finished != null || c.br >= 0) continue;
        if (Math.abs(sDelta(this.track, c.s, b.s)) < 1.9 && Math.abs(c.d - b.d) < 1.8 && c.y - b.pos.y < 3) {
          b.t = BOX_RESPAWN;
          give(c);
          break;
        }
      }
    }
  }

  render(time: number) {
    this.boxes.forEach((b, i) => {
      const grow = b.t > 0 ? (b.t < 0.4 ? 1 - b.t / 0.4 : 0) : 1;
      this.e.set(0.5, time * 1.6 + i, 0.25);
      this.q.setFromEuler(this.e);
      const s = Math.max(0.001, grow);
      this.sc.set(s, s, s);
      const p = b.pos.clone();
      p.y += 1.4 + Math.sin(time * 2.4 + i) * 0.2;
      this.m.compose(p, this.q, this.sc);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

export interface Rocket {
  owner: Car;
  target: Car | null;
  /** Bulunduğu yol (-1 ana pist, 0.. kestirme); s/d o yolun koordinatı. */
  br: number;
  s: number;
  d: number;
  y: number;
  life: number;
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  yaw: number;
  view: THREE.Group;
}

function rocketModel() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.2, 8).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xf4f4f5 }));
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 8).rotateZ(-Math.PI / 2).translate(0.85, 0, 0), new THREE.MeshLambertMaterial({ color: 0xff5a36 }));
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.7, 0.06).translate(-0.5, 0, 0), new THREE.MeshLambertMaterial({ color: 0xff5a36 }));
  const fin2 = fin.clone();
  fin2.rotation.x = Math.PI / 2;
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.9, 6).rotateZ(Math.PI / 2).translate(-1.05, 0, 0), new THREE.MeshBasicMaterial({ color: 0xffb020 }));
  g.add(body, nose, fin, fin2, flame);
  return g;
}

export class Rockets {
  list: Rocket[] = [];
  group = new THREE.Group();
  private pool: THREE.Group[] = [];

  constructor(private track: Track) {}

  clear() {
    for (const r of this.list) this.release(r.view);
    this.list = [];
  }

  private release(v: THREE.Group) {
    v.visible = false;
    this.pool.push(v);
  }

  fire(owner: Car, cars: Car[]) {
    // Öndeki en yakın rakip (150 m içinde).
    let target: Car | null = null;
    let best = 150;
    for (const c of cars) {
      if (c === owner || c.respawn > 0 || c.finished != null) continue;
      const ahead = c.dist - owner.dist;
      if (ahead > 0 && ahead < best) {
        best = ahead;
        target = c;
      }
    }
    let view = this.pool.pop();
    if (!view) {
      view = rocketModel();
      this.group.add(view);
    }
    view.visible = true;
    const s = this.track.path(owner.br).wrap(owner.s + 2.6);
    const r: Rocket = {
      owner, target, br: owner.br, s, d: owner.d, y: owner.y + 0.9, life: ROCKET_LIFE,
      pos: new THREE.Vector3(), prevPos: new THREE.Vector3(), yaw: 0, view,
    };
    this.place(r);
    r.prevPos.copy(r.pos);
    this.list.push(r);
  }

  private place(r: Rocket) {
    r.prevPos.copy(r.pos);
    const p = this.track.path(r.br).at(r.s);
    r.pos.set(p.x - p.tz * r.d, r.y, p.z + p.tx * r.d);
    r.yaw = Math.atan2(p.tz, p.tx);
  }

  /** onHit(hedef, roket): isabet. Dönüş: patlayan roket konumları. */
  step(dt: number, cars: Car[], onHit: (c: Car, r: Rocket) => void, onExpire: (r: Rocket) => void) {
    for (const r of this.list) {
      r.life -= dt;
      const ds = ROCKET_SPEED * dt;
      let path = this.track.path(r.br);
      r.s = path.wrap(r.s + ds);
      // Kestirmenin sonunda ana piste geçer.
      if (r.br >= 0 && r.s >= path.L - 1) {
        const w = path.world(r.s, r.d, new THREE.Vector3());
        const nm = this.track.nearest(w.x, w.z, this.track.branches[r.br].msOf(r.s));
        r.br = -1;
        r.s = nm.s;
        r.d = nm.d;
        path = this.track;
      }
      const t = r.target;
      if (t && t.respawn <= 0 && t.finished == null && t.br === r.br) {
        r.d += Math.max(-11 * dt, Math.min(11 * dt, t.d - r.d));
      }
      // Yolu izler, hafifçe süzülür.
      const ground = Math.max(path.at(r.s).y, path.roadY(r.s, r.d));
      r.y += (ground + 0.9 - r.y) * Math.min(1, dt * 8);
      this.place(r);
      for (const c of cars) {
        // Sersem ya da sersemleme sonrası dokunulmaz araçtan geçer (plan.md: kontrol kaybından sonra 1 sn dokunulmazlık).
        if (c === r.owner || !canBeHit(c) || r.life <= 0 || c.br !== r.br) continue;
        if (Math.abs(r.br < 0 ? sDelta(this.track, r.s, c.s) : r.s - c.s) < 2.2 && Math.abs(c.d - r.d) < 1.7 && Math.abs(c.y + 0.6 - r.y) < 2.2) {
          r.life = -1;
          onHit(c, r);
        }
      }
      if (r.life <= 0 && r.life > -1) {
        r.life = -1;
        onExpire(r);
      }
    }
    for (const r of this.list) if (r.life <= -1) this.release(r.view);
    this.list = this.list.filter((r) => r.life > -1);
  }

  render(alpha: number, time: number) {
    for (const r of this.list) {
      r.view.position.lerpVectors(r.prevPos, r.pos, alpha);
      r.view.rotation.set(Math.sin(time * 30) * 0.1, -r.yaw, 0);
    }
  }
}
