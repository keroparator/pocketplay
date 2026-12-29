// Roket Ralli tek başına (platformsuz) tam yarış: yalnız botlar, verilen araç sayısı ve pistle.
// screen.html?auto=1&humans=0&bots=N&track=T açılır, hemen duraklatılır ve simülasyon çizimsiz ilerletilir
// (__racer.simulate), sonuçlar kontrol edilir.
import { check, log, shot, sleep, waitFor, watchErrors } from './lib.mjs';

const MAX_SIM_SEC = 600;

export async function runRace(browser, base, { cars = 8, track = 'forest' } = {}) {
  log(`\n[yarış] ${cars} araç · ${track}`);
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'yarış', errors);
  await page.goto(`${base}/games/racer/screen.html?${track === 'test' ? 'test=1&' : ''}auto=1&humans=0&bots=${cars}&track=${track}`);
  await waitFor(() => page.evaluate(() => ['intro', 'countdown', 'race'].includes(window.__racer?.phase)), 'yarış açılışı', 30_000);
  check((await page.evaluate(() => window.__racer.cars.length)) === cars, `${cars} araç gridde`);
  await page.evaluate(() => (window.__racer.paused = true));

  const t0 = Date.now();
  let sim = 0;
  while (sim < MAX_SIM_SEC) {
    const phase = await page.evaluate(() => {
      window.__racer.simulate(10);
      return window.__racer.phase;
    });
    sim += 10;
    if (phase === 'results' || phase === 'select') break;
  }
  const r = await page.evaluate(() => ({
    phase: window.__racer.phase,
    time: window.__racer.raceTime,
    results: window.__racer.results.map((x) => ({ name: x.name, place: x.place, time: x.time })),
    stats: { ...window.__racer.stats },
  }));
  const finished = r.results.filter((x) => x.time != null).length;
  check(r.results.length === cars, 'yarış bitti, sonuç tablosu dolu', `faz ${r.phase}, sonuç ${r.results.length}`);
  check(finished >= 1, `${finished}/${cars} araç bitirdi`);
  // Zemin bölgeleri ve kestirme (Paket 9): hız şeridi boost verir; kestirme kullanılır ve tur sayımı bozulmaz.
  const z = await page.evaluate(() => {
    const R = window.__racer;
    const m = R.mech;
    return {
      speedZones: R.track.zones.filter((x) => x.kind === 'speed').length,
      branches: R.track.branches.length,
      pad: m.boosts.pad,
      speed: m.zones.speed,
      cutIn: m.cutIn,
      cutOut: m.cutOut,
      cutDrift: m.cutDrift,
      cutVy: m.cutVy,
      onBranch: R.cars.filter((c) => c.br >= 0).length,
      // Bitiren her aracın ilerlemesi tam 3 tur (kestirme tur atlatmaz ya da eksiltmez).
      lapsOk: R.cars.every((c) => c.finished == null || (c.dist >= R.track.L * R.tuning.LAPS && c.dist < R.track.L * (R.tuning.LAPS + 0.5))),
    };
  });
  if (z.speedZones) check(z.pad > 0 && z.speed >= z.pad, `hız şeridi boost verdi (${z.pad} kez)`);
  if (z.branches) {
    // Kestirmedeyken gruba geri getirilen/düşen araç ana piste konur (cutOut saymaz): fark bu sayıyı aşmamalı.
    const moved = r.stats.catchups + r.stats.falls;
    check(z.cutIn > 0 && z.cutOut + moved >= z.cutIn - z.onBranch, `kestirme kullanıldı (${z.cutIn} giriş, ${z.cutOut} çıkış)`, `geri getirme+düşme ${moved}, kestirmede ${z.onBranch}`);
    check(z.cutDrift < 1, 'kestirmeden çıkışta ilerleme ana pistle tutarlı', `sapma ${z.cutDrift.toFixed(2)} m`);
    // D11: ağızda yol değişimi aracı zıplatmasın (önceden çıkışta 25 m/s'ye kadar yukarı hız).
    check(z.cutVy < 3, `kestirme ağzında zıplama yok (yol değişiminden sonra en büyük yukarı hız ${z.cutVy.toFixed(1)} m/s)`);
  }
  check(z.lapsOk, 'bitirenlerin ilerlemesi 3 tur');
  // Botlar duvara yapışıp art arda gruba geri getirilmesin (önceki ölçümler 0–4; döngüde onlarca).
  check(r.stats.catchups <= cars, `gruba geri getirme makul (${r.stats.catchups})`);
  log(
    `  · yarış ${r.time.toFixed(1)} sn (simülasyon ${sim} sn, gerçek ${((Date.now() - t0) / 1000).toFixed(1)} sn) · ` +
      Object.entries(r.stats)
        .map(([k, v]) => `${k} ${v}`)
        .join(', '),
  );
  await page.evaluate(() => (window.__racer.paused = false));
  await shot(page, `race-${cars}-${track}`);
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}

/**
 * Zemin fiziği (Paket 9): pistin önüne geçici olarak tam genişlikte çamur ve keskin virajın girişine buz
 * konur (yalnız fizik; çizim değişmez). Çamurda hız sınırı düşer, buzda fren basmadan da kayma olur
 * (buz kendi başına boost vermez: boost kaynakları physics.ts `BoostSource`, buz yok).
 */
