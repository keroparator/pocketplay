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
  await page.goto(`${base}/games/racer/screen.html?auto=1&humans=0&bots=${cars}&track=${track}`);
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
 * Drift viraj sınırı: deneme pistinin iki U dönüşünde (26 ve 45 m) yön tutularak drift yapan araç iç duvara
 * değmez. Üç ayar yolun ortasından, normal ayar (Orta) ayrıca iki yandan girer.
 */
export async function runDriftArc(browser, base) {
  log('\n[drift] U dönüşlerinde yön tutulu drift · deneme pisti');
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'drift', errors);
  await page.goto(`${base}/games/racer/screen.html?test=1&auto=1&humans=0&bots=1&track=test&intro=0`);
  await waitFor(() => page.evaluate(() => ['countdown', 'race'].includes(window.__racer?.phase)), 'yarış açılışı', 30_000);
  const r = await page.evaluate(() => {
    const R = window.__racer;
    R.paused = true;
    while (R.phase !== 'race') R.simulate(0.1);
    const a = R.cars[0], t = R.track;
    a.itemT = 1e9;
    // Uzun keskin bölümler = U dönüşleri.
    const arcs = [];
    for (let s = 0, s0 = null; s < t.L; s++) {
      const on = Math.abs(t.at(s).k) > 1 / 60;
      if (on && s0 == null) s0 = s;
      if (!on && s0 != null) {
        if (s - s0 > 70) arcs.push({ s0, s1: s, dir: Math.sign(t.at((s0 + s) / 2).k) });
        s0 = null;
      }
    }
    const runs = [];
    for (const [preset, d] of [[0, 0], [1, 0], [2, 0], [1, -4], [1, 4]]) {
      for (const { s0, s1, dir } of arcs) {
        R.driftPreset = preset;
        R.drive(a.id, { s: 0, b: false });
        R.simulate(1 / 60);
        Object.assign(a, { br: -1, s: s0, d, dist: s0 + t.L, psi: 0, beta: 0, steer: 0, v: 31.5, y: t.roadY(s0, d), vy: 0, air: false, stun: 0, item: null });
        R.drive(a.id, { s: dir, b: true });
        R.simulate(1 / 60);
        R.drive(a.id, { s: dir, b: false });
        let inner = -99;
        for (let i = 0; i < 600 && a.s < s1; i++) {
          R.simulate(1 / 60);
          inner = Math.max(inner, a.d * dir);
        }
        runs.push({ preset, d, len: s1 - s0, inner, done: a.s >= s1 && a.drift });
      }
    }
    return { arcs: arcs.length, lim: t.wallD - 0.95, runs };
  });
  check(r.arcs === 2 && r.runs.every((x) => x.done), 'iki U dönüşü de yön tutulu driftle dönüldü', JSON.stringify(r.runs));
  const worst = Math.max(...r.runs.map((x) => x.inner));
  check(worst < r.lim - 0.1, `drift iç duvara değmez (merkezden içe en çok ${worst.toFixed(1)} m, duvar ${r.lim.toFixed(1)} m)`, JSON.stringify(r.runs));
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}

/**
 * Kestirme ağızları (şehir, kar; ayrılma ve katılma): ana yolda ağzın önünden drift yönü tutulurken viraj sınırı kalkmaz, dönüş hızı
 * birden sıçramaz (100 ms içindeki artış ölçülür; araç ana yolda ve duvardan uzakken).
 */
