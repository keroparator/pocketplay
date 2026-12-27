// Deste akışı. Runner olayları sırayla 3B masaya oynatır ve ekranda o an görünen durumu tutar.
// Match kural motorunu, hamle süresini, botları ve telefondaki elleri yönetir. Demo "Anları izle"dir.
// Zaman yalnız tick(dt) ile yürür: duraklatmada her şey durur.
import type { Card, HandView, Suit } from '@pocketplay/protocol';
import { botCard } from './pisti/bot';
import { Pisti } from './pisti/rules';
import { AWAY_THINK_MS, BOT_THINK_MS, TURN_MS } from './pisti/tuning';
import type { PistiEvent, SideScore } from './pisti/types';
import { PLACES, type Person, type SeatCount } from './seats';
import type { SeatView, TableView } from './table/view';

/** Deste bittikten sonra döküm açılmadan önceki bekleme (sn). */
const END_HOLD = 1.4;
export const BOT_COLOR = '#a1a1aa';

/** Masadaki bir koltuk; id boşsa bot. */
export interface Player {
  id: string | null;
  name: string;
  color: string;
  away: boolean;
}

export const bot = (n: number): Player => ({ id: null, name: `Bot ${n}`, color: BOT_COLOR, away: false });

/** Koltuklardakiler; boş koltuklar bot olur. */
export function lineupOf(slots: readonly (Person | null)[]): Player[] {
  let n = 0;
  return slots.map((m) => (m ? { id: m.id, name: m.name, color: m.color, away: !!m.away } : bot(++n)));
}

export const seatViews = (lineup: readonly Player[]): SeatView[] =>
  lineup.map((p, i) => ({ place: PLACES[lineup.length as SeatCount][i], name: p.name, color: p.color, bot: !p.id }));

export class Runner {
  /** Ekranda o ana kadar görünen durum (motor bir adım önde olabilir). */
  hands: Card[][] = [];
  taken: number[] = [];
  pisti: number[] = [];
  vale: number[] = [];
  turn: number | null = null;
  round = 0;
  rounds = 0;
  onEnd: (score: SideScore[]) => void = () => {};

  private queue: PistiEvent[] = [];
  private playing = false;
  private gen = 0;
  private endIn = 0;
  private score: SideScore[] = [];

  constructor(
    protected view: TableView,
    public lineup: Player[],
  ) {
    this.reset();
    view.setSeats(seatViews(lineup));
  }

  protected reset() {
    this.gen++;
    this.queue = [];
    this.playing = false;
    this.endIn = 0;
    this.turn = null;
    this.round = 0;
    const zero = () => this.lineup.map(() => 0);
    this.taken = zero();
    this.pisti = zero();
    this.vale = zero();
    this.hands = this.lineup.map(() => []);
    this.view.clear();
    this.view.setTurn(null);
  }

  add(events: readonly PistiEvent[]) {
    this.queue.push(...events);
    this.pump();
  }

  private pump() {
    if (this.playing) return;
    const e = this.queue.shift();
    if (!e) return this.idle();
    this.playing = true;
    const gen = this.gen;
    this.begin(e);
    // Sıradaki olay da verilir: masa pişti çarpmasını atışın içinde oynatır.
    void this.view.show(e, this.queue[0]).then(() => {
      if (gen !== this.gen) return;
      this.playing = false;
      this.finished(e);
      this.pump();
    });
  }

  /** Olay oynatılmaya başlıyor. */
  protected begin(e: PistiEvent) {
    if (e.type === 'deal') {
      this.round = e.round;
      this.rounds = e.rounds;
      this.hands = e.hands.map((h) => [...h]);
    } else if (e.type === 'play') this.hands[e.seat] = this.hands[e.seat].filter((c) => c.id !== e.card.id);
    else if (e.type === 'turn') this.view.setTurn((this.turn = e.seat));
  }

  /** Olay oynatıldı: kart sayıları ve pişti rozetleri kart yerine vardığında değişir. */
  private finished(e: PistiEvent) {
    if (e.type === 'capture') {
      this.taken[e.seat] += e.cards.length;
      if (e.kind === 'pisti') this.pisti[e.seat]++;
      if (e.kind === 'vale') this.vale[e.seat]++;
    } else if (e.type === 'rest') this.taken[e.seat] += e.cards.length;
    else if (e.type === 'end') {
      this.view.setTurn((this.turn = null));
      this.score = e.score;
      this.endIn = END_HOLD;
    }
  }