export async function runZones(browser, base, track = 'city') {
  log(`\n[zemin] çamur ve buz fiziği · ${track}`);
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'zemin', errors);
  await page.goto(`${base}/games/racer/screen.html?auto=1&humans=0&bots=4&track=${track}&intro=0`);
  await waitFor(() => page.evaluate(() => ['countdown', 'race'].includes(window.__racer?.phase)), 'yarış açılışı', 30_000);
  const r = await page.evaluate(() => {
    const R = window.__racer;
    R.paused = true;
    const t = R.track;
    // İlk keskin viraj (|k| > 0.03): buz virajın 25 m önünden başlar.
    let sharp = 60;
    for (let s = 60; s < t.L; s += 2) if (Math.abs(t.at(s).k) > 0.03) { sharp = s; break; }
    const mud = { kind: 'mud', s0: 25, len: 30, d0: -20, d1: 20 };
    const ice = { kind: 'ice', s0: sharp - 25, len: 60, d0: -20, d1: 20 };
    t.zones.unshift(mud, ice);
    let mudV = 0, slide = 0;
    for (let i = 0; i < 30 * 25; i++) {
      R.simulate(1 / 30);
      for (const c of R.cars) {
        if (c.br >= 0) continue;
        const into = t.wrap(c.s - mud.s0);
        if (c.ground === 'mud' && into > 12 && into < mud.len) mudV = Math.max(mudV, c.v);
        // Fren de drift de yokken kayma (hız yönü ile burun arasındaki açı).
        if (c.ground === 'ice' && !c.drift && !c.inB) slide = Math.max(slide, Math.abs(Math.atan2(Math.sin(c.beta - c.psi), Math.cos(c.beta - c.psi))));
      }
      if (R.cars.every((c) => c.dist > ice.s0 + ice.len + 20)) break;
    }
    t.zones.splice(0, 2);
    const T = R.tuning;
    return { mudV, slide, mudLim: T.BOOST_SPEED * T.MUD_SPEED + 0.5, max: T.MAX_SPEED, zones: { ...R.mech.zones } };
  });
  check(r.zones.mud > 0 && r.mudV > 0 && r.mudV <= r.mudLim && r.mudV < r.max * 0.8, `çamurda yavaş (en hızlı ${r.mudV.toFixed(1)} m/s, sınır ${r.mudLim.toFixed(1)})`);
  check(r.zones.ice > 0 && r.slide > 0.12, `buzda frensiz kendiliğinden kayma (en büyük kayma açısı ${r.slide.toFixed(2)} rad)`);
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}

/**
 * Drift (deneme pisti): yumuşak giriş ve sabit yarıçaplı çember, virajın başında ortadan giren duvara değmeden
 * döner, erken/geç giren duvarda; başlatma/bitirme kuralları ve iki "Driftte fren" seçeneği. Girdi `__racer.drive` ile zorlanır.
 */
