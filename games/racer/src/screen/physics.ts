// Araç fiziği pist koordinatlarında: s (pist boyunca), d (sağa sapma), psi (pist teğetine göre burun açısı),
// beta (hız yönü; psi'den geride kalınca kayma/drift olur). Dikeyde y ve vy: rampada havalanma, balistik uçuş.
// Araç kestirmedeyken (`br >= 0`) s/d/psi kestirme yolunun koordinatıdır; `dist` her zaman ana pist
// ilerlemesidir (track.ts `Branch`). Zemin bölgesi (hız şeridi/çamur/buz) her adımda `zoneAt` ile okunur.
import * as THREE from 'three';
import type { ItemKind } from '../protocol';
import { F_GAP, F_RAMP, type Track, type ZoneKind } from './track';
import { angDiff, clamp } from './util';
import {
  BOOST_ACCEL, BOOST_MUL, BOOST_TIME, DRAFT_BOOST_MUL, DRAFT_DECAY, DRAFT_LAT, DRAFT_MAX, DRAFT_MIN, DRAFT_MIN_SPEED, DRAFT_TIME,
  DRIFT_B_EARLY, DRIFT_DEFAULT, DRIFT_ENGINE, DRIFT_KEEP_SPEED, DRIFT_LIFT, DRIFT_MIN_SPEED, DRIFT_SLIP_LOSS, DRIFT_GRIP, DRIFT_LINE_PULL, DRIFT_PRESETS, DRIFT_STEER_IN, DRIFT_TURN, DRIFT_TURN_FLOOR,
  ICE_ACCEL, ICE_GRIP, ICE_SLIP_LOSS, ICE_TURN, IMMUNE_TIME, MUD_DECEL, MUD_SPEED,
  SPRING_FLIP, SPRING_KEEP_V, SPRING_SPIN, SPRING_STUN, SPRING_VY, STEER_FADE,
} from './tuning';

export const STEP = 1 / 120;
export const LAPS = 3;
/** 27 → 31,5 m/s (+%17; CP1 geri bildirimi "oyun yavaş", 13 Aralık 2026). */
export const MAX_SPEED = 31.5;
/** Boostta en yüksek hedef hız (turbo/hız şeridi; tünel boostu daha düşük: MAX_SPEED × DRAFT_BOOST_MUL).
 *  Motor sesi gibi ölçekler buna göre. */
export const BOOST_SPEED = MAX_SPEED * BOOST_MUL;
export const ACCEL = 15;
export const BRAKE = 34;
export const REVERSE = 8;
export const GRAVITY = 26;
export const TURN = 2.15;
export const CAR_R = 1.2;
export const STUN_TIME = 1.2;
export const SHIELD_TIME = 3;
export const RESPAWN_TIME = 1.5;
/** Düşen araç yeniden bu hızla konur (m/s). */
export const RESPAWN_V = 16;
/** Seçili drift ayarı (DRIFT_PRESETS sırası); yalnız deneme modunda değişir. */
export const drifting = { preset: DRIFT_DEFAULT as number };

