// Pişti'nin kural motoru ile ekran (table/, hud) arasındaki sözleşme. Motor yalnız olay üretir;
// ekran olayları sırayla oynatır. Koltuk numarası oynama sırasıdır (0 … n-1).
import type { Card } from '@pocketplay/protocol';

export type CaptureKind = 'normal' | 'pisti' | 'vale';

export type PistiEvent =
  /** Yere 4 kart; yalnız sonuncusu açık. */
  | { type: 'open'; cards: Card[] }
  /** Herkese 4 kart. round 1'den başlar. */
  | { type: 'deal'; round: number; rounds: number; hands: Card[][] }
  | { type: 'turn'; seat: number }
  | { type: 'play'; seat: number; card: Card }
  /** Yer toplandı: `cards` yerdeki bütün kartlar + (sonda) atılan kart. Hemen önünde aynı kartın `play`i gelir. */
  | { type: 'capture'; seat: number; cards: Card[]; kind: CaptureKind }
  /** Deste bitti, yerde kalanlar son toplayana gider (kimse toplamadıysa bu olay çıkmaz). */
  | { type: 'rest'; seat: number; cards: Card[] }
  | { type: 'end'; score: SideScore[] };

/** Bir tarafın deste sonu dökümü. Eşlide taraf 0: koltuk 0 ve 2, taraf 1: koltuk 1 ve 3; tekte taraf = koltuk. */
export interface SideScore {
  side: number;
  seats: number[];
  /** Toplanan kart sayısı. */
  cards: number;
  /** Adet. */
  pisti: number;
  vale: number;
  /** Puan (adet × değer değil, doğrudan puan). */
  points: { pisti: number; vale: number; aces: number; jacks: number; club2: number; diamond10: number; most: number };
  total: number;
  /** En yüksek toplam (eşitlikte birden çok). */
  winner: boolean;
}