export async function runDrift(browser, base) {
  log('\n[drift] sabit çember, virajlar ve kurallar · deneme pisti');
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'drift', errors);
  await page.goto(`${base}/games/racer/screen.html?test=1&auto=1&humans=0&bots=1&track=test&intro=0`);
  await waitFor(() => page.evaluate(() => ['countdown', 'race'].includes(window.__racer?.phase)), 'yarış açılışı', 30_000);
  const r = await page.evaluate(() => {
    const R = window.__racer;
    R.paused = true;
    while (R.phase !== 'race') R.simulate(0.1);
    const a = R.cars[0], t = R.track, radius = R.tuning.DRIFT_RADIUS, arcR = 22; // arcR: deneme pistinin viraj yarıçapı
    a.itemT = 1e9;
    const drive = (s, b, sec = 1 / 120) => {
      R.drive(a.id, { s, b });
      R.simulate(sec);
    };
    // Aracı (s, d) noktasına düz bakar halde koy.
    const put = (s, d, v) => {
      drive(0, false, 0.5);
      s = t.wrap(s);
      Object.assign(a, { br: -1, s, d, dist: s + t.L, psi: 0, beta: 0, lean: 0, steer: 0, v, y: t.roadY(s, d), vy: 0, air: false, stun: 0, scrape: 0, turbo: 0, boostMul: 1, item: null });
    };
    const heading = () => t.heading(a.s) + a.beta;
    const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

    // Yaylar (|k| yarı eşiğin üstü, aynı yön) ve en uzun düzlük.
    const arcs = [];
    let arc = null, run = 0, straight = { len: 0, s: 0 };
    for (let s = 0; s < t.L; s += 0.25) {
      const k = t.at(s).k;
      const dir = Math.abs(k) > 0.5 / arcR ? Math.sign(k) : 0;
      if (arc && arc.dir !== dir) arc = (arcs.push({ ...arc, s1: s }), null);
      if (!arc && dir) arc = { s0: s, dir };
      run = Math.abs(k) < 0.002 ? run + 0.25 : 0;
      if (run > straight.len) straight = { len: run, s: s - run };
    }

    // S virajında iki yayın sınırı eğriliğin yön değiştirdiği yer.
    for (let i = 1; i < arcs.length; i++) {
      const p = arcs[i - 1], n = arcs[i];
      if (p.dir !== n.dir && n.s0 - p.s1 < 5) p.s1 = n.s0 = (p.s1 + n.s0) / 2;
    }

    // (a) düz yolda çember: yarıçap = alınan yol / dönülen açı.
    const circles = [15, 24, 31.5].map((v) => {
      put(straight.s + 2, -7, v);
      drive(1, true);
      drive(1, false, 0.3);
      let len = 0, turn = 0, p = t.world(a.s, a.d, a.pos.clone()), h = heading(), v0 = a.v;
      while (turn < 0.8 && len < 30) {
        drive(1, false);
        const q = t.world(a.s, a.d, a.pos.clone());
        len += Math.hypot(q.x - p.x, q.z - p.z);
        turn += wrap(heading() - h);
        p = q;
        h = heading();
      }
      return { v, radius: len / turn, lost: Math.min(v0, R.tuning.MAX_SPEED * a.skill) - a.v, drift: a.drift };
    });

    // Giriş: adım başına dönüş hızı ve gövde açısı küçük adımlarla artar, DRIFT_RAMP sonunda tam değerde.
    put(straight.s + 2, -7, 24);
    let h0 = heading(), lean0 = a.lean;
    const rates = [], leans = [];
    for (let i = 0; i < 48; i++) {
      drive(1, i === 0);
      rates.push((wrap(heading() - h0) * 120) / (a.v / radius));
      leans.push(a.lean - lean0);
      h0 = heading();
      lean0 = a.lean;
    }
    const jumps = rates.map((x, i) => x - (rates[i - 1] ?? 0));
    const entry = { first: rates[0], jump: Math.max(...jumps), full: rates.findIndex((x) => x > 0.97) / 120, lean: Math.max(...leans) };

    // Virajı yön tutulu driftle dön. Araç virajın başındaki gerçek yönüyle gelir; `off` 0 değilse düz gelip
    // drifti virajın `off` m ötesinde (eksi: erken) başlatır.
    const corner = ({ s0, s1, dir }, off, v) => {
      const mid = (s0 + s1) / 2;
      const entry = t.heading(mid) - (dir * (mid - s0)) / arcR;
      const s = off ? s0 - 16 : s0;
      put(s, 0, v);
      a.psi = a.beta = wrap(entry - t.heading(a.s));
      const from = a.dist;
      while (off && a.dist - from < 16 + off) drive(0, false);
      drive(dir, true);
      let max = 0, wall = false;
      for (let i = 0; i < 1200 && a.dist - from < s1 - s; i++) {
        drive(dir, false);
        max = Math.max(max, Math.abs(a.d));
        wall ||= Math.abs(a.d) >= t.wallD - 0.96;
      }
      return { s0: Math.round(s0), deg: Math.round(((s1 - s0) / arcR) * 57.3), off, v, end: +a.d.toFixed(2), max: +max.toFixed(2), wall };
    };
    const middle = arcs.flatMap((c) => [18, 31.5].map((v) => corner(c, 0, v)));
    // (c) düzlükten gelen: belirgin erken (15 m) ve geç (12 m).
    const entered = arcs.filter((c) => c.s1 - c.s0 > 1.4 * arcR && Math.abs(t.at(c.s0 - 10).k) < 0.002);
    const wrong = entered.flatMap((c) => [corner(c, -15, 25), corner(c, 12, 25)]);

    // (d) kurallar; her denetim en uzun düzlükte baştan.
    const fresh = () => put(straight.s + 2, 0, 25);
    const rules = {};
    fresh();
    drive(1, false, 0.1);
    rules.dirOnly = a.drift === 0;
    fresh();
    drive(0, true, 0.1);
    drive(1, true, 0.1);
    rules.brakeThenDir = a.drift === 0 && a.v < 22;
    fresh();
    const seq = a.boostSeq;
    drive(1, true);
    rules.tap = a.drift === 1;
    drive(1, false, 0.3);
    rules.holds = a.drift === 1 && a.v >= 25 && a.boostSeq === seq && a.lean > 0.45;
    const h = heading();
    drive(0, false);
    rules.release = a.drift === 0;
    drive(0, false, 0.3);
    rules.straightAfter = Math.abs(wrap(heading() - h)) < 0.03;
    fresh();
    drive(-1, true);
    rules.left = a.drift === -1;
    drive(-1, false, 0.2);
    const v1 = a.v;
    drive(-1, true, 0.2);
    rules.retapBrakes = a.drift === 0 && v1 - a.v > 4;
    fresh();
    drive(1, true);
    drive(1, false, 0.2);
    drive(-1, false);
    rules.oppositeEnds = a.drift === 0;
    drive(-1, true);
    rules.oppositeTap = a.drift === -1;
    fresh();
    drive(1, true);
    drive(1, false, 0.1);
    drive(-1, true);
    rules.swap = a.drift === -1;
    // Uzun tutulan drift düz yolun duvarına varmasın: drift sürerken aracı yola geri koyar.
    const hold = (b, sec) => {
      for (let t = 0; t < sec - 1e-6; t += 0.1) {
        Object.assign(a, { s: straight.s + 2, d: 0, br: -1, psi: 0, beta: 0, y: t0y, vy: 0, air: false });
        drive(1, b, Math.min(0.1, sec - t));
      }
    };
    const t0y = t.roadY(straight.s + 2, 0);
    // Driftte fren. Kapalı (normal oyun): B basılı kalsa da hız düşmez. DRIFT_FREN_SECIMI
    fresh();
    drive(1, true);
    hold(true, 1);
    rules.offHoldNoBrake = a.drift === 1 && a.v >= 25;
    // Açık: kısa dokunuş hız kaybettirmez, basılı tutunca frenler ve çember sürer.
    R.driftBrake = true;
    const onDrift = {};
    fresh();
    drive(1, true, 0.15);
    hold(false, 0.3);
    onDrift.tapKeepsSpeed = a.drift === 1 && a.v >= 25;
    let v = a.v;
    hold(true, 0.5);
    onDrift.holdBrakes = a.drift === 1 && v - a.v > 6;
    const hb = heading(), vb = a.v;
    drive(1, true);
    onDrift.circleWhileBraking = Math.abs((wrap(heading() - hb) * 120) / (vb / radius) - 1) < 0.08;
    v = a.v;
    hold(false, 0.3);
    onDrift.releaseGas = a.drift === 1 && a.v > v;
    v = a.v;
    hold(true, 0.1);
    onDrift.retapKeeps = a.drift === 1 && a.v >= v;
    hold(true, 0.3);
    onDrift.retapHoldBrakes = a.drift === 1 && a.v < v - 3;
    drive(0, true);
    onDrift.releaseEnds = a.drift === 0;
    fresh();
    drive(1, true);
    hold(true, 1);
    onDrift.slowEnds = a.drift === 0 && a.v < R.tuning.DRIFT_MIN_SPEED;
    R.driftBrake = false;
    R.drive(a.id, null);
    return { arcs: arcs.length, straight: straight.len, circles, entry, middle, wrong, rules, onDrift };
  });
  const radii = r.circles.map((c) => c.radius);
  check(r.circles.every((c) => c.drift === 1 && Math.abs(c.radius - 24.4) < 0.7 && c.lost <= 0), `düz yolda drift 24,4 m çember (${radii.map((x) => x.toFixed(2)).join(' / ')} m), hız düşmez`, JSON.stringify(r.circles));
  const e = r.entry;
  check(e.first < 0.15 && e.jump < 0.12 && e.full > 0.2 && e.full < 0.3 && e.lean < 0.03, `drift girişi yumuşak (ilk adım %${(e.first * 100).toFixed(0)}, tam dönüş ${e.full.toFixed(2)} sn)`, JSON.stringify(e));
  const worst = Math.max(...r.middle.map((x) => x.max));
  const hit = r.middle.filter((x) => x.wall);
  check(r.arcs === 9 && !hit.length, `${r.arcs} virajda başında ortadan driftle giren duvara değmez (merkezden en çok ${worst.toFixed(2)} m)`, JSON.stringify(hit));
  check(r.wrong.length > 4 && r.wrong.every((x) => x.wall), `erken (15 m) ya da geç (12 m) giren duvara değer (${r.wrong.filter((x) => x.wall).length}/${r.wrong.length})`, JSON.stringify(r.wrong));
  const bad = Object.entries(r.rules).filter(([, ok]) => !ok).map(([k]) => k);
  check(!bad.length, 'drift başlatma/bitirme kuralları (driftte fren kapalı)', bad.join(', '));
  const badOn = Object.entries(r.onDrift).filter(([, ok]) => !ok).map(([k]) => k);
  check(!badOn.length, 'driftte fren açık: basılı B frenler, drift ve çember sürer', badOn.join(', '));
  // Menü kutusu (yalnız deneme modunda); seçim yarış başlayınca korunur.
  await page.goto(`${base}/games/racer/screen.html?test=1&bots=1`);
  await waitFor(() => page.evaluate(() => window.__racer?.phase === 'select'), 'pist seçimi', 30_000);
  for (const [key, row] of [['ArrowDown', 'mode'], ['ArrowRight', 'drift']]) {
    await page.keyboard.press(key);
    await waitFor(() => page.evaluate((x) => window.__racer.menuRow === x, row), row);
  }
  await page.keyboard.press('Enter');
  await waitFor(() => page.evaluate(() => window.__racer.driftBrake), 'kutu açık');
  await shot(page, 'drift-menu');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await waitFor(() => page.evaluate(() => window.__racer.phase !== 'select'), 'yarış');
  check(await page.evaluate(() => window.__racer.driftBrake), '"Driftte fren" menüden açılır, yarışta korunur');
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}