  /** Kuyruk boşaldı. */
  protected idle() {}

  tick(dt: number) {
    if (this.endIn > 0 && (this.endIn -= dt) <= 0) this.onEnd(this.score);
  }

  stop() {
    this.reset();
  }
}

export interface MatchOptions {
  lineup: Player[];
  teams: boolean;
  /** İlk oynayan koltuk. */
  first: number;
  /** İnsanların yerine de bot oynasın (doğrudan açılış, test). */
  autoHumans: boolean;
  setHand(pid: string, hand: HandView | null): void;
}

export class Match extends Runner {
  readonly game: Pisti;
  /** Hamlesi beklenen koltuk; olay oynarken null. */
  private waiting: number | null = null;
  private elapsed = 0;
  private think = 0;
  private status = '';
  private sent = new Map<string, string>();
  /** Eller kapandı (döküm ya da çıkış): telefona artık el gitmez. */
  private closed = false;
  private opts: MatchOptions;

  constructor(view: TableView, opts: MatchOptions) {
    super(view, opts.lineup);
    this.opts = opts;
    this.game = new Pisti({ seats: opts.lineup.length as SeatCount, teams: opts.teams }, opts.first);
  }

  start() {
    this.add(this.game.start());
  }

  /** Oyuncunun attığı kart. Geçersizse eli yeniden yollanır. */
  play(pid: string, cardId: number) {
    const seat = this.lineup.findIndex((p) => p.id === pid);
    if (seat < 0) return false;
    if (seat === this.waiting && this.move(seat, cardId)) return true;
    this.send(seat, true);
    return false;
  }

  private move(seat: number, cardId: number) {
    const events = this.game.play(seat, cardId);
    if (!events.length) return false;
    this.waiting = null;
    this.add(events);
    this.sync();
    return true;
  }

  protected begin(e: PistiEvent) {
    super.begin(e);
    if (e.type === 'open' || e.type === 'deal') this.status = 'Kartlar dağıtılıyor';
    else if (e.type === 'turn') this.status = `${this.lineup[e.seat].name} oynuyor`;
    else if (e.type === 'rest' || e.type === 'end') this.status = 'Deste bitti';
    this.sync();
  }

  protected idle() {
    if (this.waiting !== null || this.turn === null || this.game.over) return;
    this.waiting = this.turn;
    this.elapsed = 0;
    this.think = BOT_THINK_MS[0] + Math.random() * (BOT_THINK_MS[1] - BOT_THINK_MS[0]);
    this.sync();
  }

  tick(dt: number) {
    super.tick(dt);
    const seat = this.waiting;
    if (seat === null) return;
    this.elapsed += dt * 1000;
    const p = this.lineup[seat];
    const limit = !p.id || (this.opts.autoHumans && !p.away) ? this.think : p.away ? AWAY_THINK_MS : TURN_MS;
    if (this.elapsed >= limit) this.move(seat, botCard(this.game, seat));
  }

  /** Oyuncu listesi değişti: tamamen ayrılanın yerine bot geçer, dönen oyuncuya eli yeniden gider. */
  setPlayers(players: readonly Person[]) {
    let changed = false;
    this.lineup.forEach((p, i) => {
      if (!p.id) return;
      const now = players.find((x) => x.id === p.id);
      if (now) p.away = !!now.away;
      else {
        let n = 1;
        while (this.lineup.some((x) => x.name === `Bot ${n}`)) n++;
        this.lineup[i] = bot(n);
        changed = true;
      }
    });
    if (changed) this.view.setSeats(seatViews(this.lineup));
    this.sync(true);
  }

  /** Her insan oyuncuya kendi eli; başkasının eli kimseye gitmez. */
  sync(force = false) {
    this.lineup.forEach((_, seat) => this.send(seat, force));
  }

  /** Bütün eller kapanır, kumanda geri döner. */
  close() {
    this.closed = true;
    for (const p of this.lineup) if (p.id) this.opts.setHand(p.id, null);
  }

  private send(seat: number, force: boolean) {
    const p = this.lineup[seat];
    if (!p.id || this.closed) return;
    const turn = seat === this.waiting;
    const hand: HandView = {
      cards: this.hands[seat],
      turn,
      hint: turn ? 'Sıra sende' : this.status,
      glow: turn ? this.hands[seat].filter((c) => this.game.captures(c)).map((c) => c.id) : [],
    };
    // Kalan süre karşılaştırmaya girmez: telefon kendi sayar.
    const key = JSON.stringify(hand);
    if (!force && this.sent.get(p.id) === key) return;
    this.sent.set(p.id, key);
    if (turn) {
      hand.total = TURN_MS;
      hand.left = Math.max(0, TURN_MS - this.elapsed);
    }
    this.opts.setHand(p.id, hand);
  }

