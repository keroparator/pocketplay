// Yönetmen: oyun olaylarını kart hareketi, kamera ve efekte çevirir. Kartların masadaki yeri de burada:
// deste, eller, yer, toplananlar. Her olay baştan zaman çizelgesine dizilir; süre bitince sözü çözülür.
import type { Card } from '@pocketplay/cards';
import type { CaptureKind, PistiEvent } from '../pisti/types';
import type { CameraRig } from './camera';
import { pose, type Cards, type Pose, type Slot } from './cards';
import { placeYaw, seatSpot, type Place } from './layout';
import type { ImpactFx } from './marks';
import { ease, type Timeline } from './tween';
import { CAMERA, FLIGHT as F, IMPACT, LAYOUT as L, MESS, TIME as T } from './tuning';

const rad = (d: number) => (d * Math.PI) / 180;
/** Tohumlu rastgele: aynı olaylar aynı dağınıklığı verir. */
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface DirectorHooks {
  impact: (seat: number, kind: 'play' | CaptureKind) => void;
  slide: () => void;
}

export class Director {
  /** Koltuk → masadaki yer. */
  places: Place[] = [0, 2];
  private deck: Slot[] = [];
  private hands: Slot[][] = [[], [], [], []];
  private pile: Slot[] = [];
  private won: Slot[][] = [[], [], [], []];
  /** Koltuğun destesine enine konmuş açık kart sayısı. */
  private crossed = [0, 0, 0, 0];
  private rnd = random(7);

  constructor(
    private cards: Cards,
    private rig: CameraRig,
    private fx: ImpactFx,
    private time: Timeline,
    private hooks: DirectorHooks,
  ) {
    this.reset();
  }

  /** Bütün kartlar kapalı, destede. */
  reset() {
    this.rnd = random(7);
    this.deck = [...this.cards.slots];
    this.hands = [[], [], [], []];
    this.won = [[], [], [], []];
    this.pile = [];
    this.crossed.fill(0);
    this.deck.forEach((s, i) => {
      this.cards.setFace(s, null);
      s.inked = i % L.stackLine === 0;
      this.cards.place(s, this.deckPose(i));
    });
    this.fx.clear();
    this.rig.reset();
  }

  show(e: PistiEvent, next?: PistiEvent): Promise<void> {
    switch (e.type) {
      case 'open':
        return this.open(e.cards);
      case 'deal':
        return this.deal(e.hands);
      case 'play': {
        const kind = next?.type === 'capture' ? next.kind : 'play';
        return kind === 'pisti' || kind === 'vale' ? this.slam(e.seat, e.card, kind) : this.play(e.seat, e.card, kind);
      }
      case 'capture':
        return this.collect(e.seat, e.kind !== 'normal', T.collect);
      case 'rest':
        return this.collect(e.seat, false, T.rest);
      default:
        return Promise.resolve();
    }
  }

  // ---------------------------------------------------------------- olaylar

  private open(cards: Card[]) {
    this.reset();
    cards.forEach((c, i) => {
      const s = this.take();
      const last = i === cards.length - 1;
      const to = this.pilePose(this.pile.length, last ? 0.4 : 1.6, last ? 0 : Math.PI);
      this.pile.push(s);
      this.time.at(i * T.openStep, () => {
        if (last) this.cards.setFace(s, c);
        this.cards.fly(s, to, { dur: T.openFly, arc: last ? F.playArc : F.dealArc, bend: F.bend, curve: ease.out });
        this.hooks.slide();
      });
    });
    return this.time.wait((cards.length - 1) * T.openStep + T.openFly);
  }

