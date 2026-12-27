// Pişti kural motoru: çizim, DOM ve zamanlayıcı bilmez. Yalnız olay üretir (types.ts), ekran sırayla oynatır.
import type { Card, Suit } from '@pocketplay/protocol';
import { POINTS } from './tuning.ts';
import type { CaptureKind, PistiEvent, SideScore } from './types.ts';

const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
const JACK = 11;

export interface PistiOptions {
  seats: 2 | 3 | 4;
  /** Yalnız 4 kişide: 0+2'ye karşı 1+3. */
  teams: boolean;
  random?: () => number;
}

export function newDeck(): Card[] {
  return Array.from({ length: 52 }, (_, id) => ({ id, s: SUITS[Math.floor(id / 13)], r: (id % 13) + 1 }));
}

/** Fisher-Yates; diziyi yerinde karar ve geri döndürür. */
export function shuffle<T>(list: T[], random: () => number = Math.random): T[] {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/** `card` atılırsa yer toplanır mı. `top` yerin üst kartı, `size` yerdeki kart sayısı. */
export function captureKind(card: Card, top: Card | undefined, size: number): CaptureKind | null {
  if (!top) return null;
  if (card.r === top.r) return size > 1 ? 'normal' : card.r === JACK ? 'vale' : 'pisti';
  return card.r === JACK ? 'normal' : null;
}

/** Kartın toplayana kazandırdığı puan (pişti ve en çok kart hariç). */
export function cardPoints(c: Card): number {
  if (c.r === 1) return POINTS.ace;
  if (c.r === JACK) return POINTS.jack;
  if (c.r === 2 && c.s === 'C') return POINTS.club2;
  if (c.r === 10 && c.s === 'D') return POINTS.diamond10;
  return 0;
}

export class Pisti {
  readonly seats: number;
  readonly teams: boolean;
  readonly deck: Card[] = [];
  readonly hands: Card[][];
  readonly pile: Card[] = [];
  /** Yerin altındaki kapalı kart sayısı (ilk toplamaya kadar 3). */
  hidden = 0;
  /** Masada herkesin gördüğü kartlar: açık yer kartı, atılanlar ve toplanınca açılan kapalılar. */
  readonly seen: Card[] = [];
  turn: number;
  over = false;
  round = 0;
  readonly rounds: number;
  private random: () => number;
  private won: Card[][];
  private pistis: number[];
  private vales: number[];
  private last: number | null = null;

  constructor(o: PistiOptions, first = 0) {
    this.seats = o.seats;
    this.teams = o.teams && o.seats === 4;
    this.random = o.random ?? Math.random;
    this.turn = first;
    this.rounds = 48 / (4 * o.seats);
    this.hands = Array.from({ length: o.seats }, () => []);
    this.won = Array.from({ length: o.seats }, () => []);
    this.pistis = new Array(o.seats).fill(0);
    this.vales = new Array(o.seats).fill(0);
  }

  start(): PistiEvent[] {
    if (this.round) return [];
    const deck = newDeck();
    // Açık kart vale olamaz: olursa deste yeniden karılır.
    do shuffle(deck, this.random);
    while (deck[3].r === JACK);
    this.deck.push(...deck);
    this.pile.push(...this.deck.splice(0, 4));
    this.hidden = 3;
    this.seen.push(this.pile[3]);
    return [{ type: 'open', cards: [...this.pile] }, this.deal(), { type: 'turn', seat: this.turn }];
  }

  play(seat: number, cardId: number): PistiEvent[] {
    if (this.over || seat !== this.turn) return [];
    const at = this.hands[seat].findIndex((c) => c.id === cardId);
    if (at < 0) return [];
    const kind = this.captures(this.hands[seat][at]);
    const [card] = this.hands[seat].splice(at, 1);
    this.pile.push(card);
    this.seen.push(card);
    const events: PistiEvent[] = [{ type: 'play', seat, card }];
    if (kind) events.push(this.capture(seat, kind));
    this.turn = (seat + 1) % this.seats;
    if (this.hands.some((h) => h.length)) events.push({ type: 'turn', seat: this.turn });
    else if (this.deck.length) events.push(this.deal(), { type: 'turn', seat: this.turn });
    else events.push(...this.finish());
    return events;
  }

  captures(card: Card): CaptureKind | null {
    return captureKind(card, this.pile[this.pile.length - 1], this.pile.length);
  }

  taken(seat: number): number {
    return this.won[seat].length;
  }

  /** Şu anki döküm. "En çok kart" puanı ancak el bitince yazılır. */
  score(): SideScore[] {
    const count = this.teams ? 2 : this.seats;
    const sides = Array.from({ length: count }, (_, side): SideScore => {
      const seats = this.hands.map((_, i) => i).filter((i) => i % count === side);
      const cards = seats.flatMap((i) => this.won[i]);
      const pisti = seats.reduce((n, i) => n + this.pistis[i], 0);
      const vale = seats.reduce((n, i) => n + this.vales[i], 0);
      const sum = (match: (c: Card) => boolean) => cards.filter(match).reduce((n, c) => n + cardPoints(c), 0);
      const points = {
        pisti: pisti * POINTS.pisti,
        vale: vale * POINTS.vale,
        aces: sum((c) => c.r === 1),
        jacks: sum((c) => c.r === JACK),
        club2: sum((c) => c.r === 2 && c.s === 'C'),
        diamond10: sum((c) => c.r === 10 && c.s === 'D'),
        most: 0,
      };
      return { side, seats, cards: cards.length, pisti, vale, points, total: 0, winner: false };
    });
    const most = Math.max(...sides.map((s) => s.cards));
    const leaders = sides.filter((s) => s.cards === most);
    if (this.over && leaders.length === 1) leaders[0].points.most = POINTS.most;
    for (const s of sides) s.total = Object.values(s.points).reduce((a, b) => a + b, 0);
    const best = Math.max(...sides.map((s) => s.total));
    for (const s of sides) s.winner = s.total === best;
    return sides;
  }

  private deal(): PistiEvent {
    this.round++;
    for (const hand of this.hands) hand.push(...this.deck.splice(0, 4));
    return { type: 'deal', round: this.round, rounds: this.rounds, hands: this.hands.map((h) => [...h]) };
  }

  private capture(seat: number, kind: CaptureKind): PistiEvent {
    this.seen.push(...this.pile.slice(0, this.hidden));
    this.hidden = 0;
    const cards = this.pile.splice(0);
    this.won[seat].push(...cards);
    if (kind === 'pisti') this.pistis[seat]++;
    if (kind === 'vale') this.vales[seat]++;
    this.last = seat;
    return { type: 'capture', seat, cards, kind };
  }

  private finish(): PistiEvent[] {
    const events: PistiEvent[] = [];
    if (this.last !== null && this.pile.length) {
      const cards = this.pile.splice(0);
      this.won[this.last].push(...cards);
      this.hidden = 0;
      events.push({ type: 'rest', seat: this.last, cards });
    }
    this.over = true;
    events.push({ type: 'end', score: this.score() });
    return events;
  }
}