  stop() {
    this.waiting = null;
    super.stop();
  }
}

// ------------------------------------------------------------------ anları izle

export const MOMENTS = [
  { key: 'play', label: 'Kart atma' },
  { key: 'take', label: 'Yerden alma' },
  { key: 'pisti', label: 'Pişti' },
  { key: 'vale', label: 'Vale piştisi' },
  { key: 'end', label: 'Deste sonu' },
] as const;
export type Moment = (typeof MOMENTS)[number]['key'];

const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
/** Motorla aynı kimlik düzeni: takım sırası × 13 + (değer − 1). */
const c = (r: number, s: Suit): Card => ({ id: SUITS.indexOf(s) * 13 + r - 1, s, r });

const FLOOR = [c(3, 'S'), c(9, 'H'), c(12, 'D'), c(5, 'C')];
const HANDS = [
  [c(8, 'S'), c(11, 'H'), c(2, 'C'), c(13, 'D')],
  [c(5, 'H'), c(7, 'D'), c(11, 'S'), c(4, 'C')],
  [c(7, 'S'), c(11, 'D'), c(10, 'D'), c(1, 'H')],
  [c(6, 'C'), c(2, 'H'), c(9, 'S'), c(4, 'D')],
];
const turn = (seat: number): PistiEvent => ({ type: 'turn', seat });
const play = (seat: number, card: Card): PistiEvent => ({ type: 'play', seat, card });
const take = (seat: number, cards: Card[], kind: 'normal' | 'pisti' | 'vale'): PistiEvent => ({ type: 'capture', seat, cards, kind });

/** Vale ile yeri süpürüp boş masa bırakır (pişti anlarının hazırlığı). */
const SWEEP: PistiEvent[] = [turn(0), play(0, HANDS[0][1]), take(0, [...FLOOR, HANDS[0][1]], 'normal')];

const score = (side: number, cards: number, p: Partial<SideScore['points']>): SideScore => {
  const points = { pisti: 0, vale: 0, aces: 0, jacks: 0, club2: 0, diamond10: 0, most: 0, ...p };
  const total = Object.values(points).reduce((a, b) => a + b, 0);
  return { side, seats: [side], cards, pisti: points.pisti / 10, vale: points.vale / 20, points, total, winner: false };
};
const DEMO_SCORE = [
  score(0, 19, { pisti: 20, aces: 2, jacks: 1, most: 3 }),
  score(1, 11, { vale: 20, aces: 1, jacks: 2, club2: 2 }),
  score(2, 14, { pisti: 10, aces: 1, diamond10: 3 }),
  score(3, 8, { jacks: 1 }),
];
const BEST = Math.max(...DEMO_SCORE.map((s) => s.total));
for (const s of DEMO_SCORE) s.winner = s.total === BEST;

const SCRIPTS: Record<Moment, PistiEvent[]> = {
  play: [turn(0), play(0, HANDS[0][0]), turn(1), play(1, HANDS[1][1]), turn(2)],
  take: [turn(1), play(1, HANDS[1][0]), take(1, [...FLOOR, HANDS[1][0]], 'normal'), turn(2)],
  pisti: [...SWEEP, turn(1), play(1, HANDS[1][1]), turn(2), play(2, HANDS[2][0]), take(2, [HANDS[1][1], HANDS[2][0]], 'pisti'), turn(3)],
  vale: [...SWEEP, turn(1), play(1, HANDS[1][2]), turn(2), play(2, HANDS[2][1]), take(2, [HANDS[1][2], HANDS[2][1]], 'vale'), turn(3)],
  end: [turn(0), play(0, HANDS[0][0]), { type: 'rest', seat: 1, cards: [...FLOOR, HANDS[0][0]] }, { type: 'end', score: DEMO_SCORE }],
};

export class Demo extends Runner {
  constructor(view: TableView) {
    super(view, lineupOf([null, null, null, null]));
  }

  show(moment: Moment) {
    this.reset();
    this.add([{ type: 'open', cards: FLOOR }, { type: 'deal', round: 1, rounds: 3, hands: HANDS }, ...SCRIPTS[moment]]);
  }
}
