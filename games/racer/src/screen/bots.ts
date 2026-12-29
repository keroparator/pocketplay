// Bot sürücü: pist çizgisini ileriden hedefler, keskin virajda drift eder (insanla aynı kural: yön + B tıkı; drift
// boost vermez, yalnız viraj aracı), boşluk öncesi asla frenlemez, öndekinin rüzgâr tünelini kullanır, eşyalarını
// mantıklı anlarda kullanır (zıplatan kutuyu arkasında yakın rakip varken bırakır). Zemin: hız şeridine yönelir, çamurdan
// (yolun tamamını kaplamıyorsa) kaçar, buzda daha erken yavaşlar. Kestirme: her tur yazı tura ile girer ya da girmez.
import { MAX_SPEED, msOf, sDelta, type Car } from './physics';
import type { Rockets } from './items';
import type { Spring } from './trap';
import type { Track } from './track';
import {
  BOT_DRIFT_END_V, BOT_DRIFT_EVERY, BOT_DRIFT_K, BOT_DRIFT_MAX, BOT_DRIFT_START_V, BOT_LAT_ACC, BOT_PAD_LOOK, BOT_SHORTCUT_P, BOT_SPRING_LOOK,
  DRAFT_MAX, DRAFT_MIN, DRIFT_B_EARLY, DRIFT_STEER_IN,
} from './tuning';
import { angDiff, clamp } from './util';

/** İlerideki (BOT_PAD_LOOK içinde) ya da üstündeki bölgeye göre hedef çizgi: hız şeridine yönel, çamurdan kaç. */
function zoneLine(path: Track, c: Car, lineD: number) {
  const lim = path.hw - 1.2;
  for (const z of path.zones) {
    const ahead = path.closed ? path.wrap(z.s0 - c.s) : z.s0 - c.s;
    const inside = path.closed ? path.wrap(c.s - z.s0) <= z.len : c.s >= z.s0 && c.s <= z.s0 + z.len;
    if (!inside && !(ahead > 0 && ahead < BOT_PAD_LOOK)) continue;
    const mid = (z.d0 + z.d1) / 2;
    if (z.kind === 'speed') {
      if (Math.abs(mid) <= lim && !inside) return mid;
    } else if (z.kind === 'mud' && lineD > z.d0 - 1.5 && lineD < z.d1 + 1.5) {
      // Kenardan geçilebiliyorsa en yakın temiz tarafa; yolun tamamını kaplıyorsa olduğu gibi.
      const left = z.d0 - 1.8, right = z.d1 + 1.8;
      const okL = left >= -lim, okR = right <= lim;
      if (okL && (!okR || Math.abs(left - lineD) < Math.abs(right - lineD))) return left;
      if (okR) return right;
    }
  }
  return lineD;
}

