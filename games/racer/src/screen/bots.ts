// Bot sürücü: pist çizgisini ileriden hedefler, keskin virajda frenler, boşluk öncesi asla frenlemez,
// eşyalarını mantıklı anlarda kullanır.
import { MAX_SPEED, type Car } from './physics';
import type { Rockets } from './items';
import type { Track } from './track';
import { angDiff, clamp } from './util';

export function botThink(track: Track, c: Car, cars: Car[], rockets: Rockets, dt: number, use: (c: Car) => void) {
  const look = 7 + Math.abs(c.v) * 0.55;
  const aheadK = track.at(c.s + look).k;
  // Virajın içine biraz yaklaş, kendi şeridini koru.
  let kAhead = 0;
  for (let o = 10; o <= 60; o += 10) kAhead += track.at(c.s + o).k / 6;
  const inside = clamp(kAhead * 260, -1, 1) * track.hw * 0.45;
  const targetD = clamp(c.lane + inside, -track.hw + 1.2, track.hw - 1.2);
  // Hedef noktaya göre istenen göreli açı.
  // psi pist teğetine göre olduğundan (s, d) düzleminde düz hedefleme yeter; eğrilik için küçük ön besleme.
  const want = Math.atan2(targetD - c.d, look) + aheadK * look * 0.5;
  const err = angDiff(c.psi, want);
  c.inS = clamp(err * 4, -1, 1);

  // Fren: önümüzdeki en keskin viraja göre güvenli hız.
  let gapAhead = false;
  for (const g of track.gaps) {
    const dd = ((g.rampS - c.s) % track.L + track.L) % track.L;
    if (dd < 90) gapAhead = true;
  }
  let kmax = 0;
  for (let o = 5; o <= 10 + c.v * 1.1; o += 5) kmax = Math.max(kmax, Math.abs(track.at(c.s + o).k));
  const safe = Math.sqrt(16 / Math.max(kmax, 1e-4)) + 4;
  c.inB = !gapAhead && c.v > safe && c.v > 14;
  if (c.v < 4 && Math.abs(err) > 1.2) c.inB = false;

  // Eşya.
  if (!c.item) return;
  c.itemT -= dt;
  if (c.itemT > 0) return;
  if (c.item === 'rocket') {
    if (cars.some((o) => o !== c && o.respawn <= 0 && o.dist - c.dist > 5 && o.dist - c.dist < 70)) use(c);
  } else if (c.item === 'shield') {
    const threat = rockets.list.some((r) => r.owner !== c && r.target === c);
    if (threat || c.itemT < -9) use(c);
  } else if (c.item === 'turbo') {
    let straight = true;
    for (let o = 10; o <= 70; o += 10) if (Math.abs(track.at(c.s + o).k) > 0.012) straight = false;
    if (straight || gapAhead || c.v < MAX_SPEED * 0.6) use(c);
  }
}
