// Telefondaki kart eli: altta yelpaze, yukarı fırlatınca ya da iki kez dokununca kart atılır.
// Kartlar Preact dışında yönetilir (CardFan): parmak hareketi doğrudan DOM'a yazılır.
import './hand.css';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { CARD_RATIO, cardFontReady, cardName, drawFace } from '@pocketplay/cards';
import { PLAYER_COLORS, type Card, type HandView, type PlayerInfo, type Suit } from '@pocketplay/protocol';
import { buzz } from './session';
import { PadScreen } from './gamepad';

/** Bu kadar yukarıda bırakılan kart atılır (px). */
const PLAY_DIST = 70;
/** Daha kısa mesafede, bu hızın (px/ms) üstündeki yukarı fırlatma da atar. */
const PLAY_SPEED = 0.6;
const FLICK_MIN = 24;
/** Bundan az oynayan parmak dokunma sayılır. */
const TAP_SLOP = 10;
/** Hız bu son dilimden ölçülür (ms). */
const SPEED_MS = 90;
/** Oyun bu sürede kartı elden çıkarmazsa kart geri gelir. */
const PENDING_MS = 1500;
const FLY_MS = 320;
const DEAL_STEP_MS = 70;
/** Seçili kartın kalkma payı, yelpaze uçlarının düşme payı, alt ve yan boşluk (px). */
const LIFT = 24;
const DROP = 14;
const BOTTOM = 10;
const SIDE = 16;
const MAX_CARD_H = 300;

interface Pose {
  x: number;
  y: number;
  a: number;
}
interface Item {
  card: Card;
  el: HTMLDivElement;
  pose: Pose;
}
interface Drag {
  id: number;
  pointer: number;
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  moved: boolean;
  trail: { y: number; t: number }[];
}

const place = (p: Pose, dx = 0, dy = 0) => `translate(${(p.x + dx).toFixed(1)}px, ${(p.y + dy).toFixed(1)}px) rotate(${p.a.toFixed(1)}deg)`;

class CardFan {
  private items = new Map<number, Item>();
  private hand: HandView | null = null;
  private paused = false;
  private selected: number | null = null;
  private drag: Drag | null = null;
  /** Atılıp oyundan yanıt beklenen kartlar. */
  private pending = new Map<number, ReturnType<typeof setTimeout>>();
  private w = 0;
  private h = 0;
  private alive = true;
  private ro: ResizeObserver;

  constructor(
    private root: HTMLElement,
    private head: HTMLElement,
    private onPlay: () => (card: number) => void,
  ) {
    this.ro = new ResizeObserver(() => {
      this.cancel();
      this.layout();
    });
    this.ro.observe(root);
    root.addEventListener('pointerdown', this.onBackground);
    void cardFontReady().then(() => {
      if (this.alive) for (const it of this.items.values()) this.draw(it);
    });
  }

  destroy() {
    this.alive = false;
    this.ro.disconnect();
    this.root.removeEventListener('pointerdown', this.onBackground);
    this.pending.forEach(clearTimeout);
    for (const it of this.items.values()) it.el.remove();
  }

  private get canPlay() {
    return !!this.hand?.turn && !this.paused && !this.pending.size;
  }

  update(hand: HandView, paused: boolean) {
    this.hand = hand;
    this.paused = paused;
    const ids = new Set(hand.cards.map((c) => c.id));
    for (const [id, it] of this.items) {
      if (ids.has(id)) continue;
      this.items.delete(id);
      const t = this.pending.get(id);
      if (t !== undefined) {
        // Uçuşu yarıda kesme.
        clearTimeout(t);
        this.pending.delete(id);
        setTimeout(() => it.el.remove(), FLY_MS);
      } else it.el.remove();
    }
    const fresh: Item[] = [];
    for (const card of hand.cards) {
      const old = this.items.get(card.id);
      if (!old) {
        const it = this.create(card);
        this.items.set(card.id, it);
        fresh.push(it);
      } else if (old.card.s !== card.s || old.card.r !== card.r) {
        old.card = card;
        old.el.setAttribute('aria-label', cardName(card));
        this.draw(old);
      }
    }
    // Atılamıyorsa süren sürükleme ve seçim düşer.
    if (!hand.turn || paused) {
      this.cancel();
      this.selected = null;
    }
    this.root.dataset.turn = hand.turn ? '1' : '0';
    this.layout(fresh);
  }

