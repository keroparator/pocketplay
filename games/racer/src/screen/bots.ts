// Bot sürücü: pist çizgisini ileriden hedefler, keskin virajda drift eder (fren + yön), boşluk öncesi asla frenlemez,
// öndekinin rüzgâr tünelini kullanır, eşyalarını mantıklı anlarda kullanır.
import { MAX_SPEED, sDelta, type Car } from './physics';
import type { Rockets } from './items';
import type { Track } from './track';
import { BOT_DRIFT_K, DRAFT_MAX, DRAFT_MIN, DRIFT_CHARGE, DRIFT_KEEP_SPEED, DRIFT_MIN_SPEED, DRIFT_STEER_IN } from './tuning';
import { angDiff, clamp } from './util';

export function botThink(track: Track, c: Car, cars: Car[], rockets: Rockets, dt: number, use: (c: Car) => void) {
  const look = 7 + Math.abs(c.v) * 0.55;
  const aheadK = track.at(c.s + look).k;
  // Virajın içine biraz yaklaş, kendi şeridini koru.
  let kAhead = 0;
  for (let o = 10; o <= 60; o += 10) kAhead += track.at(c.s + o).k / 6;
  const inside = clamp(kAhead * 260, -1, 1) * track.hw * 0.45;
  let lineD = c.lane + inside;
  // Rüzgâr tüneli: düzlükte öndeki yakın rakibin arkasına geç; boostluyken ya da çok yakınken yanından geç.
  if (Math.abs(kAhead) < 0.01) {
    let lead: Car | null = null;
    let best = DRAFT_MAX + 6;
    for (const o of cars) {
      if (o === c || o.respawn > 0 || o.finished != null) continue;
      const ahead = sDelta(track, c.s, o.s);
      if (ahead > 1 && ahead < best && Math.abs(o.d - c.d) < 4) {
        best = ahead;
        lead = o;
      }
    }
    if (lead) lineD = c.turbo > 0 || best < DRAFT_MIN + 0.5 ? lead.d + (c.d >= lead.d ? 2.8 : -2.8) : lead.d;
  }
  const targetD = clamp(lineD, -track.hw + 1.2, track.hw - 1.2);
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
  const slow = !gapAhead && c.v > safe && c.v > 14;
  // Keskin virajda drift (fren + yön): DRIFT_CHARGE dolana kadar tutar, sonra viraj hâlâ keskin değilse bırakır (boost).
  // Drift sırasında direksiyon DRIFT_STEER_IN'in altına inmez (yoksa tam fren olurdu).
  let kNear = 0;
  for (let o = 0; o <= 20; o += 5) kNear = Math.max(kNear, Math.abs(track.at(c.s + o).k));
  const kHere = Math.max(Math.abs(track.at(c.s).k), Math.abs(track.at(c.s + 6).k));
  const drift = c.drift
    ? !gapAhead && c.v > DRIFT_KEEP_SPEED + 2 && (c.driftT < DRIFT_CHARGE + 0.08 ? kNear > BOT_DRIFT_K * 0.3 : kHere > BOT_DRIFT_K)
    : !gapAhead && kNear > BOT_DRIFT_K && c.v > DRIFT_MIN_SPEED + 1;
  if (drift) {
    c.inB = true;
    c.inS = (c.inS >= 0 ? 1 : -1) * Math.max(Math.abs(c.inS), DRIFT_STEER_IN + 0.1);
  } else c.inB = slow;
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