export function botThink(main: Track, c: Car, cars: Car[], rockets: Rockets, springs: readonly Spring[], dt: number, use: (c: Car) => void) {
  const track = main.path(c.br);
  const look = 7 + Math.abs(c.v) * 0.55;
  let aheadK = track.at(c.s + look).k;
  // Virajın içine biraz yaklaş, kendi şeridini koru (dar yolda şerit de daralır).
  let kAhead = 0;
  for (let o = 10; o <= 60; o += 10) kAhead += track.at(c.s + o).k / 6;
  const inside = clamp(kAhead * 260, -1, 1) * track.hw * 0.45;
  let lineD = c.lane * (track.hw / main.hw) + inside;
  // Rüzgâr tüneli: düzlükte öndeki yakın rakibin arkasına geç; boostluyken ya da çok yakınken yanından geç.
  if (Math.abs(kAhead) < 0.01) {
    let lead: Car | null = null;
    let best = DRAFT_MAX + 6;
    for (const o of cars) {
      if (o === c || o.respawn > 0 || o.finished != null || o.br !== c.br) continue;
      const ahead = sDelta(main, msOf(main, c), msOf(main, o));
      if (ahead > 1 && ahead < best && Math.abs(o.d - c.d) < 4) {
        best = ahead;
        lead = o;
      }
    }
    if (lead) lineD = c.turbo > 0 || best < DRAFT_MIN + 0.5 ? lead.d + (c.d >= lead.d ? 2.8 : -2.8) : lead.d;
  }
  if (track.zones.length) lineD = zoneLine(track, c, lineD);
  // Zıplatan kutu: ilerideki kutunun hattındaysa yanından geç (çok yakından fark edilmez, kaçamayabilir).
  for (const sp of springs) {
    if (sp.br !== c.br || sp.pop > 0 || sp.owner === c) continue;
    const ahead = track.closed ? sDelta(track, c.s, sp.s) : sp.s - c.s;
    if (ahead > -3 && ahead < BOT_SPRING_LOOK && Math.abs(lineD - sp.d) < 2.4) lineD = sp.d + (lineD >= sp.d ? 2.6 : -2.6);
  }
  // Kestirme: tur başına bir kez karar; girecekse ağızdan önce kestirmenin tarafına geç (driftsiz).
  let toCut = false;
  if (c.br < 0 && main.branches.length) {
    const lap = Math.floor(c.dist / main.L);
    if (c.cutLap !== lap) {
      c.cutLap = lap;
      c.cutWant = Math.random() < BOT_SHORTCUT_P;
    }
    if (c.cutWant) {
      for (const b of main.branches) {
        const toFork = b.sA - c.s;
        if (toFork > -8 && toFork < 70) {
          lineD = b.dA + Math.sign(b.dA) * 0.8;
          // Ön besleme ana yolun değil kestirmenin eğriliğinden (ana yol ağızda kıvrılıyor olabilir).
          aheadK = b.path.at(b.uOf(c.s) + look).k;
          toCut = true;
        }
      }
    }
  }
  const targetD = clamp(lineD, -track.hw + 1.2, track.hw - 1.2);
  // Hedef noktaya göre istenen göreli açı.
  // psi pist teğetine göre olduğundan (s, d) düzleminde düz hedefleme yeter; eğrilik için küçük ön besleme.
  const want = Math.atan2(targetD - c.d, look) + aheadK * look * 0.5;
  const err = angDiff(c.psi, want);
  c.inS = clamp(err * 4, -1, 1);

  // Fren: önümüzdeki en keskin viraja göre güvenli hız (buzda daha temkinli).
  let gapAhead = false;
  for (const g of track.gaps) {
    const dd = track.closed ? ((g.rampS - c.s) % track.L + track.L) % track.L : g.rampS - c.s;
    if (dd >= 0 && dd < 90) gapAhead = true;
  }
  let kmax = 0;
  for (let o = 5; o <= 10 + c.v * 1.1; o += 5) kmax = Math.max(kmax, Math.abs(track.at(c.s + o).k));
  const safe = (Math.sqrt(BOT_LAT_ACC / Math.max(kmax, 1e-4)) + 4) * (c.ground === 'ice' ? 0.85 : 1);
  const slow = !gapAhead && c.v > safe && c.v > 16;
  // Keskin virajda drift (insanla aynı kural, physics.ts): virajın tarafına yön + B tıkı başlatır, B hemen bırakılır
  // (yeniden basmak drifti bitirir). Viraj bitince ya da hız BOT_DRIFT_END_V'nin altına inince bir adım ters yöne
  // dokunup çıkar (yönü bırakmak DRIFT_LIFT kadar gecikir; en fazla BOT_DRIFT_MAX sn); viraja göre çok hızlıysa
  // B'ye yeniden basar (drift biter, düz fren).
  let kNear = 0, kSign = 0;
  for (let o = 0; o <= 20; o += 5) {
    const kk = track.at(c.s + o).k;
    if (Math.abs(kk) > kNear) {
      kNear = Math.abs(kk);
      kSign = Math.sign(kk);
    }
  }
  c.driftCd = Math.max(0, c.driftCd - dt);
  if (c.drift) {
    const keep = !toCut && !gapAhead && kNear > BOT_DRIFT_K * 0.4 && kSign === c.driftDir && c.v > BOT_DRIFT_END_V && c.driftT < BOT_DRIFT_MAX;
    c.driftCd = BOT_DRIFT_EVERY;
    if (!keep) {
      c.inS = -c.driftDir * (DRIFT_STEER_IN + 0.02);
      c.inB = false;
    } else if (c.v > safe * 1.2) {
      c.inB = true;
      // Ters yönle birlikte basılan B yeni drift başlatırdı; bot burada yalnız frenlemek istiyor.
      c.inS = clamp(c.inS, -DRIFT_STEER_IN + 0.02, DRIFT_STEER_IN - 0.02);
    } else {
      c.inB = false;
      c.inS = c.driftDir * Math.max(c.inS * c.driftDir, DRIFT_STEER_IN + 0.02);
    }
  } else if (!toCut && !gapAhead && kNear > BOT_DRIFT_K && c.v > BOT_DRIFT_START_V && c.driftCd <= 0 && !c.prevB) {
    c.inS = kSign * Math.max(c.inS * kSign, DRIFT_STEER_IN + 0.1);
    c.inB = true;
  } else {
    c.inB = slow && !toCut;
    // Fren basışı drift başlatmasın: basışta ve DRIFT_B_EARLY boyunca (B bırakılsa da) direksiyon eşiğin altında.
    if ((c.inB && !c.prevB) || c.bAge <= DRIFT_B_EARLY) c.inS = clamp(c.inS, -DRIFT_STEER_IN + 0.02, DRIFT_STEER_IN - 0.02);
  }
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
  } else if (c.item === 'spring') {
    // Arkasında yakın (3–30 m), aynı hatta rakip varken bırakır; uzun süre fırsat çıkmazsa yine bırakır.
    const behind = cars.some((o) => o !== c && o.respawn <= 0 && o.finished == null && c.dist - o.dist > 3 && c.dist - o.dist < 30 && Math.abs(o.d - c.d) < 3);
    if (behind || c.itemT < -12) use(c);
  } else if (c.item === 'turbo') {
    let straight = true;
    for (let o = 10; o <= 70; o += 10) if (Math.abs(track.at(c.s + o).k) > 0.012) straight = false;
    if (straight || gapAhead || c.v < MAX_SPEED * 0.6) use(c);
  }
}