export interface Car {
  id: string;
  name: string;
  color: string;
  bot: boolean;
  /** Oyuncunun bağlantısı koptu: dönene kadar aracı bot sürer. */
  away: boolean;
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
  /** Önceki adımda B basılı mıydı (drift B'nin basış anıyla başlar). */
  prevB: boolean;
  /** Son B basışından beri geçen süre (sn; drift başlatmaya kullanıldıysa sonsuz) ve o basıştan beri
   *  frenin aldığı hız (yön geç gelip drift başlarsa geri verilir). */
  bAge: number;
  braked: number;
  /** O basış anındaki hız (geri verme bunu aşmaz) ve basışın bitirdiği driftin yönü (o yöne yeniden başlatmaz). */
  tapV: number;
  noDir: number;
  /** Driftte yönün kesik kaldığı süre (sn). */
  liftT: number;
  item: ItemKind | null;
  shield: number;
  /** Boost kalan süresi (turbo eşyası dahil bütün kaynaklar `giveBoost` ile verir). */
  turbo: number;
  /** Süren boostun hız çarpanı (BOOST_MUL; rüzgâr tünelinde DRAFT_BOOST_MUL). */
  boostMul: number;
  /** Her yeni boostta artar (efekt tek yerde, kaynaktan bağımsız). */
  boostSeq: number;
  /** Drift sürüyor mu, ne kadardır ve yönü (başlarken basılı yön: 1 sağ, -1 sol). */
  drift: boolean;
  driftT: number;
  driftDir: number;
  /** Rüzgâr tüneli dolumu (sn). */
  draftT: number;
  /** Hız şeridi üstünde mi (girişte bir kez boost). */
  onPad: boolean;
  /** Altındaki zemin bölgesi (havadayken null). */
  ground: ZoneKind | null;
  /** Bulunduğu yol: -1 ana pist, 0.. kestirme (track.branches). */
  br: number;
  /** Bot: kestirme kararı bu tur için verildi mi, girecek mi. */
  cutLap: number;
  cutWant: boolean;
  /** Etkin eşyanın toplam süresi (activeT oranı için). */
  activeMax: number;
  stun: number;
  /** Sersemlemede yatay dönüş hızı çarpanı (roket 1, zıplatan kutu hafif). */
  spinK: number;
  spin: number;
  /** Zıplatan kutu takla açısı (rad; çizim, syncPose) ve kalan takla oranı (1 → 0). */
  roll: number;
  flip: number;
  /** Sersemleme bitince kalan dokunulmazlık (sn): roket ve zıplatan kutu isabet etmez. */
  immune: number;
  respawn: number;
  respawnS: number;
  /** Gruba geri getirmede kesin ilerleme değeri (yoksa s farkından hesaplanır). */
  respawnDist: number | null;
  /** Yeniden konunca başlangıç hızı (düşmede RESPAWN_V; gruba geri getirmede öndeki aracın hızı). */
  respawnV: number;
  /** Gruba geri getirmeden sonra bu kadar sn yeniden geri getirilmez. */
  catchCd: number;
  /** Gruba geri getirme sürerken: karar anında sıralamada önde olan araçlar (sıra kazanılmasın diye). */
  catchAhead: string[] | null;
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
  /** Bot: yeni drifte başlamadan önce kalan bekleme (sn; BOT_DRIFT_EVERY). */
  driftCd: number;
  lane: number;
  itemT: number;
  /** Son tur bildirimi gönderildi mi. */
  lastLap: boolean;
  /** Bir önceki adımda kenara sürtündü mü (kıvılcım için). */
  scrape: number;
  /** Son yol değişiminden (kestirme ağzı) beri geçen süre (sn; test ölçümü mech.cutVy). */
  switchT: number;
}

export function createCar(p: { id: string; name: string; color: string }, bot: boolean): Car {
  return {
    id: p.id, name: p.name, color: p.color, bot, away: false,
    s: 0, d: 0, psi: 0, beta: 0, v: 0, y: 0, vy: 0, air: false, airT: 0,
    dist: 0, finished: null, place: 1, steer: 0,
    inS: 0, inB: false, inAt: 0, prevB: false, bAge: Infinity, braked: 0, tapV: 0, noDir: 0, liftT: 0,
    item: null, shield: 0, turbo: 0, boostMul: 1, boostSeq: 0, drift: false, driftT: 0, driftDir: 0, draftT: 0, onPad: false, ground: null, br: -1, cutLap: -99, cutWant: false,
    activeMax: 1, stun: 0, spinK: 1, spin: 0, roll: 0, flip: 0, immune: 0,
    respawn: 0, respawnS: 0, respawnDist: null, respawnV: RESPAWN_V, catchCd: 0, catchAhead: null, falling: false, ghost: 0, offT: 0,
    pos: new THREE.Vector3(), prevPos: new THREE.Vector3(), quat: new THREE.Quaternion(), prevQuat: new THREE.Quaternion(),
    up: new THREE.Vector3(0, 1, 0), pitch: 0,
    skill: 1, driftCd: 0, lane: 0, itemT: 0, lastLap: false, scrape: 0, switchT: 9,
  };
}

