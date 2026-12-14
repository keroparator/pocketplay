// Zıplatan kutu (4. eşya, D10; 15 Aralık 2026): A ile aracın arkasına bırakılır, yerde SPRING_LIFE sn durur.
// Üstünden geçen araç yaylanıp havaya fırlar (physics.ts `springLaunch`), kalkan korur (kalkan tüketilir).
// Bir araç çarpınca kutu yok olur; bırakan kendi kutusuna ilk SPRING_ARM sn çarpmaz. Çarpışma dünya
// konumuyla (kestirme ağzında iki yol üst üste binse de doğru). Görünüş: sarı-siyah ikaz çizgili alçak kutu,
// üstünde sarmal yay ve beyaz yukarı oklu mercan tabla (toon). Parçacık yok (fx.ts ayrı işte; sonra eklenebilir).
import * as THREE from 'three';
import { canBeHit, mech, msOf, sDelta, type Car } from './physics';
import type { Track } from './track';
import { toon } from './env/toon';
import { SPRING_ARM, SPRING_LIFE } from './tuning';

/** Bırakılırken aracın merkezinden bu kadar geriye (m). */
const DROP_BACK = 3;
/** Yatay çarpışma uzaklığı (merkezler arası, m): araç yarı boyu ~1,2 + kutu yarı boyu ~0,9. */
const HIT_R = 1.9;
/** Çizim ölçeği: 3–4 m'den okunsun (kutu ~1,8 m eninde). */
const SIZE = 1.2;
/** İsabet sonrası "boing" çizimi (sn); kutu artık çarpmaz. */
const POP_TIME = 0.35;

export interface Spring {
  owner: Car;
  /** Bırakıldığı yol (-1 ana pist, 0.. kestirme) ve o yolun koordinatı (botlar kaçınmak için okur). */
  br: number;
  s: number;
  d: number;
  /** Ana pist s'i (yakın araç taraması için). */
  ms: number;
  pos: THREE.Vector3;
  yaw: number;
  life: number;
  /** >0: bırakanı da etkileyene kadar kalan süre. */
  arm: number;
  /** >0: isabet aldı, yok olma çizimi sürüyor. */
  pop: number;
  view: THREE.Group;
}

function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffc933';
  g.fillRect(0, 0, 64, 32);
  g.fillStyle = '#1c1c20';
  for (let x = -32; x < 64; x += 16) {
    g.beginPath();
    g.moveTo(x, 32);
    g.lineTo(x + 8, 32);
    g.lineTo(x + 40, 0);
    g.lineTo(x + 32, 0);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  return t;
}

function arrowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ff5a36';
  g.fillRect(0, 0, 64, 64);
  // Kenarda ikaz çerçevesi, ortada iki kat yukarı ok (yaylı olduğu yukarıdan da okunsun).
  g.strokeStyle = '#1c1c20';
  g.lineWidth = 6;
  g.strokeRect(3, 3, 58, 58);
  g.fillStyle = '#ffffff';
  for (const y of [8, 28]) {
    g.beginPath();
    g.moveTo(32, y);
    g.lineTo(52, y + 18);
    g.lineTo(42, y + 18);
    g.lineTo(32, y + 9);
    g.lineTo(22, y + 18);
    g.lineTo(12, y + 18);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Sarmal yay (tüp), yüksekliği 1 (ölçekle sıkışır/uzar). */
function coilGeometry() {
  const turns = 3.5, r = 0.36;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 64; i++) {
    const t = i / 64;
    const a = t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * r, t, Math.sin(a) * r));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, 0.07, 6, false);
}

let shared: { box: THREE.BufferGeometry; plate: THREE.BufferGeometry; coil: THREE.BufferGeometry; mats: THREE.Material[] } | null = null;
function parts() {
  if (shared) return shared;
  const side = toon({ map: stripeTexture() });
  const dark = toon({ color: 0x1c1c20 });
  const top = toon({ map: arrowTexture() });
  const metal = toon({ color: 0xe8e8ec, emissive: 0x222226 });
  // Kutu: yanlar ikaz çizgili, üst/alt koyu. BoxGeometry yüz sırası: +x, -x, +y, -y, +z, -z.
  const box = new THREE.BoxGeometry(1.5, 0.55, 1.5).translate(0, 0.275, 0);
  const plate = new THREE.BoxGeometry(1.25, 0.16, 1.25);
  shared = { box, plate, coil: coilGeometry(), mats: [side, dark, top, metal] };
  return shared;
}