  private deal(hands: Card[][]) {
    const per = Math.max(...hands.map((h) => h.length));
    let n = 0;
    for (let k = 0; k < per; k++)
      hands.forEach((h, seat) => {
        if (k >= h.length) return;
        const s = this.take();
        const hand = this.hands[seat];
        hand.push(s);
        const at = hand.length - 1;
        this.time.at(n++ * T.dealStep, () => {
          this.cards.fly(s, this.handPose(seat, at, h.length), { dur: T.dealFly, arc: F.dealArc, bend: F.bend, curve: ease.out });
          this.hooks.slide();
        });
      });
    return this.time.wait((n - 1) * T.dealStep + T.dealFly);
  }

  /** Olağan atış; `normal` ise bu kart yeri toplayacak: alttaki kart görünsün diye yana konur. */
  private play(seat: number, card: Card, kind: 'play' | CaptureKind) {
    const s = this.fromHand(seat, card);
    const to = this.pilePose(this.pile.length, 1);
    if (kind === 'normal') to.x += MESS.captureShift;
    this.pile.push(s);
    this.cards.fly(s, to, { dur: T.playFly, arc: F.playArc, bend: F.bend, spin: this.side(rad(F.spin)), curve: ease.inOut });
    this.rig.pushTo(CAMERA.push[kind], T.playFly);
    this.time.at(T.playFly, () => {
      this.impact(seat, kind);
      if (kind === 'play') this.rig.pushBack();
    });
    return this.time.wait(T.playFly + (kind === 'normal' ? T.normalRest : T.playRest));
  }

  /** Pişti ve vale: kart havaya kalkar, kameraya döner, asılı kalır, sertçe iner. */
  private slam(seat: number, card: Card, kind: 'pisti' | 'vale') {
    const t = T[kind];
    const s = this.fromHand(seat, card);
    const to = this.pilePose(this.pile.length, 0.5);
    to.x += MESS.pistiShift;
    to.z += 0.12;
    this.pile.push(s);
    /** İki kartın ortası: kamera ve halka buraya. */
    const mid = to.x / 2;
    const hang = pose({ ...to, x: mid, y: L.feltY + F.hangY, z: to.z + F.hangZ, tilt: rad(F.hangTilt), yaw: this.side(rad(5)), scale: F.hangScale });
    const drift = pose({ ...hang, y: hang.y + 0.22, tilt: hang.tilt + rad(4) });
    this.cards.fly(s, hang, { dur: t.rise, bend: F.bend, spin: this.side(rad(F.spin)), curve: ease.out });
    this.rig.pushTo(CAMERA.push[kind], t.rise + t.hang, mid);
    this.time.at(t.rise, () => this.cards.fly(s, drift, { dur: t.hang, curve: ease.out }));
    this.time.at(t.rise + t.hang, () => this.cards.fly(s, to, { dur: t.slam, curve: ease.in }));
    const hit = t.rise + t.hang + t.slam;
    this.time.at(hit, () => {
      this.rig.shake(CAMERA.shake[kind]);
      this.impact(seat, kind, mid);
    });
    return this.time.wait(hit + t.hold);
  }

  /**
   * Yerdekiler toplanıp koltuğun destesine gider; `cross` ise yerdeki kart enine ve açık konur.
   * Üstteki kart önce çıkıp alta iner (deste ters döner gibi): kartlar yolda birbirinin içinden geçmez.
   */
  private collect(seat: number, cross: boolean, slide: number) {
    const taken = this.pile;
    this.pile = [];
    if (!taken.length) return Promise.resolve();
    taken.forEach((s, i) => {
      const to = pose({ y: L.feltY + 0.03 + i * L.pileStep, flip: s.now.flip });
      this.cards.fly(s, to, { dur: T.gather });
    });
    const shown = cross ? taken[taken.length - 2] : undefined;
    const order = taken.filter((s) => s !== shown).reverse();
    if (shown) order.push(shown);
    const stack = this.won[seat];
    const step = Math.min(T.collectStep, T.collectSpread / order.length);
    let at = T.gather;
    order.forEach((s, i) => {
      const n = stack.length;
      const to = s === shown ? this.crossPose(seat, n) : this.wonPose(seat, n);
      stack.push(s);
      at = T.gather + (s === shown ? T.crossLag : i * step);
      this.time.at(at, () => this.cards.fly(s, to, { dur: slide, arc: F.collectArc, bend: F.bend * 0.6 }));
      this.time.at(at + slide, () => (s.inked = s === shown || n % L.stackLine === 0));
    });
    this.time.at(T.gather, () => {
      this.hooks.slide();
      this.rig.pushBack();
    });
    return this.time.wait(at + slide);
  }