export async function runDriftMouth(browser, base) {
  for (const track of ['city', 'snow']) {
    log(`\n[drift] kestirme ağzında yön tutulu drift · ${track}`);
    const errors = [];
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    watchErrors(page, 'drift', errors);
    await page.goto(`${base}/games/racer/screen.html?test=1&auto=1&humans=0&bots=1&track=${track}&intro=0`);
    await waitFor(() => page.evaluate(() => ['countdown', 'race'].includes(window.__racer?.phase)), 'yarış açılışı', 30_000);
    const r = await page.evaluate(() => {
      const R = window.__racer;
      R.paused = true;
      while (R.phase !== 'race') R.simulate(0.1);
      const a = R.cars[0], t = R.track;
      a.itemT = 1e9;
      const open = (s) => t.openSide[t.idx(s)];
      const runs = [], mouths = [];
      // Ağız: kestirmenin ucu (sA, sB) çevresinde bariyerin açık olduğu bölümün başı.
      for (const end of [t.branches[0].sA, t.branches[0].sB]) {
        let s0 = Math.round(end) - 60;
        while (!open(s0) && s0 < end + 40) s0++;
        const dir = open(s0);
        mouths.push({ s0, dir });
        for (const preset of [0, 1, 2]) {
          for (const before of [10, 20, 30]) {
            R.driftPreset = preset;
            // Önceki koşunun drifti bitsin.
            R.drive(a.id, { s: 0, b: false });
            R.simulate(0.5);
            const s = s0 - before;
            Object.assign(a, { br: -1, s, d: 0, dist: s + t.L, psi: 0, beta: 0, steer: 0, v: 27, y: t.roadY(s, 0), vy: 0, air: false, stun: 0, scrape: 0, item: null });
            R.drive(a.id, { s: dir, b: true });
            R.simulate(1 / 60);
            R.drive(a.id, { s: dir, b: false });
            const om = [];
            let jump = 0, reached = false;
            for (let i = 0; i < 150; i++) {
              const psi = a.psi, at = a.s, k = t.at(at).k;
              R.simulate(1 / 60);
              if (a.br >= 0 || !a.drift || Math.abs(a.d) >= t.wallD - 1) break;
              om.push((dir * (a.psi - psi + k * (a.s - at))) * 60);
              reached ||= open(a.s) === dir;
              // İlk 0,3 sn: direksiyon ve drift başlangıcı.
              if (om.length > 24) jump = Math.max(jump, om.at(-1) - om.at(-7));
            }
            runs.push({ s0, preset, before, jump: +jump.toFixed(2), reached });
          }
        }
      }
      return { mouths, runs };
    });
    check(r.mouths.every((m) => m.dir !== 0) && r.runs.every((x) => x.reached), `drift iki ağza da ulaştı (s≈${r.mouths.map((m) => m.s0).join(', ')})`, JSON.stringify(r));
    const worst = Math.max(...r.runs.map((x) => x.jump));
    check(worst < 0.8, `ağızda dönüş hızı sıçramaz (100 ms'de en çok ${worst.toFixed(2)} rad/s artış)`, JSON.stringify(r.runs));
    check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
    await page.context().close();
  }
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
 * Drift ve zıplatan kutu (15 Aralık 2026, plan.md D1–D6, D10). Girdi `__racer.drive` ile zorlanır (yalnız
 * verilen alanlar; diğerleri bot sürüşü), simülasyon çizimsiz adım adım.
 * - Drift: yön + B tıkı başlatır (B en çok 150 ms önce de olabilir), B bırakılınca sürer, yön 120 ms'den uzun
 *   bırakılınca / ters yöne basınca / B'ye yeniden basınca biter (yeniden basışta düz fren); uzun süre basılı
 *   B'ye sonradan yön eklemek drift değil; drift boost vermez.
 * - Zıplatan kutu: üstünden geçen havalanır ve ≤1,5 sn sersemler, ardından dokunulmaz; kalkan korur (tükenir);
 *   A ile bırakılan kutu arkaya düşer ve bırakanı zıplatmaz.
 */
export async function runMech(browser, base, track = 'forest') {
  log(`\n[mekanik] drift girişi ve zıplatan kutu · ${track}`);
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
      return a.v > R.tuning.DRIFT_MIN_SPEED + 2 && !a.drift;
    };
    // Yalnız a yarışta: aldığı her boost hız şeridinden olmalı (şehirde şerit var), driftten değil.
    const seq0 = a.boostSeq, pad0 = R.mech.boosts.pad;
    out.ready = speedUp();
    run({ s: 1, b: false }, 0.1);
    out.dirOnly = a.drift;
    run({ s: 1, b: true }, 0.05);
    out.tapStart = a.drift && a.driftDir === 1;
    run({ s: 1, b: false }, 0.4);
    out.holdAfterRelease = a.drift;
    run({ s: 0, b: false }, 0.08);
    run({ s: 1, b: false }, 0.05);
    out.keepOnSlip = a.drift;
    run({ s: 0, b: false }, 0.2);
    out.endOnRelease = !a.drift;
    out.ready2 = speedUp();
    run({ s: -1, b: true }, 0.05);
    run({ s: -1, b: false }, 0.2);
    out.leftStart = a.drift && a.driftDir === -1;
    run({ s: 1, b: false }, 0.05);
    out.endOnOpposite = !a.drift;
    out.ready3 = speedUp();
    run({ s: 1, b: true }, 0.05);
    run({ s: 1, b: false }, 0.2);
    const v1 = a.v;
    run({ s: 1, b: true }, 0.2);
    out.endOnRetap = !a.drift;
    out.retapBrakes = v1 - a.v > 4; // 0,2 sn tam fren ~6,8 m/s; driftte ~0,7
    out.ready4 = speedUp();
    run({ s: 0, b: true }, 0.25);
    run({ s: 1, b: true }, 0.3);
    out.brakeThenDir = !a.drift;
    out.ready5 = speedUp();
    straight();
    run({ s: 0, b: false }, 0.5);
    const v0 = a.v;
    run({ s: 0, b: true }, 0.1);
    run({ s: 1, b: true }, 0.02);
    out.earlyB = a.drift && v0 - a.v < 1.5; // frenin aldığı ~3 m/s geri verilir
    // S virajı: drift sürerken ters yön ve B (aynı adımda, B önce, B sonra) yeni yönde drift başlatır.
    out.straight = true;
    const rightDrift = () => {
      run({ s: 0, b: false }, 0.3);
      out.straight = straight() && out.straight;
      run({ s: 0, b: false }, 0.3);
      run({ s: 1, b: true }, 0.05);
      run({ s: 1, b: false }, 0.2);
      return a.drift && a.driftDir === 1;
    };
    const left = () => a.drift && a.driftDir === -1;
    out.chain = rightDrift();
    run({ s: -1, b: true }, 0.02);
    out.sameStep = left();
    out.chain = rightDrift() && out.chain;
    run({ s: 1, b: true }, 0.05);
    run({ s: -1, b: true }, 0.02);
    out.bFirst = left();
    out.chain = rightDrift() && out.chain;
    run({ s: -1, b: false }, 0.1);
    run({ s: -1, b: true }, 0.02);
    out.bLater = left();
    out.chain = rightDrift() && out.chain;
    run({ s: 1, b: true }, 0.25);
    out.sameDirBrakes = !a.drift;
    run({ s: -1, b: true }, 0.1);
    out.longB = !a.drift;
    // Erken B'yi bırakıp motor toparladıktan sonra gelen yön: geri verme basış anındaki hızı aşmaz.
    run({ s: 0, b: false }, 0.3);
    out.straight = straight() && out.straight;
    run({ s: 0, b: false }, 2);
    const vTap = a.v;
    run({ s: 0, b: true }, 0.05);
    run({ s: 0, b: false }, 0.08);
    run({ s: 1, b: false }, 0.01);
    out.overSpeed = a.v - vTap;
    out.cap = a.drift && out.overSpeed <= 0.1;
    run({ b: false }, 0.5);
    out.noBoost = a.boostSeq - seq0 === R.mech.boosts.pad - pad0;
    out.drifts = R.mech.drifts;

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
  check(r.ready && r.ready2 && r.ready3 && r.ready4 && r.ready5, 'test aracı drift hızında');
  check(!r.dirOnly && r.tapStart, 'drift: yön basılıyken B tıkı başlatır (yalnız yön başlatmaz)');
  check(r.holdAfterRelease, 'drift: B bırakılınca sürer');
  check(r.keepOnSlip && r.endOnRelease, 'drift: yön kısa kesilince sürer, bırakılınca biter');
  check(r.leftStart && r.endOnOpposite, 'drift: sola da başlar, ters yöne basınca biter');
  check(r.endOnRetap && r.retapBrakes, 'drift: B\'ye yeniden basınca biter, B basılıyken düz fren');
  check(r.brakeThenDir, 'drift: B uzun süre basılıyken yön → fren, drift değil');
  check(r.earlyB, 'drift: B yönden 0,1 sn önce basılınca da başlar');
  check(r.straight && r.chain, 'S virajı denetimi: sağ drift kuruldu');
  check(r.sameStep, 'drift: ters yön ve B aynı adımda → yeni yönde drift');
  check(r.bFirst, 'drift: B ters yönden 50 ms önce → yeni yönde drift');
  check(r.bLater, 'drift: B ters yönden 100 ms sonra → yeni yönde drift');
  check(r.sameDirBrakes && r.longB, 'drift: aynı yönde B → fren; uzun basılı B sonradan ters yönle drift başlatmaz');
  check(r.cap, `drift: erken B geri vermesi basış anındaki hızı aşmaz (fark ${r.overSpeed.toFixed(2)} m/s)`);
  check(r.noBoost, 'drift boost vermez', JSON.stringify(r));
  check(r.springHit && r.springH > 1.2 && r.springStun > 0 && r.springStun <= 1.5, `zıplatan kutu: araç havalanır (${r.springH.toFixed(1)} m), sersemleme ≤1,5 sn (${r.springStun.toFixed(2)})`, JSON.stringify(r.springDbg));
  check(r.immune && r.springGone, 'zıplatan kutu: sersemleme sonrası dokunulmazlık, çarpan kutu yok olur');
  check(r.shieldBlock, 'zıplatan kutu: kalkan korur (kalkan tükenir, sersemleme yok)');
  check(r.dropBehind && r.ownSafe, 'zıplatan kutu: A ile arkaya bırakılır, bırakanı zıplatmaz');
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}