function springModel() {
  const { box, plate, coil, mats } = parts();
  const [side, dark, top, metal] = mats;
  const g = new THREE.Group();
  const b = new THREE.Mesh(box, [side, side, dark, dark, side, side]);
  const c = new THREE.Mesh(coil, metal);
  c.name = 'coil';
  c.position.y = 0.5;
  c.scale.y = 0.45;
  const p = new THREE.Mesh(plate, [dark, dark, top, dark, dark, dark]);
  p.name = 'plate';
  for (const m of [b, c, p]) m.castShadow = true;
  g.add(b, c, p);
  return g;
}

export class Springs {
  list: Spring[] = [];
  group = new THREE.Group();
  private pool: THREE.Group[] = [];

  constructor(private track: Track) {}

  clear() {
    for (const s of this.list) this.release(s.view);
    this.list = [];
  }

  private release(v: THREE.Group) {
    v.visible = false;
    this.pool.push(v);
  }

  /** Aracın arkasına bırak (bulunduğu yolda, boşluğun üstüne değil). */
  drop(owner: Car) {
    this.place(owner, owner.br, owner.s - DROP_BACK, owner.d, -2);
  }

  /** Kutuyu (br yolunun) s, d noktasına koy; boşluk üstündeyse `step` m kaydırır. Test kancası da kullanır. */
  place(owner: Car, br: number, s: number, d: number, step = -2) {
    const path = this.track.path(br);
    for (let k = 0; k < 10 && path.isGap(s); k++) s += step;
    s = path.wrap(s);
    const lim = path.wallD - 1;
    d = Math.max(-lim, Math.min(lim, d));
    let view = this.pool.pop();
    if (!view) {
      view = springModel();
      this.group.add(view);
    }
    view.visible = true;
    const pos = path.world(s, d, new THREE.Vector3());
    const yaw = path.heading(s);
    const ms = msOf(this.track, { br, s });
    this.list.push({ owner, br, s, d, ms, pos, yaw, life: SPRING_LIFE, arm: SPRING_ARM, pop: 0, view });
    mech.springs.drop++;
  }

  /** onHit(araç, kutu): üstünden geçen araç (kalkan/fırlatma kararı main.ts'te). */
  step(dt: number, cars: Car[], onHit: (c: Car, s: Spring) => void) {
    for (const sp of this.list) {
      if (sp.pop > 0) {
        sp.pop -= dt;
        if (sp.pop <= 0) sp.life = 0;
        continue;
      }
      sp.life -= dt;
      sp.arm -= dt;
      if (sp.life <= 0) continue;
      for (const c of cars) {
        if ((c === sp.owner && sp.arm > 0) || !canBeHit(c)) continue;
        if (Math.abs(sDelta(this.track, msOf(this.track, c), sp.ms)) > 12) continue;
        const dy = c.y - sp.pos.y;
        // Üstünden atlayan (havada, kutunun üstünde) geçer.
        if (dy > 1 || dy < -1.5) continue;
        if (Math.hypot(c.pos.x - sp.pos.x, c.pos.z - sp.pos.z) > HIT_R) continue;
        sp.pop = POP_TIME;
        onHit(c, sp);
        break;
      }
    }
    for (const sp of this.list) if (sp.life <= 0) this.release(sp.view);
    this.list = this.list.filter((sp) => sp.life > 0);
  }

  render(time: number) {
    for (const sp of this.list) {
      const v = sp.view;
      const coil = v.getObjectByName('coil')!;
      const plate = v.getObjectByName('plate')!;
      // Belirme (0,15 sn), ömrün sonunda küçülme, isabette yay uzayıp tabla fırlar.
      const age = SPRING_LIFE - sp.life;
      let sc = Math.min(1, age / 0.15) * Math.min(1, sp.life / 0.4);
      let stretch = 0.45 + Math.sin(time * 7 + sp.ms) * 0.06;
      if (sp.pop > 0) {
        const t = 1 - sp.pop / POP_TIME;
        stretch = 0.45 + Math.sin(Math.min(1, t * 2) * Math.PI * 0.5) * 1.1;
        sc = 1 - Math.max(0, t - 0.5) * 2;
      }
      coil.scale.y = stretch;
      plate.position.y = 0.5 + stretch + 0.08;
      v.position.copy(sp.pos);
      v.rotation.set(0, -sp.yaw, 0);
      v.scale.setScalar(Math.max(0.001, sc) * SIZE);
    }
  }
}