export type PhysEvent =
  | { type: 'land'; car: Car; impact: number }
  | { type: 'fall'; car: Car }
  | { type: 'scrape'; car: Car };

/** Boost kaynakları (drift boostu 15 Aralık 2026'da kalktı, D6). */
export type BoostSource = 'draft' | 'pad' | 'turbo';

/** Test sayaçları (`__racer.mech`); her yarış başında sıfırlanır. */
export const mech = {
  boosts: { draft: 0, pad: 0, turbo: 0 } as Record<BoostSource, number>,
  /** Botların aldığı boostlar (kaynağa göre). */
  botBoosts: { draft: 0, pad: 0, turbo: 0 } as Record<BoostSource, number>,
  /** Başlayan driftler (bot/insan) ve botların toplam drift süresi (sn). */
  drifts: 0,
  botDrifts: 0,
  botDriftT: 0,
  /** Eşya dağılımı: bant → tür → adet. */
  items: [0, 1, 2, 3].map(() => ({ rocket: 0, shield: 0, turbo: 0, spring: 0 })) as Record<ItemKind, number>[],
  /** İlk 20 sn'de verilen eşya ve roket sayısı. */
  earlyItems: 0,
  earlyRockets: 0,
  /** Zemin bölgesine giriş sayısı (tür başına) ve kestirmeye giriş/çıkış (Paket 9). */
  zones: { speed: 0, mud: 0, ice: 0 } as Record<ZoneKind, number>,
  cutIn: 0,
  cutOut: 0,
  /** Kestirmeden çıkışta ilerleme farkı (dist − ana pist s'i, tur hariç) en büyük sapma; 0'a yakın olmalı. */
  cutDrift: 0,
  /** Yol değişiminden (kestirme ağzı) sonraki 0,5 sn'de en büyük yukarı hız (m/s); D11: ~0 olmalı (önce 25'e çıkıyordu). */
  cutVy: 0,
  /** Zıplatan kutu: bırakılan, isabet, kalkanla korunan. */
  springs: { drop: 0, hit: 0, block: 0 },
};

export function resetMech() {
  for (const k of Object.keys(mech.boosts) as BoostSource[]) mech.boosts[k] = mech.botBoosts[k] = 0;
  mech.drifts = mech.botDrifts = mech.botDriftT = mech.earlyItems = mech.earlyRockets = 0;
  mech.zones.speed = mech.zones.mud = mech.zones.ice = 0;
  mech.cutIn = mech.cutOut = mech.cutDrift = mech.cutVy = 0;
  mech.springs.drop = mech.springs.hit = mech.springs.block = 0;
  for (const b of mech.items) b.rocket = b.shield = b.turbo = b.spring = 0;
}

/**
 * Boost: her kaynak aynı süre; güç BOOST_MUL, rüzgâr tünelinde daha zayıf DRAFT_BOOST_MUL (D8). Sürerken eşit ya
 * da güçlü boost gelirse onu değiştirir ve süre baştan başlar; zayıf olan güçlünün üstüne gelmez. Üst üste binmez.
 */
export function giveBoost(c: Car, src: BoostSource) {
  const mul = src === 'draft' ? DRAFT_BOOST_MUL : BOOST_MUL;
  if (c.turbo > 0 && mul < c.boostMul) return;
  c.boostMul = mul;
  c.turbo = BOOST_TIME;
  c.activeMax = BOOST_TIME;
  c.boostSeq++;
  c.draftT = 0;
  mech.boosts[src]++;
  if (c.bot) mech.botBoosts[src]++;
}

/** İki s arasındaki en kısa işaretli fark (b - a). */
export function sDelta(track: Track, a: number, b: number) {
  let x = (b - a) % track.L;
  if (x > track.L / 2) x -= track.L;
  if (x < -track.L / 2) x += track.L;
  return x;
}

