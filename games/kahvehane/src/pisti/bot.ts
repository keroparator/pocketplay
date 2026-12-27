// Pişti botu (orta seviye). Dürüstlük sınırı `look`: motordan yalnız orada okunur ve yalnız gerçek bir
// oyuncunun bildiği şeyler alınır. Karar (`choose`) motoru hiç görmez.
import type { Card } from '@pocketplay/protocol';
import { captureKind, cardPoints, type Pisti } from './rules.ts';

interface View {
  hand: Card[];
  /** Yerin üst kartı ve yerdeki kart sayısı. */
  top: Card | undefined;
  size: number;
  /** Yerdeki açık kartlar (kapalı 3 kart yok). */
  open: Card[];
  /** Bugüne kadar açıkta görülen kartlar. */
  seen: Card[];
}

/** Başka eller, deste ve kapalı kartlar buradan geçmez. */
function look(g: Pisti, seat: number): View {
  return {
    hand: [...g.hands[seat]],
    top: g.pile[g.pile.length - 1],
    size: g.pile.length,
    open: g.pile.slice(g.hidden),
    seen: [...g.seen],
  };
}

function worth(card: Card, v: View): number {
  const kind = captureKind(card, v.top, v.size);
  if (kind === 'vale') return 200;
  if (kind === 'pisti') return 100;
  const jack = card.r === 11;
  if (kind) {
    const points = v.open.reduce((n, c) => n + cardPoints(c), cardPoints(card));
    // Valeyi küçük ve puansız yere harcama.
    if (jack && v.size < 4 && points - cardPoints(card) === 0) return -15;
    return 10 + points * 6 + v.size * (jack ? 1.5 : 2);
  }
  // Kart yerde kalacak: aynı sayıdan dışarıda ne kadar az varsa rakibin alması o kadar zor.
  const known = [...v.seen, ...v.hand].filter((c) => c.r === card.r);
  const unseen = 4 - new Set(known.map((c) => c.id)).size;
  // Boş yere vale bırakmak valeyi harcar, üstelik vale piştisi riski var.
  if (jack) return -25 - unseen * 3;
  return -cardPoints(card) * 5 - unseen * (v.size ? 1.5 : 4);
}

function choose(v: View, random: () => number): number {
  let best = v.hand[0];
  let top = -Infinity;
  for (const card of v.hand) {
    // Küçük rastgelelik: hep aynı oynamasın.
    const score = worth(card, v) + random() * 3;
    if (score > top) [best, top] = [card, score];
  }
  return best.id;
}

/** Sırası gelen botun atacağı kartın id'si. Elde kart olmalı. */
export function botCard(g: Pisti, seat: number, random: () => number = Math.random): number {
  return choose(look(g, seat), random);
}