/** Doğrudan açılış + klavye (klavye → pad durumu): pist seçimi, başlatma, direksiyon/fren, eşya. */
export async function runKeyboard(browser, base) {
  log('\n[klavye] tek başına açılış, klavye ile seçim ve sürüş');
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'klavye', errors);
  await page.goto(`${base}/games/racer/screen.html?bots=3`);
  await waitFor(() => page.evaluate(() => window.__racer?.phase === 'select'), 'pist seçimi', 30_000);
  const r = (fn) => page.evaluate(fn);
  const row = (name, what) => waitFor(() => r(() => window.__racer.menuRow).then((x) => x === name), what).catch(() => false);
  // Üstte pist kartları, altta yatay şerit: Mod, BAŞLA (doğrudan açılışta bot kutusu yok).
  check((await r(() => window.__racer.menuRow)) === 'track' && (await r(() => window.__racer.mode)) === 'single', 'menü pistte, mod Tek yarış');
  await page.keyboard.press('ArrowDown');
  check(await row('mode', 'mod kutusu'), '↓ → şeridin başı (Mod)');
  await page.keyboard.press('ArrowRight');
  check(await row('start', 'BAŞLA'), '→ → BAŞLA');
  await page.keyboard.press('ArrowRight');
  await sleep(150);
  check((await r(() => window.__racer.menuRow)) === 'start', '→ uçta (BAŞLA) durur');
  await page.keyboard.press('ArrowLeft');
  check(await row('mode', 'mod kutusu'), '← → Mod (bot kutusu yok)');
  await page.keyboard.press('ArrowLeft');
  await sleep(150);
  check((await r(() => window.__racer.menuRow)) === 'mode' && (await r(() => window.__racer.mode)) === 'single', '← uçta (Mod) durur, değer değişmez');
  await page.keyboard.press('Enter');
  check(await waitFor(() => r(() => window.__racer.mode === 'cup'), 'kupa').catch(() => false), 'Enter → mod Kupa');
  check((await r(() => window.__racer.menuRow)) === 'mode', 'mod değişince odak Mod\'da kalır');
  const bright = () =>
    r(() => {
      const cards = [...document.querySelectorAll('.cards.kupa .card')];
      const op = (c, q) => Number(getComputedStyle(c.querySelector(q)).opacity);
      return cards.length === 3 && cards.every((c) => op(c, '.dim') === 0 && op(c, '.fr') === 1);
    });
  check(await waitFor(bright, 'kupa kartları').catch(() => false), 'kupada üç kart da parlak ve çerçeveli');
  await shot(page, 'racer-menu-cup');
  await page.keyboard.press('ArrowUp');
  await sleep(150);
  check((await r(() => window.__racer.menuRow)) === 'mode', 'kupada ↑ bir şey yapmaz');
  await page.keyboard.press('ArrowRight');
  check(await row('start', 'BAŞLA (kupa)'), 'kupada → → BAŞLA');
  await page.keyboard.press('ArrowLeft');
  await row('mode', 'mod kutusu');
  await page.keyboard.press('Enter');
  check(await waitFor(() => r(() => window.__racer.mode === 'single'), 'tek yarış').catch(() => false), 'Enter → mod Tek yarış');
  await page.keyboard.press('ArrowUp');
  check(await row('track', 'pist kartları'), '↑ → pist kartları');
  await page.keyboard.press('ArrowRight');
  check(await waitFor(() => r(() => window.__racer.sel === 1), 'sağ ok').catch(() => false), '→ sonraki pist');
  await page.keyboard.press('ArrowDown');
  check(await row('mode', 'mod kutusu'), '↓ → yine Mod');
  await page.keyboard.press('ArrowRight');
  check(await row('start', 'BAŞLA'), '→ → BAŞLA (başlatmadan önce)');
  await page.keyboard.press('Enter');
  await waitFor(() => r(() => window.__racer.phase !== 'select'), 'başla');
  check(true, 'Enter → yarış başladı');
  await waitFor(() => r(() => window.__racer.phase === 'race'), 'yarış fazı', 30_000, 200);
  const k1 = () => r(() => {
    const c = window.__racer.cars.find((x) => x.id === 'k1');
    return { s: c.inS, b: c.inB };
  });
  await page.keyboard.down('ArrowLeft');
  await page.keyboard.down('KeyX');
  check(await waitFor(async () => {
    const c = await k1();
    return c.s === -1 && c.b;
  }, '← + X').catch(() => false), '← + X (B) → direksiyon sol ve fren');
  await page.keyboard.up('KeyX');
  await page.keyboard.up('ArrowLeft');
  // Fren yalnız B: ↓ sürüşte bir şey yapmaz (Roket Ralli kumandası sol/sağ düzeninde, ↓ yok).
  await page.keyboard.down('ArrowDown');
  check(await waitFor(async () => {
    const c = await k1();
    return c.s === 0 && !c.b;
  }, '↓').catch(() => false), '↓ fren değil (fren yalnız B)');
  await page.keyboard.up('ArrowDown');
  await r(() => (window.__racer.cars.find((x) => x.id === 'k1').item = 'shield'));
  const uses = await r(() => window.__racer.stats.uses);
  await page.keyboard.press('Space');
  check(await waitFor(async () => (await r(() => window.__racer.stats.uses)) === uses + 1, 'eşya').catch(() => false), 'Boşluk (A) → eşya');
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}