/** Roket/zıplatan kutu isabet edebilir mi: sersem değil, sersemleme sonrası dokunulmazlıkta değil, yeniden konmuyor. */
export function canBeHit(c: Car) {
  return c.respawn <= 0 && c.ghost <= 0 && c.stun <= 0 && c.immune <= 0;
}

/** Zıplatan kutu isabeti: araç yaylanıp havaya fırlar, bir takla atar, hafif döner; SPRING_STUN sn kontrol kaybı
 *  (ardından sersemleme kuralıyla IMMUNE_TIME dokunulmazlık). Drift biter (sersemleme). */
export function springLaunch(c: Car) {
  c.stun = SPRING_STUN;
  c.spinK = SPRING_SPIN;
  c.v *= SPRING_KEEP_V;
  c.vy = SPRING_VY;
  c.air = true;
  c.airT = 0;
  c.flip = 1;
  c.drift = false;
  c.driftT = 0;
}

/** Aracın ana pist s'i (kestirmedeyse eşlenmiş değer). */
export function msOf(track: Track, c: { br: number; s: number }) {
  return c.br < 0 ? c.s : track.branches[c.br].msOf(c.s);
}

/** Aracı ana pistin (s, d) noktasına koyar; ilerleme sayacını kısa yoldan kaydırır. */
export function placeCar(track: Track, c: Car, s: number, d: number, v: number) {
  c.dist += sDelta(track, msOf(track, c), s);
  c.br = -1;
  c.ground = null;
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
  c.roll = 0;
  c.flip = 0;
  c.drift = false;
  c.driftT = 0;
  c.bAge = Infinity;
  c.braked = 0;
  c.draftT = 0;
  syncPose(track, c, true);
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _qr = new THREE.Quaternion();
const _x = new THREE.Vector3(1, 0, 0);

/** Dünya konumu ve yönelimi (çizim/kamera için). */
export function syncPose(main: Track, c: Car, snap = false) {
  const track = main.path(c.br);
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
  // Zıplatan kutu taklası: burun ekseni (yerel x) çevresinde.
  if (c.roll) c.quat.multiply(_qr.setFromAxisAngle(_x, c.roll));
  if (snap) {
    c.prevPos.copy(c.pos);
    c.prevQuat.copy(c.quat);
  }
}

export interface StepOpts {
  racing: boolean;
  emit: (e: PhysEvent) => void;
}

export function stepCar(main: Track, c: Car, dt: number, o: StepOpts) {
  const track = main.path(c.br);
  c.ghost = Math.max(0, c.ghost - dt);
  c.scrape = Math.max(0, c.scrape - dt);
  c.switchT += dt;
  if (c.respawn > 0) {
    c.drift = false;
    c.driftT = 0;
    c.respawn -= dt;
    if (c.falling) {
      c.vy -= GRAVITY * dt;
      c.y += c.vy * dt;
      c.s = track.wrap(c.s + c.v * 0.3 * dt);
    }
    if (c.respawn <= 0) {
      placeCar(main, c, c.respawnS, 0, c.respawnV);
      c.respawnV = RESPAWN_V;
      // respawnDist yalnız gruba geri getirmede (main.ts catchUpCheck) dolu: boost yok, eskisi de sürmez.
      if (c.respawnDist != null) {
        c.dist = c.respawnDist;
        c.turbo = 0;
        c.boostMul = 1;
      }
      c.respawnDist = null;
      c.catchAhead = null;
      c.ghost = 1.5;
      c.respawn = 0;
    } else syncPose(main, c);
    return;
  }
  c.shield = Math.max(0, c.shield - dt);
  c.turbo = Math.max(0, c.turbo - dt);
  if (c.turbo <= 0) c.boostMul = 1;
  c.immune = Math.max(0, c.immune - dt);
  const p = track.at(c.s);
  const k = p.k;
  // Zemin bölgesi: hız şeridine girişte bir kez standart boost; çamur yavaşlatır, buz kaydırır.
  const zone = c.air ? null : track.zoneAt(c.s, c.d);
  const ground = zone ? zone.kind : null;
  if (ground && ground !== c.ground) {
    mech.zones[ground]++;
    if (ground === 'speed') giveBoost(c, 'pad');
  }
  c.ground = ground;
  c.onPad = ground === 'speed';
  const mud = ground === 'mud', ice = ground === 'ice';

  let steerIn = 0, brake = false;
  if (c.stun > 0) {
    c.stun -= dt;
    c.spin += dt * 10 * c.spinK * Math.max(0.25, c.stun / STUN_TIME);
    if (c.stun <= 0) c.immune = IMMUNE_TIME;
  } else if (o.racing) {
    steerIn = c.inS;
    brake = c.inB;
  }
  // Sersemleme bitince dönüş en yakın tam tura yumuşakça oturur (önceden 0'a sıçrıyordu).
  if (c.stun <= 0 && c.spin) {
    c.spin += angDiff(c.spin, 0) * (1 - Math.exp(-10 * dt));
    if (Math.abs(angDiff(c.spin, 0)) < 0.01) c.spin = 0;
  }
  // Zıplatan kutu taklası: havadayken bir tam tur (SPRING_FLIP sn), sonra düz.
  if (c.flip > 0) {
    c.flip = Math.max(0, c.flip - dt / SPRING_FLIP);
    const t = 1 - c.flip;
    c.roll = Math.PI * 2 * t * t * (3 - 2 * t);
    if (c.flip <= 0) c.roll = 0;
  }
  // Dijital direksiyon yumuşatılır (kumanda -1/0/1 yollar).
  const rate = steerIn === 0 ? 9 : 6.5;
  c.steer += clamp(steerIn - c.steer, -rate * dt, rate * dt);

  // Drift (D1–D5, kurallar tuning.ts'te): yön basılıyken B'nin basış anı ya da B'den en çok DRIFT_B_EARLY sn
  // sonra gelen yön başlatır (B bırakılınca sürer). Biter: yön DRIFT_LIFT'ten uzun bırakılınca, ters yöne
  // basılınca, driftte B'ye yeniden basılınca (o adımdan itibaren B basılı kaldıkça düz fren; aynı yönde yeni
  // drift için yeni tık, ters yön o basışla yeni drift başlatır), hız DRIFT_KEEP_SPEED'in altına inince,
  // sersemleme ya da yarış dışı. Havada sürer (küçük tümseklerde bitmesin).
  const bTap = brake && !c.prevB;
  c.prevB = c.inB;
  c.bAge += dt;
  if (bTap) {
    c.bAge = c.braked = c.noDir = 0;
    c.tapV = c.v;
  }
  const dir = Math.abs(steerIn) > DRIFT_STEER_IN ? Math.sign(steerIn) : 0;
  if (c.drift) {
    c.liftT = dir === 0 ? c.liftT + dt : 0;
    if (c.stun > 0 || !o.racing || bTap || dir === -c.driftDir || c.liftT > DRIFT_LIFT || c.v < DRIFT_KEEP_SPEED) {
      // Bitiren B basışı yalnız ters yöne yeni drift başlatabilir (S virajı); basışsız bitişte eski basış geçersiz.
      if (bTap) c.noDir = c.driftDir;
      else c.bAge = Infinity;
      c.drift = false;
      c.driftT = 0;
      c.driftDir = 0;
    } else {
      c.driftT += dt;
      if (c.bot) mech.botDriftT += dt;
    }
  }
  if (!c.drift && dir !== 0 && dir !== c.noDir && c.bAge <= DRIFT_B_EARLY && c.v + c.braked > DRIFT_MIN_SPEED) {
    c.drift = true;
    c.driftT = 0;
    c.driftDir = dir;
    // B bırakılıp motor hızı toparlamışsa geri verme basış anındaki hızı aşmasın.
    c.v = Math.max(c.v, Math.min(c.v + c.braked, c.tapV));
    c.braked = 0;
    c.bAge = Infinity;
    c.liftT = 0;
    mech.drifts++;
    if (c.bot) mech.botDrifts++;
  }

  // Hız hedefi.
  let vmax = MAX_SPEED * c.skill;
  if (c.turbo > 0) vmax = Math.max(vmax, MAX_SPEED * c.boostMul);
  if (Math.abs(c.d) > track.hw + 0.3) vmax *= 0.82;
  if (mud) vmax *= MUD_SPEED;
  if (c.finished != null) vmax = 16;
  if (!o.racing) vmax = 0;

  if (!c.air) {
    // Driftte fren yok (B basılı kalsa da), motor gücü azalır.
    if (brake && !c.drift) {
      if (c.v > 0.5) {
        c.v -= BRAKE * dt;
        if (c.bAge <= DRIFT_B_EARLY) c.braked += BRAKE * dt;
      } else c.v = Math.max(-REVERSE, c.v - 12 * dt);
    } else if (c.v < vmax) {
      const a = (c.turbo > 0 ? BOOST_ACCEL : ACCEL * (1 - 0.55 * clamp(c.v / vmax, 0, 1))) * (ice ? ICE_ACCEL : 1) * (c.drift ? DRIFT_ENGINE : 1);
      c.v = Math.min(vmax, c.v + a * dt);
    } else c.v = Math.max(vmax, c.v - (mud ? MUD_DECEL : 14) * dt);
    // Yokuşta hafif yavaşlama, inişte hızlanma.
    c.v -= GRAVITY * p.slope * 0.3 * dt;
  } else c.v *= 1 - 0.05 * dt;

  // Dönüş.
  const sp = Math.abs(c.v);
  let omega = c.steer * TURN * Math.min(1, sp / 7) * (1 - STEER_FADE * Math.min(1, sp / MAX_SPEED)) * Math.sign(c.v || 1);
  let grip = 9;
  if (c.air) {
    omega *= 0.4;
    grip = 0;
  } else if (c.drift) {
    // Drift: daha keskin döner, arka kayar.
    omega *= DRIFT_TURN;
    grip = DRIFT_GRIP;
    // Viraj sınırı (tuning.ts DRIFT_PRESETS). `k` bulunulan yolun eğriliği (kestirmede kestirmeninki).
    // Kestirme ağzında da geçerli: sınır orada kalkarsa ana yolda drifti tutan araç içeri savrulup duvara vurur.
    const kin = Math.max(0, (k / Math.max(0.35, 1 - k * c.d)) * c.driftDir);
    const max = Math.max(DRIFT_TURN_FLOOR, sp * kin * DRIFT_PRESETS[drifting.preset].line - DRIFT_LINE_PULL * c.beta * c.driftDir);
    omega = Math.min(omega * c.driftDir, max) * c.driftDir;
  } else if (ice) {
    // Buz: fren olmadan da direksiyon verilen tarafa kayar (yalnız kaygan; boost vermez).
    omega *= ICE_TURN;
    grip = ICE_GRIP;
  }
  if (c.stun > 0) omega = 0;
  c.psi += omega * dt;
  c.psi = clamp(c.psi, -2.6, 2.6);
  if (grip > 0) {
    c.beta += angDiff(c.beta, c.psi) * (1 - Math.exp(-grip * dt));
    const slip = Math.abs(angDiff(c.beta, c.psi));
    c.v -= Math.sign(c.v) * slip * Math.abs(c.v) * (c.drift ? DRIFT_SLIP_LOSS : ice ? ICE_SLIP_LOSS : 0.7) * dt;
  }

  // Hareket (pist koordinatında).
  const denom = Math.max(0.35, 1 - k * c.d);
  const ds = (c.v * Math.cos(c.beta) * dt) / denom;
  const dd = c.v * Math.sin(c.beta) * dt;
  const prevS = c.s;
  c.s = track.wrap(c.s + ds);
  // İlerleme ana pist metresiyle: kestirmede metre başına `progAt` (track.ts Branch).
  const prog = c.br < 0 ? 1 : main.branches[c.br].progAt(prevS);
  c.dist += ds * prog;
  c.d += dd;
  c.psi -= k * ds;
  c.beta -= k * ds;

  // Bariyer (kestirme ağzında aradaki taraf açık; araç orada öbür yola geçer, güvenlik payıyla).
  const lim = track.wallD - 0.95;
  const open = track.openSide[track.idx(c.s)];
  if (Math.abs(c.d) > lim && !(open && open === Math.sign(c.d) && Math.abs(c.d) < lim + 6)) {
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

  // Kestirme ağzı: yol değişimi (dikey hesap yeni yolun yüzeyiyle sürer).
  if (main.branches.length && switchPath(main, c)) {
    syncPose(main, c);
    return;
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
        c.dist -= ds * prog;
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
  // Sersemleme (roket/kutu fırlatması) yol değişiminden sayılmaz.
  if (c.switchT < 0.5 && c.stun <= 0) mech.cutVy = Math.max(mech.cutVy, c.vy);
  // Boşluğa düştü mü?
  if (c.air && c.y < p.base - 3.5 && track.isGap(c.s)) {
    const g = track.gaps.find((g) => sDelta(track, g.rampS, c.s) >= -2 && sDelta(track, c.s, g.s1) >= -2);
    c.respawn = RESPAWN_TIME;
    c.falling = true;
    // Kestirmede düşen ana pistte, boşluğun ötesine eşlenen noktaya konur.
    const after = (g ? g.s1 : c.s) + 8;
    c.respawnS = c.br < 0 ? after : main.branches[c.br].msOf(after);
    c.respawnDist = null;
    c.catchAhead = null;
    c.turbo = 0;
    o.emit({ type: 'fall', car: c });
  }
  syncPose(main, c);
}

/** Bu kadar (oran) daha içerideyse öbür yola geçer (sınırda gidip gelmesin). */
const SWITCH_HYST = 0.08;
const _w = new THREE.Vector3();

/**
 * Kestirme ağzında yol değişimi. Açık bölgede araç, bariyer çizgisine oranla hangi yolun içine daha
 * yakınsa ona geçer (|d| / wallD küçük olan); kestirmenin ucunda her zaman ana piste döner.
 * Koordinatlar dünya konumundan yeniden hesaplanır, ilerleme (`dist`) eşlemeye göre düzeltilir.
 */
export function switchPath(main: Track, c: Car): boolean {
  const path = main.path(c.br);
  const i = path.idx(c.s);
  path.world(c.s, c.d, _w);
  if (c.br < 0) {
    if (!main.openSide[i]) return false;
    for (let b = 0; b < main.branches.length; b++) {
      const br = main.branches[b];
      if (!br.nearMain(c.s)) continue;
      const nb = br.path.nearest(_w.x, _w.z, br.uOf(c.s));
      if (nb.s <= 0.5 || nb.s >= br.path.L - 1.5) continue;
      if (nb.dist / br.path.wallD + SWITCH_HYST < Math.abs(c.d) / main.wallD) {
        moveTo(main, c, b, nb.s, nb.d);
        mech.cutIn++;
        return true;
      }
    }
    return false;
  }
  const br = main.branches[c.br];
  const end = c.s >= br.path.L - 1.5 || c.s <= 0.5;
  if (!end && !path.openSide[i]) return false;
  const nm = main.nearest(_w.x, _w.z, br.msOf(c.s));
  if (!end && !(nm.dist / main.wallD + SWITCH_HYST < Math.abs(c.d) / path.wallD)) return false;
  moveTo(main, c, -1, nm.s, nm.d);
  mech.cutOut++;
  // Denetim: ilerleme ana pist s'iyle tutarlı mı (tur sayımı bozulmasın).
  const lapS = ((c.dist % main.L) + main.L) % main.L;
  mech.cutDrift = Math.max(mech.cutDrift, Math.abs(sDelta(main, lapS, c.s)));
  return true;
}

function moveTo(main: Track, c: Car, br: number, s: number, d: number) {
  const from = main.path(c.br), to = main.path(br);
  const h0 = from.heading(c.s), msOld = msOf(main, c);
  c.br = br;
  c.s = s;
  c.d = d;
  const dh = angDiff(to.heading(s), h0);
  c.psi += dh;
  c.beta += dh;
  c.dist += sDelta(main, msOld, msOf(main, c));
  // Yerdeyse yeni yolun yüzeyine otur (dikey hız korunur): iki yüzey arasında kalan küçük fark bir
  // sonraki adımda Δy/dt olarak dikey hıza dönüp aracı zıplatmasın (D11; asıl düzeltme track.ts
  // addBranch'te ağız yüzeylerinin eşitlenmesi).
  if (!c.air) c.y = to.roadY(s, d);
  c.switchT = 0;
}

/** Rüzgâr tüneli: rakibin DRAFT_MIN–DRAFT_MAX m arkasında, yanal DRAFT_LAT'tan yakın DRAFT_TIME kalan araç standart boost alır.
 *  Boost sürerken dolmaz (zincirleme boostu önler). */
export function stepDraft(track: Track, cars: Car[], dt: number, racing: boolean) {
  for (const c of cars) {
    if (!racing || c.respawn > 0 || c.air || c.stun > 0 || c.finished != null || c.turbo > 0 || c.v < DRAFT_MIN_SPEED) {
      c.draftT = 0;
      continue;
    }
    let inTunnel = false;
    for (const o of cars) {
      if (o === c || o.respawn > 0 || o.br !== c.br) continue;
      const ahead = sDelta(track, msOf(track, c), msOf(track, o));
      if (ahead >= DRAFT_MIN && ahead <= DRAFT_MAX && Math.abs(o.d - c.d) < DRAFT_LAT && Math.abs(o.y - c.y) < 2) {
        inTunnel = true;
        break;
      }
    }
    if (inTunnel) {
      c.draftT += dt;
      if (c.draftT >= DRAFT_TIME) giveBoost(c, 'draft');
    } else c.draftT = Math.max(0, c.draftT - DRAFT_DECAY * dt);
  }
}

const _pa = { x: 0, z: 0, y: 0, base: 0, tx: 1, tz: 0, k: 0, bank: 0, slope: 0, flags: 0 };
const _pb = { ..._pa };

/** Araçlar birbirini iter (dünyada daire çarpışması, pist koordinatına geri çevrilir). */
export function collideCars(track: Track, cars: Car[]) {
  let reach = 4;
  for (const b of track.branches) reach = Math.max(reach, 4 * b.prog);
  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    if (a.respawn > 0 || a.ghost > 0) continue;
    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      if (b.respawn > 0 || b.ghost > 0) continue;
      if (Math.abs(sDelta(track, msOf(track, a), msOf(track, b))) > reach) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist >= CAR_R * 2 || dist < 1e-4 || Math.abs(a.y - b.y) > 1.4) continue;
      const push = (CAR_R * 2 - dist) / 2;
      const nx = dx / dist, nz = dz / dist;
      // İtiş her aracın kendi yolunun teğetine göre (kestirme ağzında iki araç farklı yolda olabilir).
      const pa = track.path(a.br).at(a.s, _pa), pb = track.path(b.br).at(b.s, _pb);
      const ns = nx * pa.tx + nz * pa.tz;
      const nd = -nx * pa.tz + nz * pa.tx;
      const nsb = nx * pb.tx + nz * pb.tz;
      const ndb = -nx * pb.tz + nz * pb.tx;
      a.s = track.path(a.br).wrap(a.s - ns * push); a.dist -= ns * push; a.d -= nd * push;
      b.s = track.path(b.br).wrap(b.s + nsb * push); b.dist += nsb * push; b.d += ndb * push;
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