  private impact(seat: number, kind: 'play' | CaptureKind, x = 0) {
    if (IMPACT.ring[kind]) this.fx.hit(kind, x);
    this.hooks.impact(seat, kind);
  }

  // ---------------------------------------------------------------- kart alma

  /** Destenin üstünden bir kart. Deste bittiyse (izleme menüsü) toplananlardan en eskisi. */
  private take(): Slot {
    const s = this.deck.pop() ?? this.won.find((w) => w.length)?.shift() ?? this.pile.shift() ?? this.cards.slots[0];
    this.cards.setFace(s, null);
    s.inked = true;
    return s;
  }

  private fromHand(seat: number, card: Card): Slot {
    const hand = this.hands[seat];
    let s = hand.splice(Math.floor(this.rnd() * hand.length), 1)[0];
    if (!s) {
      s = this.take();
      this.cards.place(s, this.handPose(seat, 0, 1));
    }
    hand.forEach((h, i) => this.cards.fly(h, this.handPose(seat, i, hand.length), { dur: 0.25 }));
    this.cards.setFace(s, card);
    return s;
  }

  // ---------------------------------------------------------------- duruşlar

  /** ±v arası rastgele. */
  private side(v: number) {
    return (this.rnd() * 2 - 1) * v;
  }
  private place(seat: number): Place {
    return this.places[seat] ?? 0;
  }

  private deckPose(i: number): Pose {
    return pose({ x: L.deckX, y: L.feltY + 0.02 + i * L.stackStep, z: L.deckZ, yaw: rad(4), flip: Math.PI, scale: L.deckScale });
  }
  private pilePose(i: number, mess: number, flip = 0): Pose {
    return pose({
      x: this.side(MESS.shift * mess),
      y: L.feltY + 0.03 + i * L.pileStep,
      z: this.side(MESS.shift * mess),
      yaw: this.side(rad(MESS.turn)),
      flip,
    });
  }
  private handPose(seat: number, i: number, n: number): Pose {
    const place = this.place(seat);
    const a = rad(L.fanAngle) * (i - (n - 1) / 2);
    const s = seatSpot(place, Math.sin(a) * L.fanRadius, L.fanInset - (1 - Math.cos(a)) * L.fanRadius);
    return pose({ x: s.x, y: L.feltY + 0.03 + i * 0.03, z: s.z, yaw: placeYaw(place) - a, flip: Math.PI, scale: L.handScale });
  }
  private wonPose(seat: number, i: number): Pose {
    const place = this.place(seat);
    const s = seatSpot(place, -L.wonSide + this.side(0.05), L.wonInset + this.side(0.05));
    return pose({ x: s.x, y: L.feltY + 0.02 + i * L.stackStep, z: s.z, yaw: placeYaw(place) + this.side(rad(5)), flip: Math.PI, scale: L.wonScale });
  }
  /** Enine ve açık: rakamı destenin dışına taşar; her yeni pişti biraz yana. */
  private crossPose(seat: number, i: number): Pose {
    const place = this.place(seat);
    const n = this.crossed[seat]++ % 3;
    const s = seatSpot(place, -L.wonSide - L.crossOut, L.wonInset + n * L.crossStep);
    return pose({ x: s.x, y: L.feltY + 0.02 + i * L.stackStep, z: s.z, yaw: placeYaw(place) + Math.PI / 2, scale: L.wonScale });
  }
}