/**
 * Kupa (standalone): screen.html?auto=1&humans=0&bots=N&speed=4&mode=cup tam kupa. Her pist bir kez,
 * yarış sayısı min(3, pist), her yarıştan sonra ara tablo (puanlar 10-8-6-5-4-3-2-1, bitiremeyen de
 * sırasına göre), sonda kupa kürsüsü ("N puan"). Kurallar ayrıca birim düzeyinde (__racer.cupLib).
 */
export async function runCup(browser, base, { cars = 8, shots = false } = {}) {
  log(`\n[kupa] ${cars} araç`);
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'kupa', errors);
  await page.goto(`${base}/games/racer/screen.html?auto=1&humans=0&bots=${cars}&speed=4&mode=cup`);
  await waitFor(() => page.evaluate(() => window.__racer?.phase === 'intro'), 'kupa açılışı', 30_000);
  await page.evaluate(() => (window.__racer.paused = true));
  const r = (fn, arg) => page.evaluate(fn, arg);

  // --- birim: puan, yarış sayısı, pist sırası, eşitlik kuralı
  const unit = await r(() => {
    const L = window.__racer.cupLib;
    const row = (id, pts, places) => ({ id, pts, places, rank: 0 });
    // Eşit puan: son yarışta önde olan üstte; son yarışta yoksa (ayrıldı) arkada; o da eşitse bir önceki yarış.
    const tie = L.rankCup([row('A', 16, [1, 3]), row('B', 16, [3, 1]), row('C', 16, [2, null]), row('D', 20, [5, 5]), row('E', 16, [4, null])]).map((x) => x.id).join('');
    // Ayrılan oyuncunun puanı kalır, geç katılan 0'dan başlar.
    let rows = L.applyRace([], 0, [
      { id: 'a', name: 'a', color: '#fff', place: 1, bot: true },
      { id: 'b', name: 'b', color: '#fff', place: 2, bot: true },
    ]);
    rows = L.applyRace(rows, 1, [
      { id: 'c', name: 'c', color: '#fff', place: 1, bot: true },
      { id: 'a', name: 'a', color: '#fff', place: 2, bot: true },
    ]);
    const orders = Array.from({ length: 50 }, () => L.cupOrder(5));
    return {
      pts: [1, 2, 3, 4, 5, 6, 7, 8].map(L.cupPoints).join(','),
      count: [1, 2, 3, 5].map(L.cupRaceCount).join(','),
      orderOk: orders.every((o) => o.length === 3 && new Set(o).size === 3 && o.every((i) => i >= 0 && i < 5)),
      tie,
      join: rows.map((x) => `${x.id}=${x.pts}[${x.places.map((p) => p ?? '-')}]#${x.prevRank}>${x.rank}`).join(' '),
    };
  });
  check(unit.pts === '10,8,6,5,4,3,2,1', 'birim: puanlar 10-8-6-5-4-3-2-1', unit.pts);
  check(unit.count === '1,2,3,3', 'birim: yarış sayısı min(3, pist)', unit.count);
  check(unit.orderOk, 'birim: pist sırası her pist bir kez');
  check(unit.tie === 'DBACE', 'birim: eşitlikte son yarış (yoksa önceki) belirler', unit.tie);
  check(unit.join === 'a=18[1,2]#1>1 c=10[-,1]#0>2 b=8[2,-]#2>3', 'birim: ayrılanın puanı kalır, geç katılan 0 ile başlar', unit.join);

  // --- tam kupa
  const info = await r(() => ({ order: window.__racer.cup?.order, ids: window.__racer.trackIds }));
  const races = Math.min(3, info.ids.length);
  check(info.order?.length === races && new Set(info.order).size === races, `kupa ${races} yarış (pist sayısı ${info.ids.length}), her pist bir kez`, JSON.stringify(info.order));
  const seenTracks = [];
  const seenTags = [];
  const totals = new Map();
  let standings = 0;
  let sim = 0;
  let lastPhase = '';
  const t0 = Date.now();
  while (sim < MAX_SIM_SEC * races) {
    const s = await r(() => {
      window.__racer.simulate(2);
      const R = window.__racer;
      return { phase: R.phase, track: R.track.def.info.id, race: R.cup?.race, tag: document.querySelector('.intro:not(.hidden) .cupn')?.textContent ?? null };
    });
    sim += 2;
    if (s.phase === 'intro' && s.tag && seenTags.at(-1) !== s.tag) seenTags.push(s.tag);
    if (s.phase !== lastPhase && (s.phase === 'intro' || s.phase === 'countdown') && seenTracks.length === s.race) seenTracks.push(s.track);
    if (s.phase === 'standings' && lastPhase !== 'standings') {
      standings++;
      const st = await r(() => ({
        results: window.__racer.results.map((x) => ({ id: x.id, place: x.place, time: x.time })),
        table: window.__racer.cupTable,
        dom: document.querySelectorAll('.cuptable:not(.hidden) .cr').length,
        first: document.querySelector('.cuptable .cr .gain')?.textContent,
      }));
      const byId = new Map(st.table.rows.map((x) => [x.id, x]));
      let ok = st.table.active && st.dom === cars && st.table.rows.length === cars;
      const bad = [];
      for (const res of st.results) {
        const p = [10, 8, 6, 5, 4, 3, 2, 1][res.place - 1];
        totals.set(res.id, (totals.get(res.id) ?? 0) + p);
        const row = byId.get(res.id);
        if (!row || row.gained !== p || row.pts !== totals.get(res.id)) bad.push(`${res.id} ${res.place}. +${row?.gained} = ${row?.pts}`);
      }
      // Sıra: toplam çoktan aza, eşitlikte bu yarışta önde olan.
      const place = new Map(st.results.map((x) => [x.id, x.place]));
      for (let i = 1; i < st.table.rows.length; i++) {
        const a = st.table.rows[i - 1], b = st.table.rows[i];
        if (a.pts < b.pts || (a.pts === b.pts && place.get(a.id) > place.get(b.id))) bad.push(`sıra ${a.id}/${b.id}`);
      }
      ok &&= bad.length === 0;
      const dnf = st.results.filter((x) => x.time == null).length;
      check(ok, `ara tablo ${standings}/${races}: puanlar ve sıra doğru (bitiremeyen ${dnf}, ilk satır ${st.first})`, bad.slice(0, 4).join(' | '));
      if (shots && standings === races) {
        // Satırlar yeni yerlerine kaysın (gerçek zaman; headless kare hızı düşük).
        await waitFor(() => r(() => !!document.querySelector('.clist.moved')), 'ara tablo kaydı', 15_000);
        await sleep(1500);
        // Son ara tablo: sıra değişimi okları görünsün.
        await shot(page, `cup-standings-${cars}-1280`);
        await page.setViewportSize({ width: 1920, height: 1080 });
        await sleep(400);
        await shot(page, `cup-standings-${cars}-1920`);
        await page.setViewportSize({ width: 1280, height: 720 });
      }
    }
    lastPhase = s.phase;
    if (s.phase === 'results' || s.phase === 'select') break;
  }
  log(`  · pistler ${seenTracks.join(' → ')} · açılış ibareleri ${seenTags.join(' / ')} · simülasyon ${sim} sn, gerçek ${((Date.now() - t0) / 1000).toFixed(1)} sn`);
  check(standings === races, `${races} ara tablo (her yarıştan sonra)`, `${standings}`);
  check(seenTracks.length === races && new Set(seenTracks).size === races, 'her pist bir kez koşuldu', seenTracks.join(','));
  check(seenTags.join('|') === Array.from({ length: races }, (_, i) => `Kupa · Yarış ${i + 1}/${races}`).join('|'), 'açılış turunda "Yarış k/n" ibaresi', seenTags.join('|'));

  const end = await r(() => ({
    phase: window.__racer.phase,
    podium: window.__racer.podium,
    title: document.querySelector('.ptitle')?.textContent,
    events: window.__racer.eventLog.map((e) => e.type).filter((t) => t.startsWith('cup')),
  }));
  const expect = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const vals = end.podium.entries.map((e) => `${e.id}:${e.value}`);
  check(end.phase === 'results' && end.podium.active && end.title === 'Kupa', 'sonda kupa kürsüsü ("Kupa")', `${end.phase} ${end.title}`);
  check(
    end.podium.entries.length === cars && end.podium.entries.every((e, i) => e.place === i + 1 && e.value === `${totals.get(e.id)} puan`) &&
      end.podium.entries.every((e, i) => i === 0 || totals.get(end.podium.entries[i - 1].id) >= totals.get(e.id)),
    `kürsü puanları toplamlarla aynı (${vals.slice(0, 3).join(', ')} …)`,
    `${vals.join(' ')} / beklenen ${expect.map(([id, p]) => `${id}:${p}`).join(' ')}`,
  );
  check(end.events.join(',') === ['cupStart', ...Array(races).fill('cupStanding'), 'cupEnd'].join(','), 'olaylar: cupStart, cupStanding×n, cupEnd', end.events.join(','));
  if (shots) {
    await sleep(6000); // araçlar insin, konfeti (kürsü duraklatılmışken de çizilir)
    await shot(page, `cup-podium-${cars}-1280`);
    await page.setViewportSize({ width: 1920, height: 1080 });
    await sleep(500);
    await shot(page, `cup-podium-${cars}-1920`);
  }
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}