  private create(card: Card): Item {
    const el = document.createElement('div');
    el.className = 'hcard';
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', cardName(card));
    el.tabIndex = 0;
    el.dataset.id = String(card.id);
    el.append(document.createElement('canvas'));
    el.addEventListener('pointerdown', (e) => this.onDown(e, card.id));
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('lostpointercapture', this.onCancel);
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (this.canPlay && !e.repeat) this.tap(card.id);
    });
    this.root.append(el);
    return { card, el, pose: { x: 0, y: 0, a: 0 } };
  }

  private draw({ el, card }: Item) {
    if (!this.w) return;
    const canvas = el.firstChild as HTMLCanvasElement;
    const dpr = Math.min(3, devicePixelRatio || 1);
    canvas.width = Math.round(this.w * dpr);
    canvas.height = Math.round(this.h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(dpr, dpr);
    drawFace(ctx, card, 0, 0, this.w);
  }

  /** Yelpazeyi diz. `fresh`: yeni dağıtılan kartlar alttan sırayla girer. */
  private layout(fresh: Item[] = []) {
    const hand = this.hand;
    if (!hand) return;
    const css = getComputedStyle(this.root);
    const left = parseFloat(css.paddingLeft) || 0;
    const width = this.root.clientWidth - left - (parseFloat(css.paddingRight) || 0);
    const bottom = this.root.clientHeight - (parseFloat(css.paddingBottom) || 0) - BOTTOM;
    const top = this.head.offsetTop + this.head.offsetHeight + 8;
    const list = hand.cards.flatMap((c) => (this.pending.has(c.id) ? [] : [this.items.get(c.id)!]));
    // Kart boyu elin tamamına göre: kart atılınca kalanlar büyüyüp küçülmesin.
    const n = Math.max(hand.cards.length, 4);
    // Kalabalık elde her kartın köşesi (enin ~%36'sı) açıkta kalacak kadar küçülür.
    // Kalabalık elde uçtaki kartlar dönük: yanda onlara da yer kalsın.
    const edge = n > 6 ? 2.5 * SIDE : SIDE;
    const h = Math.floor(Math.max(80, Math.min(MAX_CARD_H, bottom - top - LIFT - DROP, (width - 2 * edge) / (1 + (n - 1) * 0.36) / CARD_RATIO)));
    const w = Math.round(h * CARD_RATIO);
    const resized = w !== this.w;
    this.w = w;
    this.h = h;
    const count = list.length;
    const step = count > 1 ? Math.min(w * 0.86, (width - 2 * edge - w) / (count - 1)) : 0;
    const turnStep = count > 1 ? Math.min(3.5, 22 / (count - 1)) : 0;
    const mid = (count - 1) / 2;
    list.forEach((it, i) => {
      const k = mid ? (i - mid) / mid : 0;
      const sel = it.card.id === this.selected;
      it.pose = {
        x: left + width / 2 - w / 2 + (i - mid) * step,
        y: bottom - h - DROP + DROP * k * k * Math.min(1, count / 4) - (sel ? LIFT : 0),
        a: (i - mid) * turnStep,
      };
      const el = it.el;
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
      el.style.setProperty('--cw', `${w}px`);
      el.style.zIndex = String(i + 1);
      el.toggleAttribute('data-sel', sel);
      el.toggleAttribute('data-glow', !!hand.glow?.includes(it.card.id));
      el.setAttribute('aria-pressed', String(sel));
      el.setAttribute('aria-disabled', String(!this.canPlay));
      if (resized || fresh.includes(it)) this.draw(it);
    });
    fresh.forEach((it) => {
      it.el.style.transition = 'none';
      it.el.style.transform = place(it.pose, 0, this.h + BOTTOM + DROP + LIFT);
    });
    if (fresh.length) void this.root.offsetWidth; // başlangıç konumu uygulansın
    list.forEach((it) => {
      const d = fresh.indexOf(it);
      it.el.style.transition = '';
      it.el.style.transitionDelay = d > 0 ? `${d * DEAL_STEP_MS}ms` : '';
      if (this.drag?.id === it.card.id && this.drag.moved) return;
      it.el.style.transform = place(it.pose);
    });
  }

  private onDown(e: PointerEvent, id: number) {
    if (this.drag || !this.canPlay || e.button > 0) return;
    e.preventDefault();
    const el = this.items.get(id)!.el;
    el.setPointerCapture(e.pointerId);
    el.style.transitionDelay = '';
    this.drag = { id, pointer: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, trail: [{ y: e.clientY, t: e.timeStamp }] };
  }

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || d.pointer !== e.pointerId) return;
    d.dx = e.clientX - d.x0;
    d.dy = e.clientY - d.y0;
    d.trail.push({ y: e.clientY, t: e.timeStamp });
    while (d.trail.length > 2 && e.timeStamp - d.trail[0].t > SPEED_MS) d.trail.shift();
    if (!d.moved && Math.hypot(d.dx, d.dy) < TAP_SLOP) return;
    const it = this.items.get(d.id);
    if (!it) return;
    if (!d.moved) {
      d.moved = true;
      it.el.toggleAttribute('data-drag', true);
      it.el.style.zIndex = '100';
    }
    it.el.style.transform = place(it.pose, d.dx, d.dy);
  };

  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    if (!d || d.pointer !== e.pointerId) return;
    this.drag = null;
    this.items.get(d.id)?.el.removeAttribute('data-drag');
    if (!this.canPlay) return this.layout();
    if (!d.moved) return this.tap(d.id);
    const up = d.y0 - e.clientY;
    const first = d.trail[0];
    // Parmak durduktan sonra bırakılırsa son dilim uzar ve hız düşer.
    const speed = (first.y - e.clientY) / Math.max(16, e.timeStamp - first.t);
    if (up > PLAY_DIST || (up > FLICK_MIN && speed > PLAY_SPEED)) this.play(d.id, d.dx);
    else this.layout();
  };

  private onCancel = (e: PointerEvent) => {
    if (this.drag?.pointer !== e.pointerId) return;
    this.cancel();
    this.layout();
  };

  /** Sürüklemeyi bırak (kart yerine döner; dizmek çağıranda). */
  private cancel() {
    if (!this.drag) return;
    this.items.get(this.drag.id)?.el.removeAttribute('data-drag');
    this.drag = null;
  }

  private onBackground = (e: PointerEvent) => {
    if (this.selected === null || (e.target as Element).closest('.hcard')) return;
    this.selected = null;
    this.layout();
  };

  private tap(id: number) {
    if (this.selected === id) return this.play(id, 0);
    this.selected = id;
    buzz(12);
    this.layout();
  }

  private play(id: number, dx: number) {
    const it = this.items.get(id);
    if (!it) return;
    this.selected = null;
    it.el.toggleAttribute('data-gone', true);
    it.el.removeAttribute('data-sel');
    it.el.style.zIndex = '100';
    it.el.style.transform = place({ x: it.pose.x + dx * 1.4, y: -this.h - 40, a: it.pose.a / 2 });
    this.pending.set(
      id,
      setTimeout(() => {
        this.pending.delete(id);
        it.el.removeAttribute('data-gone');
        this.layout();
      }, PENDING_MS),
    );
    buzz(30);
    this.onPlay()(id);
    this.layout();
  }
}

