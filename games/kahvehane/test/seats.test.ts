import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLACES, Seats, teamOf } from '../src/seats.ts';

const P = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Oyuncu ${i + 1}`, color: '#fff', admin: i === 0 }));
const ids = (s: Seats) => s.slots.map((m) => m?.id ?? null);
const open = (n: number, count: 2 | 3 | 4) => {
  const s = new Seats();
  s.open(P(n), count);
  return s;
};

test('katılış sırasıyla oturur, fazlası ayakta', () => {
  assert.deepEqual(ids(open(2, 4)), ['p1', 'p2', null, null]);
  const s = open(5, 3);
  assert.deepEqual(ids(s), ['p1', 'p2', 'p3']);
  assert.deepEqual(s.standing.map((m) => m.id), ['p4', 'p5']);
});

test('←→ sıradaki boş koltuğa geçirir', () => {
  const s = open(2, 4);
  s.press('p1', ['right']);
  assert.deepEqual(ids(s), [null, 'p2', 'p1', null]);
  s.press('p1', ['left']);
  assert.deepEqual(ids(s), ['p1', 'p2', null, null]);
  s.press('p1', ['left']);
  assert.deepEqual(ids(s), [null, 'p2', null, 'p1']);
});

test('boş koltuk yoksa yerinde kalır; ayakta olan boşalan yere oturur', () => {
  const s = open(3, 2);
  s.press('p1', ['right']);
  s.press('p3', ['a']);
  assert.deepEqual(ids(s), ['p1', 'p2']);
  s.sync(P(3).filter((p) => p.id !== 'p2'));
  s.press('p3', ['a']);
  assert.deepEqual(ids(s), ['p1', 'p3']);
  assert.equal(s.standing.length, 0);
});

test('herkes hazırken yöneticinin A tuşu başlatır', () => {
  const s = open(2, 4);
  assert.equal(s.press('p1', ['a']), null);
  assert.equal(s.press('p1', ['a']), null);
  assert.equal(s.press('p2', ['a']), null);
  assert.equal(s.press('p2', ['a']), null);
  assert.equal(s.press('p1', ['a']), 'start');
});

test('B hazırı kaldırır; hazır değilken yöneticinin B tuşu menüye döner', () => {
  const s = open(2, 2);
  s.press('p1', ['a']);
  assert.equal(s.press('p1', ['b']), null);
  assert.equal(s.press('p1', ['b']), 'back');
  assert.equal(s.press('p2', ['b']), null);
});

test('bağlantısı kopan oyuncunun hazır olması beklenmez, yeri korunur', () => {
  const s = open(2, 2);
  s.sync(P(2).map((p) => ({ ...p, away: p.id === 'p2' })));
  s.press('p1', ['a']);
  assert.deepEqual(ids(s), ['p1', 'p2']);
  assert.equal(s.press('p1', ['a']), 'start');
});

test('yeniden açılışta yerler korunur, hazırlar sıfırlanır, koltuk azalınca fazlası ayağa kalkar', () => {
  const s = open(3, 4);
  s.press('p1', ['left', 'a']);
  s.open(P(3), 4);
  assert.deepEqual(ids(s), [null, 'p2', 'p3', 'p1']);
  assert.ok(s.slots.every((m) => !m?.ready));
  s.open(P(3), 2);
  assert.deepEqual(ids(s), ['p1', 'p2']);
  assert.deepEqual(s.standing.map((m) => m.id), ['p3']);
});

test('eşli ve masa yerleri', () => {
  assert.deepEqual([0, 1, 2, 3].map(teamOf), [0, 1, 0, 1]);
  assert.deepEqual(PLACES[2], [0, 2]);
  assert.deepEqual(PLACES[3], [0, 1, 3]);
});