/**
 * Zıplatan kutu (15 Aralık 2026, plan.md D10). Girdi `__racer.drive` ile zorlanır (yalnız verilen alanlar;
 * diğerleri bot sürüşü), simülasyon çizimsiz adım adım.
 * - Zıplatan kutu: üstünden geçen havalanır ve ≤1,5 sn sersemler, ardından dokunulmaz; kalkan korur (tükenir);
 *   A ile bırakılan kutu arkaya düşer ve bırakanı zıplatmaz.
 */
export async function runMech(browser, base, track = 'forest') {
  log(`\n[mekanik] zıplatan kutu · ${track}`);
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'mekanik', errors);
  await page.goto(`${base}/games/racer/screen.html?auto=1&humans=0&bots=2&track=${track}&intro=0`);
  await waitFor(() => page.evaluate(() => ['countdown', 'race'].includes(window.__racer?.phase)), 'yarış açılışı', 30_000);
  const r = await page.evaluate(() => {
    const R = window.__racer;
    R.paused = true;
    while (R.phase !== 'race') R.simulate(0.1);
    const [a, b] = R.cars;
    const out = {};
    // Rakip (b) oyundan çıkar (bitirmiş + hep "yeniden konuyor": çarpışma, rüzgâr tüneli, geri getirme yok; kutuların
    // sahibi olarak kalır). Test aracı (a) kutu almasın, eşya kullanmasın (elinde bekleyen kalkan, süre çok uzak).
    b.finished = 0;
    b.respawn = 1e9;
    const hold = () => {
      a.item = 'shield';
      a.itemT = 1e9;
    };
    hold();
    const run = (inp, sec) => {
      R.drive(a.id, inp);
      R.simulate(sec);
    };
    // Aracı ileride boşluk/rampa olmayan düz bir noktaya koyar (denetimler önceki adımların sürüklediği yere bağlı olmasın).
    const straight = () => {
      const t = R.track;
      const clear = (s) => {
        for (let o = -5; o <= 110; o += 2) if (t.at(s + o).flags & 3 || (o <= 80 && Math.abs(t.at(s + o).k) > 0.006)) return false;
        return true;
      };
      let s = 0;
      while (s < t.L && !clear(s)) s += 2;
      let ds = (((s - a.s) % t.L) + t.L) % t.L;
      if (ds > t.L / 2) ds -= t.L;
      Object.assign(a, { s, d: 0, br: -1, dist: a.dist + ds, psi: 0, beta: 0, steer: 0, y: t.roadY(s, 0), vy: 0, air: false, v: 25 });
      return s < t.L;
    };
    const speedUp = () => {
      run({ b: false }, 2.5);
      return a.v > 14;
    };
    // --- zıplatan kutu: önüne kutu, düz sür.
    speedUp();
    straight();
    a.shield = 0;
    const h0 = R.mech.springs.hit;
    R.springAhead(a.id, 6);
    let maxH = 0, maxStun = 0, hitAt = -1, immuneSeen = false, t = 0;
    for (; t < 4; t += 1 / 60) {
      // Kutuya kadar düz (bot kaçınmasın), sonra bot sürüşü (duvara gitmesin).
      R.drive(a.id, t < 0.5 ? { s: 0, b: false } : { b: false });
      R.simulate(1 / 60);
      const h = a.y - R.track.path(a.br).roadY(a.s, a.d);
      maxH = Math.max(maxH, h);
      maxStun = Math.max(maxStun, a.stun);
      if (hitAt < 0 && R.mech.springs.hit > h0) hitAt = t;
      if (hitAt >= 0 && a.stun <= 0 && a.immune > 0) immuneSeen = true;
    }
    out.springHit = R.mech.springs.hit === h0 + 1;
    out.springDbg = { v: a.v, d: a.d, br: a.br, hits: R.mech.springs.hit - h0, left: R.springs.length, drops: R.mech.springs.drop };
    out.springH = maxH;
    out.springStun = maxStun;
    out.immune = immuneSeen;
    out.springGone = R.springs.length === 0;
    // Kalkan korur.
    speedUp();
    straight();
    a.shield = 3;
    const bl0 = R.mech.springs.block, h1 = R.mech.springs.hit;
    R.springAhead(a.id, 6);
    run({ s: 0, b: false }, 0.5);
    run({ b: false }, 1);
    out.shieldBlock = R.mech.springs.block === bl0 + 1 && R.mech.springs.hit === h1 && a.shield === 0 && a.stun <= 0;
    // A ile bırakma: kutu arkada, bırakanı zıplatmaz.
    speedUp();
    a.item = 'spring';
    const d0 = R.mech.springs.drop, h2 = R.mech.springs.hit;
    R.useItem(a.id);
    hold();
    const sp = R.springs.at(-1);
    const back = sp ? (((a.dist - sp.ms) % R.track.L) + R.track.L) % R.track.L : -1;
    out.dropBehind = R.mech.springs.drop === d0 + 1 && !!sp && sp.owner === a && back > 1 && back < 6;
    R.drive(a.id, { b: false });
    R.simulate(1.5);
    out.ownSafe = R.mech.springs.hit === h2;
    R.drive(a.id, null);
    return out;
  });
  check(r.springHit && r.springH > 1.2 && r.springStun > 0 && r.springStun <= 1.5, `zıplatan kutu: araç havalanır (${r.springH.toFixed(1)} m), sersemleme ≤1,5 sn (${r.springStun.toFixed(2)})`, JSON.stringify(r.springDbg));
  check(r.immune && r.springGone, 'zıplatan kutu: sersemleme sonrası dokunulmazlık, çarpan kutu yok olur');
  check(r.shieldBlock, 'zıplatan kutu: kalkan korur (kalkan tükenir, sersemleme yok)');
  check(r.dropBehind && r.ownSafe, 'zıplatan kutu: A ile arkaya bırakılır, bırakanı zıplatmaz');
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}