export function HandScreen({ hand, paused, onPlay }: { hand: HandView; paused: boolean; onPlay: (card: number) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const fan = useRef<CardFan | null>(null);
  const play = useRef(onPlay);
  play.current = onPlay;

  useEffect(() => {
    fan.current = new CardFan(root.current!, head.current!, () => play.current);
    return () => fan.current?.destroy();
  }, []);
  useEffect(() => fan.current?.update(hand, paused), [hand, paused]);

  // Sıra gelince kısa titreşim.
  useEffect(() => {
    if (hand.turn) buzz([40, 60, 40]);
  }, [hand.turn]);

  // Her yeni el süre çubuğunu kalan yerden yeniden başlatır (anahtar değişir).
  const seq = useRef(0);
  const barKey = useMemo(() => ++seq.current, [hand]);
  const timed = !!hand.total && hand.left !== undefined;

  return (
    <div class="hand" ref={root}>
      <div class="hand-head" ref={head}>
        <p class={`hand-hint${hand.turn ? ' turn' : ''}`} role="status">
          {hand.hint}
        </p>
        <div class={`hand-time${hand.turn ? ' turn' : ''}${paused ? ' paused' : ''}`} style={{ visibility: timed ? 'visible' : 'hidden' }} aria-hidden="true">
          {timed && (
            <i key={barKey} style={{ '--from': Math.min(1, Math.max(0, hand.left! / hand.total!)), animationDuration: `${Math.max(0, hand.left!)}ms` }} />
          )}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ ağsız önizleme

const DEMO_SUITS: Suit[] = ['H', 'S', 'D', 'C'];
const DEMO_RANKS = [10, 11, 1, 7, 12, 2, 13, 5, 9, 3, 8, 4, 6];

/** play.html?demo=hand: atılan kart elden çıkar, el bitince yeniden dağıtılır. */
export function HandDemo({ q }: { q: URLSearchParams }) {
  const n = Math.min(13, Math.max(1, Number(q.get('n') ?? 4) || 4));
  const turn = q.get('turn') !== '0';
  const deal = (from: number): Card[] => DEMO_RANKS.slice(0, n).map((r, i) => ({ id: from + i, r, s: DEMO_SUITS[i % 4] }));
  const [cards, setCards] = useState(() => deal(0));
  const [paused, setPaused] = useState(q.get('paused') === '1');
  const round = useRef(0);
  useEffect(() => {
    document.body.dataset.phase = 'game';
  }, []);
  useEffect(() => {
    if (cards.length) return;
    const t = setTimeout(() => setCards(deal(100 * ++round.current)), 700);
    return () => clearTimeout(t);
  }, [cards]);
  const hand = useMemo<HandView>(
    () => ({ cards, turn, hint: turn ? 'Sıra sende' : 'Mert oynuyor', glow: cards.filter((c) => c.r === 11).map((c) => c.id), left: 14_000, total: 20_000 }),
    [cards, turn],
  );
  const me: PlayerInfo = { id: 'demo', name: 'Önizleme', color: PLAYER_COLORS[0], ready: true, admin: true, connected: true, link: 'p2p', rtt: 12 };
  return (
    <PadScreen
      me={me}
      link="p2p"
      look={{ on: false, layout: 'dpad' }}
      sys="on"
      paused={paused}
      onPad={() => {}}
      onSys={(a) => setPaused(a === 'open')}
      body={
        <HandScreen
          hand={hand}
          paused={paused}
          onPlay={(card) => {
            (window as unknown as { __hand: unknown }).__hand = { played: card };
            if (q.get('reject') !== '1') setTimeout(() => setCards((list) => list.filter((c) => c.id !== card)), 120);
          }}
        />
      }
    />
  );
}
