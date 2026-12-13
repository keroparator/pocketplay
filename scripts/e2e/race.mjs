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
  }
  check(z.lapsOk, 'bitirenlerin ilerlemesi 3 tur');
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
  // Mod satırı (pistin üstünde): Kupa seçilince pist satırı kalkar, tekrar Tek yarış.
  check((await r(() => window.__racer.menuRow)) === 'track' && (await r(() => window.__racer.mode)) === 'single', 'menü pistte, mod Tek yarış');
  await page.keyboard.press('ArrowUp');
  check(await row('mode', 'mod satırı'), '↑ → mod satırı');
  await page.keyboard.press('ArrowRight');
  check(await waitFor(() => r(() => window.__racer.mode === 'cup'), 'kupa').catch(() => false), '→ mod Kupa');
  check(await r(() => document.querySelector('.cards')?.classList.contains('off')), 'kupada pist kartları sönük');
  await shot(page, 'racer-menu-cup');
  await page.keyboard.press('ArrowDown');
  check(await row('start', 'BAŞLA (kupa)'), 'kupada ↓ → BAŞLA (pist satırı yok)');
  await page.keyboard.press('ArrowUp');
  await row('mode', 'mod satırı');
  await page.keyboard.press('ArrowLeft');
  check(await waitFor(() => r(() => window.__racer.mode === 'single'), 'tek yarış').catch(() => false), '← mod Tek yarış');
  await page.keyboard.press('ArrowDown');
  check(await row('track', 'pist satırı'), '↓ → pist satırı');
  await page.keyboard.press('ArrowRight');
  check(await waitFor(() => r(() => window.__racer.sel === 1), 'sağ ok').catch(() => false), '→ sonraki pist');
  await page.keyboard.press('ArrowDown');
  check(await waitFor(() => r(() => window.__racer.menuRow === 'start'), 'BAŞLA').catch(() => false), '↓ → BAŞLA (bot satırı yok)');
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
