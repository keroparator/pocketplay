// İskambil kâğıdı: tek çizim kaynağı. Telefondaki el ve ana ekrandaki 3D masa aynı yüzü kullanır.
// 3-4 metreden okunsun diye yüz sade: köşede iri rakam, ortada tek büyük simge.
import type { Card, Suit } from '@pocketplay/protocol';

export type { Card, Suit };

/** En / boy. */
export const CARD_RATIO = 5 / 7;
/** Köşe yarıçapı (kart eninin oranı). */
export const CARD_RADIUS = 0.09;

export const CARD_COLORS = {
  paper: '#fff8ec',
  edge: '#e6d6ba',
  red: '#e0343f',
  black: '#22242b',
  back: '#ff5a36',
  backInk: '#fff8ec',
  gold: '#ffc23d',
} as const;

export const isRed = (s: Suit) => s === 'H' || s === 'D';
export const rankText = (r: number) => ({ 1: 'A', 11: 'J', 12: 'Q', 13: 'K' })[r] ?? String(r);
const SUIT_NAME: Record<Suit, string> = { S: 'Maça', H: 'Kupa', D: 'Karo', C: 'Sinek' };
const RANK_NAME: Record<number, string> = { 1: 'as', 11: 'vale', 12: 'kız', 13: 'papaz' };
/** Ekran okuyucu ve kayıt için: "Karo 10", "Kupa vale". */
export const cardName = (c: Card) => `${SUIT_NAME[c.s]} ${RANK_NAME[c.r] ?? c.r}`;

/** Simge yolları, 100×100 kutuda. */
const SUIT_PATH: Record<Suit, string> = {
  H: 'M50 90C22 67 8 51 8 32 8 18 18 9 30 9c9 0 16 5 20 13C54 14 61 9 70 9c12 0 22 9 22 23 0 19-14 35-42 58z',
  D: 'M50 5C59 22 71 37 86 50 71 63 59 78 50 95 41 78 29 63 14 50 29 37 41 22 50 5z',
  S: 'M50 6C62 24 91 38 91 59c0 13-9 21-20 21-7 0-13-3-17-9 1 11 5 18 12 23H34c7-5 11-12 12-23-4 6-10 9-17 9C18 80 9 72 9 59 9 38 38 24 50 6z',
  C: 'M50 6c12 0 21 9 21 20 0 6-2 11-6 15 3-1 6-2 9-2 11 0 20 9 20 20s-9 20-20 20c-8 0-15-4-19-11 1 12 5 20 12 26H33c7-6 11-14 12-26-4 7-11 11-19 11C15 79 6 70 6 59s9-20 20-20c3 0 6 1 9 2-4-4-6-9-6-15C29 15 38 6 50 6z',
};
const CROWN = 'M12 80 6 28 30 48 50 14 70 48 94 28 88 80z';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Kart kutusuna yuvarlak köşeli yol. */
export function cardPath(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, w * CARD_RADIUS);
}

function shape(ctx: Ctx, path: string, cx: number, cy: number, size: number, fill: string) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = fill;
  ctx.fill(new Path2D(path));
  ctx.restore();
}

/** Kartın yüzü. Yazı tipi (Lexend) yüklenmeden çizilirse sistem yazısı görünür: önce `cardFontReady()`. */
export function drawFace(ctx: Ctx, c: Card, x: number, y: number, w: number) {
  const h = w / CARD_RATIO;
  const ink = isRed(c.s) ? CARD_COLORS.red : CARD_COLORS.black;
  ctx.save();
  cardPath(ctx, x, y, w, h);
  ctx.fillStyle = CARD_COLORS.paper;
  ctx.fill();
  ctx.clip();

  const text = rankText(c.r);
  const corner = () => {
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `800 ${w * 0.32}px Lexend, system-ui, sans-serif`;
    // "10" iki hane: köşede aynı eni kaplasın.
    ctx.save();
    ctx.translate(x + w * 0.2, y + w * 0.345);
    if (text.length > 1) ctx.scale(0.74, 1);
    ctx.fillText(text, 0, 0);
    ctx.restore();
    shape(ctx, SUIT_PATH[c.s], x + w * 0.2, y + w * 0.47, w * 0.18, ink);
  };
  corner();
  ctx.save();
  ctx.translate(2 * x + w, 2 * y + h);
  ctx.rotate(Math.PI);
  corner();
  ctx.restore();

  const cx = x + w / 2;
  const cy = y + h / 2;
  if (c.r > 10) {
    // Resimli kart: simge renginde madalyon, taç (vale tek renk, kız ve papaz altın) ve simge.
    ctx.beginPath();
    ctx.arc(cx, cy, w * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = ink;
    ctx.fill();
    shape(ctx, CROWN, cx, cy - w * 0.09, w * (c.r === 11 ? 0.2 : 0.25), c.r === 11 ? CARD_COLORS.paper : CARD_COLORS.gold);
    shape(ctx, SUIT_PATH[c.s], cx, cy + w * 0.11, w * 0.18, CARD_COLORS.paper);
  } else shape(ctx, SUIT_PATH[c.s], cx, cy, w * (c.r === 1 ? 0.52 : 0.44), ink);
  ctx.restore();
}

/** Kartın arkası: mercan zemin, krem çerçeve ve baklava deseni. */
export function drawBack(ctx: Ctx, x: number, y: number, w: number) {
  const h = w / CARD_RATIO;
  ctx.save();
  cardPath(ctx, x, y, w, h);
  ctx.fillStyle = CARD_COLORS.paper;
  ctx.fill();
  ctx.clip();
  const m = w * 0.07;
  ctx.beginPath();
  ctx.roundRect(x + m, y + m, w - 2 * m, h - 2 * m, w * 0.05);
  ctx.fillStyle = CARD_COLORS.back;
  ctx.fill();
  ctx.clip();
  const step = w * 0.2;
  for (let row = 0, py = y + m; py < y + h; row++, py += step / 2)
    for (let px = x + m + (row % 2 ? step / 2 : 0); px < x + w; px += step) shape(ctx, SUIT_PATH.D, px, py, step * 0.42, CARD_COLORS.backInk);
  ctx.restore();
}

/** Kart yazı tipi hazır olunca çözülür (yüklenemezse de çözülür, sistem yazısıyla çizilir). */
export async function cardFontReady(): Promise<void> {
  try {
    await document.fonts.load('800 40px Lexend', 'AJQK0123456789');
  } catch {
    /* sistem yazısı */
  }
}
