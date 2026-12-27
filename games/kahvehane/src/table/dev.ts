// Yalnız geliştirme (dev.html): masayı oyunsuz dener. window.dev üstünden sürülür; ?quality=low, ?seats=2, ?shot=menu.
import type { Card, Suit } from '@pocketplay/cards';
import type { PistiEvent } from '../pisti/types';
import { TableView, type Place, type SeatView, type Shot } from './view';

const q = new URLSearchParams(location.search);
const canvas = document.querySelector('canvas')!;
const font = new FontFace('Lexend', `url(${new URL('../../../../apps/platform/public/fonts/lexend-latin.woff2', import.meta.url)})`, { weight: '100 900' });
document.fonts.add(await font.load());

const view = new TableView(canvas, q.get('quality') === 'low' ? 'low' : 'high');
const COLORS = ['#ff5a36', '#3b9dff', '#ffc23d', '#b06bff'];
const PLACES: Record<number, Place[]> = { 1: [0], 2: [0, 2], 3: [0, 1, 3], 4: [0, 1, 2, 3] };
const n = Number(q.get('seats') ?? 4);
const seats: SeatView[] = PLACES[n].map((place, i) => ({ place, name: `Oyuncu ${i + 1}`, color: COLORS[i], bot: false }));
view.setSeats(seats);
view.setShot((q.get('shot') as Shot) ?? 'table');
await view.ready();

let id = 0;
/** 'S7', 'H11' → kart. */
const card = (t: string): Card => ({ id: id++, s: t[0] as Suit, r: Number(t.slice(1)) });
const cards = (t: string) => t.split(' ').map(card);
const log: string[] = [];
view.onImpact = (e) => log.push(`${e.seat}:${e.kind}`);

const hands = () => seats.map(() => cards('S2 S3 S4 S5'));
const play = (seat: number, t: string): PistiEvent => ({ type: 'play', seat, card: card(t) });
const capture = (seat: number, kind: 'normal' | 'pisti' | 'vale'): PistiEvent => ({ type: 'capture', seat, cards: [], kind });

/** Örnek el: normal toplama, pişti, vale ve ortada kartlar. */
const script: PistiEvent[] = [
  { type: 'open', cards: cards('S2 H5 D9 C7') },
  { type: 'deal', round: 1, rounds: 3, hands: hands() },
  play(0, 'H13'), play(1 % n, 'S9'), play(2 % n, 'D9'), capture(2 % n, 'normal'),
  play(3 % n, 'D10'), play(0, 'H10'), capture(0, 'pisti'),
  play(1 % n, 'S11'), play(2 % n, 'H11'), capture(2 % n, 'vale'),
  play(3 % n, 'C4'), play(0, 'S12'), play(1 % n, 'H1'), play(2 % n, 'D8'),
];

const dev = {
  view, log, script, card, play, capture, seats,
  /** Duvar saatinden bağımsız ilerlet (ekran görüntüsü). */
  step(sec: number, fps = 60) {
    for (let i = 0; i < Math.round(sec * fps); i++) view.frame(1 / fps);
  },
  /** Olayları sonuna kadar hızlı oynat. */
  async run(list: PistiEvent[]) {
    for (let i = 0; i < list.length; i++) {
      let done = false;
      void view.show(list[i], list[i + 1]).then(() => (done = true));
      while (!done) {
        view.frame(1 / 60);
        await Promise.resolve();
        await Promise.resolve();
      }
    }
  },
  /** Gerçek zamanlı döngü. */
  live() {
    let last = performance.now();
    const loop = (t: number) => {
      view.frame(Math.min(0.05, (t - last) / 1000));
      last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  },
};
addEventListener('resize', () => view.resize());
Object.assign(window, { dev });
view.frame(0);
if (q.has('live')) {
  dev.live();
  for (let i = 0; i < script.length; i++) await view.show(script[i], script[i + 1]);
}
