import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Card, Suit } from '@pocketplay/protocol';
import { botCard } from '../src/pisti/bot.ts';
import { newDeck, Pisti, shuffle, type PistiOptions } from '../src/pisti/rules.ts';
import type { PistiEvent } from '../src/pisti/types.ts';

/** Tohumlu rastgele (mulberry32). */
function seeded(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DECK = newDeck();
const card = (r: number, s: Suit = 'S'): Card => DECK.find((c) => c.r === r && c.s === s)!;
const types = (events: PistiEvent[]) => events.map((e) => e.type);

/** Elle kurulmuş durum: eller, yer ve deste. */
function setup(hands: Card[][], pile: Card[], deck: Card[] = [], o: Partial<PistiOptions> = {}): Pisti {
  const g = new Pisti({ seats: hands.length as 2 | 3 | 4, teams: false, ...o });
  hands.forEach((h, i) => g.hands[i].push(...h));
  g.pile.push(...pile);
  g.deck.push(...deck);
  return g;
}
/** El bitmesin diye herkese fazladan kart. */
const spare = () => [card(3, 'H'), card(4, 'H')];

test('deste: 52 tek kart, karma kart kaybetmez', () => {
  assert.equal(new Set(DECK.map((c) => c.id)).size, 52);
  assert.equal(new Set(DECK.map((c) => c.s + c.r)).size, 52);
  assert.deepEqual(shuffle(newDeck(), seeded(1)).map((c) => c.id).sort((a, b) => a - b), DECK.map((c) => c.id));
});

test('başlangıç: yere 4, herkese 4, sıra başlayan koltukta', () => {
  for (const [seats, rounds] of [[2, 6], [3, 4], [4, 3]] as const) {
    const g = new Pisti({ seats, teams: false, random: seeded(seats) }, 1);
    const events = g.start();
    assert.deepEqual(types(events), ['open', 'deal', 'turn']);
    assert.deepEqual(events[2], { type: 'turn', seat: 1 });
    assert.equal(g.pile.length, 4);
    assert.ok(g.hands.every((h) => h.length === 4));
    assert.equal(g.round, 1);
    assert.equal(g.rounds, rounds);
  }
});

test('açık kart vale olamaz', () => {
  for (let i = 0; i < 500; i++) {
    const g = new Pisti({ seats: 2, teams: false, random: seeded(i) });
    g.start();
    assert.notEqual(g.pile[3].r, 11);
  }
});

test('geçersiz hamle bir şey değiştirmez', () => {
  const g = new Pisti({ seats: 2, teams: false, random: seeded(5) });
  assert.deepEqual(g.play(0, 0), []);
  g.start();
  const before = JSON.stringify(g);
  assert.deepEqual(g.play(1, g.hands[1][0].id), []);
  assert.deepEqual(g.play(0, g.hands[1][0].id), []);
  assert.deepEqual(g.play(0, 99), []);
  assert.equal(JSON.stringify(g), before);
});

test('toplamayan kart yerde kalır', () => {
  const g = setup([[card(5), ...spare()], spare()], [card(9)]);
  assert.equal(g.captures(card(5)), null);
  assert.deepEqual(types(g.play(0, card(5).id)), ['play', 'turn']);
  assert.equal(g.pile.length, 2);
  assert.equal(g.turn, 1);
});

test('aynı sayı yeri toplar, atılan kart sonda', () => {
  const g = setup([[card(9, 'H'), ...spare()], spare()], [card(5), card(9)]);
  const events = g.play(0, card(9, 'H').id);
  assert.deepEqual(types(events), ['play', 'capture', 'turn']);
  assert.deepEqual(events[1], { type: 'capture', seat: 0, kind: 'normal', cards: [card(5), card(9), card(9, 'H')] });
  assert.equal(g.pile.length, 0);
  assert.equal(g.taken(0), 3);
});

test('boş yerde hiçbir kart toplamaz', () => {
  const g = setup([[card(11), ...spare()], spare()], []);
  assert.equal(g.captures(card(11)), null);
});

test('pişti, vale piştisi ve tek karta vale', () => {
  const cases = [
    { pile: card(9), play: card(9, 'H'), kind: 'pisti', total: 10 },
    // 20 + iki valenin kart puanı
    { pile: card(11), play: card(11, 'H'), kind: 'vale', total: 22 },
    { pile: card(9), play: card(11, 'H'), kind: 'normal', total: 1 },
  ] as const;
  for (const c of cases) {
    const g = setup([[c.play, ...spare()], spare()], [c.pile]);
    assert.equal(g.captures(c.play), c.kind);
    g.play(0, c.play.id);
    assert.equal(g.score()[0].total, c.total);
  }
});

test('vale dolu yeri toplar; üstte vale olsa da pişti sayılmaz', () => {
  const g = setup([[card(11), ...spare()], spare()], [card(5), card(11, 'H')]);
  assert.equal(g.captures(card(11)), 'normal');
});

test('kart puanları', () => {
  const g = setup([[card(11), ...spare()], spare()], [card(1), card(2, 'C'), card(10, 'D'), card(2, 'H'), card(10)]);
  g.play(0, card(11).id);
  const s = g.score()[0];
  assert.deepEqual(s.points, { pisti: 0, vale: 0, aces: 1, jacks: 1, club2: 2, diamond10: 3, most: 0 });
  assert.equal(s.total, 7);
  assert.equal(s.cards, 6);
  assert.ok(s.winner && !g.score()[1].winner);
});

test('eller boşalınca yeni dağıtım', () => {
  const g = setup([[card(5)], [card(6)]], [], DECK.slice(13, 21));
  assert.deepEqual(types(g.play(0, card(5).id)), ['play', 'turn']);
  const events = g.play(1, card(6).id);
  assert.deepEqual(types(events), ['play', 'deal', 'turn']);
  assert.ok(g.hands.every((h) => h.length === 4));
  assert.equal(g.deck.length, 0);
});

test('son kart: kalanlar son toplayana, en çok kart 3 puan', () => {
  const g = setup([[card(9, 'H'), card(3)], [card(5), card(6)]], [card(9)]);
  g.play(0, card(9, 'H').id);
  g.play(1, card(5).id);
  g.play(0, card(3).id);
  const events = g.play(1, card(6).id);
  assert.deepEqual(types(events), ['play', 'rest', 'end']);
  assert.deepEqual(events[1], { type: 'rest', seat: 0, cards: [card(5), card(3), card(6)] });
  assert.ok(g.over);
  assert.equal(g.score()[0].points.most, 3);
  assert.deepEqual(g.play(0, card(3).id), []);
});

test('kimse toplamadıysa rest yok; kart eşitliğinde en çok puanı yok', () => {
  const none = setup([[card(3)], [card(4)]], []);
  none.play(0, card(3).id);
  assert.deepEqual(types(none.play(1, card(4).id)), ['play', 'end']);
  assert.ok(none.score().every((s) => s.points.most === 0));

  const tie = setup([[card(9, 'H'), card(8, 'H')], [card(5, 'H'), card(8)]], [card(2), card(9)]);
  tie.play(0, card(9, 'H').id);
  tie.play(1, card(5, 'H').id);
  tie.play(0, card(8, 'H').id);
  tie.play(1, card(8).id);
  assert.deepEqual(tie.score().map((s) => [s.cards, s.points.most]), [[3, 0], [3, 0]]);
});

test('eşli: 0+2 ve 1+3 toplanır; teams 4 kişiden azında yok sayılır', () => {
  const hands = [[card(9, 'H'), ...spare()], [card(3), card(1)], [card(1, 'H'), ...spare()], spare()];
  const g = setup(hands, [card(9)], [], { teams: true });
  g.play(0, card(9, 'H').id);
  g.play(1, card(3).id);
  g.pile.splice(0, g.pile.length, card(1, 'D'));
  g.play(2, card(1, 'H').id);
  const [a, b] = g.score();
  assert.equal(g.score().length, 2);
  assert.deepEqual([a.seats, b.seats], [[0, 2], [1, 3]]);
  assert.equal(a.cards, 4);
  assert.equal(a.pisti, 2);
  assert.equal(a.total, 22);
  assert.equal(new Pisti({ seats: 3, teams: true }).score().length, 3);
});

test('rastgele tam oyunlar', () => {
  const variants = [[2, false], [3, false], [4, false], [4, true]] as const;
  for (const [seats, teams] of variants) {
    for (let n = 0; n < 300; n++) {
      const random = seeded(n * 10 + seats + (teams ? 5 : 0));
      const g = new Pisti({ seats, teams, random }, n % seats);
      const events = g.start();
      assert.notEqual(g.pile[3].r, 11);
      let plays = 0;
      while (!g.over) {
        const hand = g.hands[g.turn];
        if (random() < 0.2) {
          const before = JSON.stringify(g);
          assert.deepEqual(g.play((g.turn + 1) % seats, hand[0].id), []);
          assert.deepEqual(g.play(g.turn, -1), []);
          assert.equal(JSON.stringify(g), before);
        }
        events.push(...g.play(g.turn, hand[Math.floor(random() * hand.length)].id));
        assert.ok(++plays <= 48);
      }
      assert.equal(plays, 48);
      assert.equal(events.filter((e) => e.type === 'deal').length, g.rounds);
      const collected = events.flatMap((e) => (e.type === 'capture' || e.type === 'rest' ? e.cards : []));
      const captured = events.some((e) => e.type === 'capture');
      assert.equal(new Set(collected.map((c) => c.id)).size, collected.length);
      assert.equal(collected.length + g.pile.length, 52);
      assert.equal(g.pile.length, captured ? 0 : 52);
      const score = g.score();
      const sum = (f: (s: (typeof score)[number]) => number) => score.reduce((t, s) => t + f(s), 0);
      assert.equal(sum((s) => s.cards), collected.length);
      if (captured) {
        assert.equal(sum((s) => s.points.aces), 4);
        assert.equal(sum((s) => s.points.jacks), 4);
        assert.equal(sum((s) => s.points.club2), 2);
        assert.equal(sum((s) => s.points.diamond10), 3);
      }
      assert.deepEqual(events.at(-1), { type: 'end', score });
    }
  }
});

test('bot kuralları: pişti yapar, küçük yere vale harcamaz', () => {
  const pisti = setup([[card(5), card(9, 'H'), card(11)], spare()], [card(9)]);
  const keep = setup([[card(11), card(5)], spare()], [card(9)]);
  for (let i = 0; i < 50; i++) {
    assert.equal(botCard(pisti, 0, seeded(i)), card(9, 'H').id);
    assert.equal(botCard(keep, 0, seeded(i)), card(5).id);
  }
});

test('bot başka eli, desteyi ve kapalı kartları okumaz', () => {
  for (let i = 0; i < 100; i++) {
    const g = new Pisti({ seats: 2, teams: false, random: seeded(i) });
    g.start();
    const chosen = botCard(g, 0, seeded(i));
    // Gizli bilgileri boz: karar değişmemeli.
    g.hands[1].splice(0);
    g.deck.splice(0);
    g.pile.splice(0, 3, card(1), card(11), card(10, 'D'));
    assert.equal(botCard(g, 0, seeded(i)), chosen);
  }
});

test('bot rastgele oyuncuyu açık farkla yener', () => {
  const games = 600;
  let wins = 0;
  for (let n = 0; n < games; n++) {
    const random = seeded(1000 + n);
    const g = new Pisti({ seats: 2, teams: false, random }, n % 2);
    g.start();
    while (!g.over) {
      const hand = g.hands[g.turn];
      g.play(g.turn, g.turn === 0 ? botCard(g, 0, random) : hand[Math.floor(random() * hand.length)].id);
    }
    const [bot, other] = g.score();
    if (bot.total > other.total) wins++;
  }
  const rate = (100 * wins) / games;
  console.log(`bot galibiyet: %${rate.toFixed(1)} (${games} oyun)`);
  assert.ok(rate > 65);
});
