// Su Savaşı. runWaterRules: platformsuz, çizimsiz ilerletilen simülasyonla kurallar ve 2/4/8 kişilik
// tam maçlar. runWater: gerçek telefon sayfalarıyla menü → takım seçme → joystick → kopma → sonuç.
import { check, log, padGeometry, press, shot, sleep, waitFor, watchErrors } from './lib.mjs';
import { join, openRoom } from './drop.mjs';

const COLORS = ['#4cc9f0', '#ffd23f', '#3ddc97', '#b388ff', '#f25c78', '#5b8cff', '#ff9ecd', '#9be15d'];

export async function runWaterRules(browser, base) {
  log('\n[su savaşı] kurallar ve tam maçlar');
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'su savaşı', errors);
  await page.goto(`${base}/games/water/screen.html?humans=4&bots=0&auto=1`);
  await waitFor(() => page.evaluate(() => window.__water?.phase === 'match'), 'maç açıldı');
  await page.evaluate(() => {
    const W = window.__water;
    W.paused = true; // zaman yalnız simulate ile ilerler
    W.simulate(3.1);
    /** Karakteri yerine koy, ötekileri köşeye al. */
    window.put = (id, x, z, face = 0) => Object.assign(W.sim.fighters.find((f) => f.slot.id === id), { x, z, vx: 0, vz: 0, face, wet: 0, safe: 0, tank: 12, cool: 0, alive: true });
    window.F = (id) => W.sim.fighters.find((f) => f.slot.id === id);
    window.park = () => ['k1', 'k2', 'k3', 'k4'].forEach((id, i) => { W.drive(id, {}); put(id, i % 2 ? 8.5 : -8.5, i < 2 ? -4.5 : 4.5); });
    park();
  });
  const run = (fn, arg) => page.evaluate(fn, arg);

  check(await run(() => __water.sim.map.size === 'small' && F('k1').side === 0 && F('k2').side === 1), '4 kişi: küçük arena, 2v2');

  // ---------------------------------------------------------------- ateş, ıslanma, ölme
  const hits = await run(() => {
    put('k1', -2, 0);
    put('k2', 2, 0);
    __water.drive('k1', { fire: true });
    const seen = [];
    let last = 0;
    let t = 0;
    while (F('k2').alive && t < 5) {
      __water.simulate(1 / 60);
      t += 1 / 60;
      if (F('k2').wet > last) seen.push(Math.round((last = F('k2').wet)));
    }
    __water.drive('k1', {});
    return { seen, t, alive: F('k2').alive, kills: F('k1').kills, tank: F('k1').tank };
  });
  check(!hits.alive && hits.seen.length === 3 && hits.seen[0] === 34 && hits.seen[1] === 68, '3 isabette ölür, ıslanma her isabette üçte bir', JSON.stringify(hits));
  check(hits.kills === 1 && hits.tank <= 9, 'öldürme atana yazılır, depo azalır', JSON.stringify(hits));
  const back = await run(() => {
    const zone = __water.sim.zone;
    const out = { early: null };
    __water.simulate(2.7);
    out.early = F('k2').alive;
    __water.simulate(0.4);
    const f = F('k2');
    return { ...out, alive: f.alive, wet: f.wet, safe: f.safe, dz: Math.hypot(f.x - zone.at.x, f.z - zone.at.z), de: Math.min(...['k1', 'k3'].map((id) => Math.hypot(f.x - F(id).x, f.z - F(id).z))) };
  });
  check(back.early === false && back.alive && back.wet === 0 && back.safe > 1, '3 sn sonra kuru ve kısa süre dokunulmaz döner', JSON.stringify(back));
  check(back.dz > 5 && back.de > 5, 'bölgeden ve rakipten uzakta doğar', JSON.stringify(back));
  const safe = await run(() => {
    put('k1', -2, 0);
    Object.assign(put('k2', 1, 0), { safe: 1.5 });
    put('k3', -0.5, 0); // takım arkadaşı arada
    __water.drive('k1', { fire: true });
    __water.simulate(0.3);
    const shielded = F('k2').wet;
    F('k2').safe = 0;
    __water.simulate(0.5);
    __water.drive('k1', {});
    return { shielded, enemy: F('k2').wet, ally: F('k3').wet };
  });
  check(safe.shielded === 0, 'dokunulmazken ıslanmaz');
  check(safe.ally === 0 && safe.enemy > 0, 'dost ateşi yok: su takım arkadaşından geçer', JSON.stringify(safe));
  const dry = await run(() => {
    park();
    Object.assign(F('k2'), { wet: 34, dryIn: 3 });
    __water.simulate(2.5);
    const a = F('k2').wet;
    __water.simulate(2.6);
    return [a, F('k2').wet];
  });
  check(dry[0] === 34 && dry[1] === 0, 'vurulmayınca kurur', dry.join(' → '));
  const wall = await run(() => {
    const w = __water.sim.map.walls.find((x) => x.kind === 'bench' && x.x > 0 && x.hd > x.hw);
    put('k1', w.x - 1.5, w.z);
    put('k2', w.x + 1.5, w.z);
    __water.drive('k1', { fire: true });
    __water.simulate(1.2);
    __water.drive('k1', { x: 1 });
    __water.simulate(1);
    const x = F('k1').x;
    __water.drive('k1', {});
    return { wet: F('k2').wet, x, edge: w.x - w.hw };
  });
  check(wall.wet === 0 && wall.x < wall.edge, 'siper suyu ve yürüyeni durdurur', JSON.stringify(wall));

  // ---------------------------------------------------------------- yürüme, yuvarlanma, depo
  const move = await run(() => {
    park();
    // Alt kenar boyunca, saksıya varmadan.
    const go = (i) => { put('k1', -8, 4.3); __water.drive('k1', i); __water.simulate(1); __water.drive('k1', {}); return F('k1').x + 8; };
    const full = go({ x: 1 });
    const slow = go({ x: 0.4 });
    put('k1', -8, 4.3);
    __water.drive('k1', { x: 1, roll: true });
    __water.simulate(1 / 60);
    __water.drive('k1', { x: 1 });
    const before = F('k1').wet;
    const rolling = F('k1').rolling;
    __water.sim.shots.push({ x: F('k1').x + 0.5, z: F('k1').z, vx: -15, vz: 0, left: 2, side: 1, by: F('k2') });
    __water.simulate(0.2);
    __water.drive('k1', {});
    return { full, slow, rolling, wet: F('k1').wet - before, dash: F('k1').x + 8 };
  });
  check(move.full > 4.5 && move.slow > 1.7 && move.slow < 2.3, 'hız joystick şiddetiyle değişir', JSON.stringify(move));
  check(move.rolling > 0 && move.dash > 2 && move.wet === 0, 'yuvarlanma hızlandırır, sürerken su değmez', JSON.stringify(move));
  const tank = await run(() => {
    park();
    Object.assign(put('k1', -5, 4.3), { tank: 0.2, refillIn: 1.2 });
    __water.drive('k1', { fire: true });
    __water.simulate(0.5);
    const empty = __water.sim.shots.length;
    __water.drive('k1', {});
    __water.simulate(1);
    const slow = F('k1').tank;
    const tap = __water.sim.map.taps[0];
    Object.assign(put('k1', tap.x, tap.z + 0.8), { tank: 0 });
    __water.simulate(1);
    return { empty, slow, tap: F('k1').tank };
  });
  check(tank.empty === 0 && tank.slow > 0 && tank.slow < 3 && tank.tap > 8, 'depo boşken atılmaz; beklerken yavaş, muslukta hızlı dolar', JSON.stringify(tank));

  // ---------------------------------------------------------------- bölge
  const zone = await run(() => {
    park();
    const s = __water.sim;
    Object.assign(s.zone, { left: 45, next: null, hold: [0, 0] });
    const at = (id, dx) => put(id, s.zone.at.x + dx, s.zone.at.z);
    const gain = (sec) => { const a = [...s.match.score]; __water.simulate(sec); return s.match.score.map((v, i) => v - a[i]); };
    at('k1', 0);
    const one = gain(5.05);
    at('k3', 1.2);
    const two = gain(5);
    at('k2', -1.2);
    const both = gain(3);
    park();
    const none = gain(2);
    at('k4', 0);
    const other = gain(3.1);
    park();
    const from = { ...s.zone.at };
    s.zone.left = 6;
    const early = s.zone.next;
    __water.simulate(1.2);
    const next = s.zone.next && { ...s.zone.next };
    __water.simulate(5);
    return { one, two, both, none, other, early, next, from, to: { ...s.zone.at }, left: s.zone.left };
  });
  check(zone.one.join() === '5,0', 'tek başına tutan takım saniyede 1 puan alır', zone.one.join());
  check(zone.two.join() === '5,0', 'içerideki kişi sayısı hızı değiştirmez', zone.two.join());
  check(zone.both.join() === '0,0' && zone.none.join() === '0,0' && zone.other.join() === '0,3', 'iki takım içerideyken ve boşken puan yok; öbür takım da alır', JSON.stringify(zone));
  check(!zone.early && !!zone.next && zone.to.x === zone.next.x && zone.to.z === zone.next.z && zone.to.x !== zone.from.x && zone.left > 43, 'bölge yer değiştirir, yeni yeri 5 sn önceden belli', JSON.stringify(zone));

  // ---------------------------------------------------------------- süre, beraberlik, sonuç
  const golden = await run(() => {
    park();
    const s = __water.sim;
    s.match.score = [7, 7];
    s.match.left = 0.05;
    __water.simulate(2);
    const g = { golden: s.match.golden, phase: s.match.phase };
    put('k2', s.zone.at.x, s.zone.at.z);
    __water.simulate(1.1);
    const w = s.match.winner;
    __water.simulate(2);
    return { ...g, w, score: s.match.score.join('-'), phase2: __water.phase, title: document.querySelector('.panel h1').textContent, rows: document.querySelectorAll('.res .sq').length };
  });
  check(golden.golden && golden.phase === 'play' && golden.w === 1 && golden.score === '7-8', 'süre berabere bitince sonraki puanı alan kazanır', JSON.stringify(golden));
  check(golden.phase2 === 'results' && golden.title === 'Mavi kazandı' && golden.rows === 4, 'sonuç: kazanan ve kişi başı öldürme', JSON.stringify(golden));
  await shot(page, 'water-results');

  // ---------------------------------------------------------------- takım seçme kuralları ve kadro
  const teams = await run((colors) => {
    const S = __water.select;
    const mk = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `P${i}`, color: colors[i], admin: i === 0 }));
    S.sync(mk(6));
    S.reopen();
    S.fill = false;
    for (let i = 0; i < 6; i++) S.press(`p${i}`, ['left']);
    const cap = [S.count(0), S.count(null)];
    S.press('p4', ['a']); // ortada: hazır olamaz
    const mid = S.members[4].ready;
    for (let i = 0; i < 4; i++) S.press(`p${i}`, ['a']);
    S.press('p1', ['right']); // hazırken sütun değişmez
    const locked = S.members[1].side;
    S.sync(mk(4));
    const oneSided = [S.allReady, S.canStart];
    S.fill = true;
    const withBots = S.canStart;
    S.press('p3', ['b']);
    const undone = S.canStart;
    return { cap, mid, locked, oneSided, withBots, undone };
  }, COLORS);
  check(teams.cap.join() === '4,2', 'takım başına en fazla 4', teams.cap.join());
  check(!teams.mid && teams.locked === 0, 'ortadayken hazır olunmaz, hazırken takım değişmez');
  check(teams.oneSided.join() === 'true,false' && teams.withBots && !teams.undone, 'botsuz boş takımla başlamaz, botla başlar; B hazırı geri alır', JSON.stringify(teams));

  // Tam maçlar: insanların yerini "kopmuş" sayıp bot sürer; maç baştan sona biter.
  for (const n of [2, 4, 8])
    for (const bots of [1, 0]) {
      const p = await page.context().newPage();
      watchErrors(p, `maç ${n}`, errors);
      await p.goto(`${base}/games/water/screen.html?humans=${n}&bots=${bots}&auto=1`);
      await waitFor(() => p.evaluate(() => window.__water?.phase === 'match'), 'maç');
      const r = await p.evaluate(() => {
        const W = window.__water;
        W.paused = true;
        W.setPlayers(W.select.members.map((m) => ({ id: m.id, name: m.name, color: m.color, admin: m.admin, away: true })));
        const size = [W.sim.map.size, W.sim.fighters.length];
        let t = 0;
        while (W.phase === 'match' && t < 600) {
          W.simulate(5);
          t += 5;
        }
        const m = W.sim.match;
        return { size: size.join(), t, phase: W.phase, winner: m.winner, score: m.score.join('-'), kills: W.sim.fighters.reduce((a, f) => a + f.kills, 0) };
      });
      const want = bots || n > 4 ? 'large,8' : `small,${n}`;
      check(r.phase === 'results' && r.winner !== null && r.size === want && r.kills > 0, `${n} oyuncu, bot ${bots ? 'açık' : 'kapalı'}: maç bitti (${r.size.replace(',', ', ')} kişi, ${r.score}, ${r.kills} öldürme)`, JSON.stringify(r));
      if (n === 2) {
        // Kadro: ortada katılan ve ayrılan.
        const c = await p.evaluate((colors) => {
          const W = window.__water;
          const mk = (ids) => ids.map((id) => ({ id, name: id, color: colors[Number(id.slice(1)) - 1], admin: id === 'k1' }));
          const bot = (f) => f.slot.bot;
          const cnt = () => `${W.sim.fighters.length}/${W.sim.fighters.filter(bot).length}`;
          const out = [cnt()];
          W.setPlayers(mk(['k1', 'k2', 'k3']));
          out.push(cnt());
          W.setPlayers(mk(['k1', 'k2']));
          out.push(cnt());
          W.setPlayers(mk(['k1']));
          out.push(cnt());
          return out.join(' ');
        }, COLORS);
        // karakter/bot: başta, 3. kişi katılınca, ayrılınca, bir takım boşalınca
        const exp = bots ? '8/6 8/5 8/6 8/7' : '2/0 3/0 2/0 2/1';
        check(c === exp, bots ? 'bot açık: katılan botun yerine geçer, ayrılanın yerini bot alır' : 'bot kapalı: katılan az kişili takıma girer, ayrılan çıkar (boş kalan takıma bot)', c);
      }
      await p.close();
    }

  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}

export async function runWater(browser, base) {
  log('\n[su savaşı] telefonlarla: menü → takım seçme → maç → kopma → sonuç');
  const errors = [];
  const { host, code } = await openRoom(browser, base, errors);
  const phones = [];
  for (const [i, name] of ['Ayşe', 'Mert', 'Zeynep'].entries()) {
    const ph = await join(browser, base, code, name, errors, { relay: i === 2 });
    await ph.page.locator('.ready').waitFor({ timeout: 15_000 });
    phones.push(ph);
  }
  const [admin, mert, zeynep] = phones;
  await waitFor(() => mert.page.evaluate(() => document.querySelector('.badge')?.dataset.kind === 'p2p'), 'Mert P2P');
  for (const ph of phones) await ph.page.locator('.ready').tap();
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu'), 'menü');
  await admin.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  await sleep(300);
  const titles = await host.evaluate(() => document.querySelector('.shelf').textContent);
  check(['Roket Ralli', 'Su Savaşı', 'Halı Saha', 'Pişti'].every((t) => titles.includes(t)) && !/Bomba|Düello|Çiz|Sumo/.test(titles), 'raf: Roket Ralli, Su Savaşı, Halı Saha, Pişti', titles);
  const g = await padGeometry(admin.page);
  const open = async () => {
    const sel = () => host.evaluate(() => [...document.querySelectorAll('.shelf .tile')].findIndex((t) => t.classList.contains('sel')));
    for (let i = 0; i < 8 && (await sel()) !== 1; i++) {
      await press(admin, g, 'right');
      await sleep(150);
    }
    await shot(host, 'water-1-platform-menu');
    await press(admin, g, 'a');
    return waitFor(() => host.frames().find((f) => f.url().includes('/games/water/screen.html')), 'oyun çerçevesi');
  };
  const frame = await open();
  const water = (fn, arg) => frame.evaluate(fn, arg);
  const until = (fn, what, arg, ms) => waitFor(() => water(fn, arg), what, ms).then(() => true, () => false);
  check(await until(() => window.__water?.phase === 'menu', 'oyun menüsü', undefined, 20_000), 'Su Savaşı açıldı, menü');

  // ---------------------------------------------------------------- menü ve takım seçme
  await press(admin, g, 'up');
  await press(admin, g, 'a');
  check(await until(() => __water.row === 'fill' && __water.select.fill === false, 'bot kapalı'), 'yönetici "Botla doldur"u kapatır');
  await press(mert, g, 'a');
  await sleep(200);
  check(await water(() => __water.select.fill === false), 'yönetici olmayan menüyü değiştiremez');
  await press(admin, g, 'down');
  await press(admin, g, 'a');
  check(await until(() => __water.phase === 'teams', 'takım seçme'), 'takım seçme ekranı');
  check(await water(() => __water.select.members.every((m) => m.side === null) && document.querySelectorAll('.tcol[data-side="mid"] .tm').length === 3), 'herkes ortada başlar');
  const side = (name) => water((n) => document.querySelector(`.tcols`) && [...document.querySelectorAll('.tm[data-id]')].find((e) => e.textContent.includes(n))?.closest('.tcol').dataset.side, name);
  await press(admin, g, 'left');
  await press(mert, g, 'right');
  await press(zeynep, g, 'right');
  check(await waitFor(async () => (await side('Ayşe')) === '0' && (await side('Mert')) === '1' && (await side('Zeynep')) === '1', 'sütunlar').catch(() => false), '← sola, → sağa geçer (aktarımdaki telefon da)');
  await press(zeynep, g, 'left');
  await press(zeynep, g, 'left');
  check(await waitFor(async () => (await side('Zeynep')) === '0', 'Zeynep sola').catch(() => false), 'ortadan geçip öbür takıma');
  await press(admin, g, 'a');
  await press(mert, g, 'a');
  await press(admin, g, 'a');
  await sleep(200);
  check(await water(() => __water.phase === 'teams'), 'herkes hazır olmadan başlamaz');
  await shot(host, 'water-2-teams');
  await press(zeynep, g, 'a');
  await until(() => __water.select.canStart, 'herkes hazır');
  await press(mert, g, 'a');
  await sleep(200);
  check(await water(() => __water.phase === 'teams'), 'yönetici olmayan başlatamaz');
  await press(admin, g, 'a');
  check(await until(() => __water.phase === 'match', 'maç'), 'herkes hazır, yönetici A → maç');
  check(await water(() => __water.sim.fighters.length === 3 && __water.sim.map.size === 'small'), 'bot kapalı: 2v1, küçük arena');

  // ---------------------------------------------------------------- kumanda
  for (const ph of phones) await ph.page.locator('.gp .stick').waitFor({ timeout: 10_000 });
  await water(() => (document.title = 'x') && __water.simulate(3.2));
  const idOf = (ph) => ph.page.evaluate(() => localStorage.getItem('pp.pid'));
  const mid = await idOf(mert);
  const zid = await idOf(zeynep);
  const f = (id) => water((pid) => {
    const x = __water.sim.fighters.find((o) => o.slot.id === pid);
    return x && { x: x.x, z: x.z, vx: x.vx, vz: x.vz, v: Math.hypot(x.vx, x.vz), tank: x.tank, away: x.slot.away, bot: x.slot.bot, face: x.face, rollCool: x.rollCool };
  }, id);
  const clear = (id) => water((pid) => Object.assign(__water.sim.fighters.find((o) => o.slot.id === pid), { x: 0, z: 1.5, wet: 0, tank: 12, alive: true }), id);
  const near = (v, w) => Math.abs(v - w) < 0.35;
  for (const [ph, id, how] of [[mert, mid, 'P2P'], [zeynep, zid, 'aktarım']]) {
    const s = await padGeometry(ph.page);
    await clear(id);
    await ph.touch.down(1, 150, 220);
    await ph.touch.move(1, 150, 220 - 50);
    check(!!(await waitFor(async () => { const q = await f(id); return near(q.vz, -5) && near(q.vx, 0); }, 'yukarı').catch(() => false)), `${how}: joystick yukarı → tam hız yukarı`, JSON.stringify(await f(id)));
    await clear(id);
    await ph.touch.move(1, 150 + 16, 220);
    check(!!(await waitFor(async () => { const q = await f(id); return near(q.vx, 2) && near(q.vz, 0); }, 'yavaş sağ').catch(() => false)), `${how}: az kaydırınca yavaş yürür`, JSON.stringify(await f(id)));
    // Joystick + ateş birlikte: bakış kilitli, yan yan yürür.
    await clear(id);
    await ph.touch.down(2, s.a.x, s.a.y);
    await ph.touch.move(1, 150, 220 + 50);
    check(!!(await waitFor(async () => { const q = await f(id); return q.vz > 3 && q.tank < 11 && Math.cos(q.face) > 0.9; }, 'ateş + yürü').catch(() => false)), `${how}: joystick ile Ateş aynı anda, bakış kilitli kalır`, JSON.stringify(await f(id)));
    check(!!(await waitFor(() => ph.page.evaluate(() => parseFloat(document.querySelector('.pbtn.a .val')?.getAttribute('stroke-dasharray')) < 95), 'halka').catch(() => false)), `${how}: düğmede kalan su azalır`);
    if (how === 'P2P') await shot(ph.page, 'water-4-pad');
    await ph.touch.up(2);
    await ph.touch.up(1);
    check(!!(await waitFor(async () => (await f(id)).v < 0.01, 'dur').catch(() => false)), `${how}: bırakınca durur`);
    // Kısa Yuvarlan dokunuşu kaybolmaz.
    await clear(id);
    await water((pid) => (__water.sim.fighters.find((q) => q.slot.id === pid).rollCool = 0), id);
    await ph.touch.tap(s.b.x, s.b.y, 20);
    check(!!(await waitFor(async () => { return (await f(id)).rollCool > 0; }, 'yuvarlan', 4000).catch(() => false)), `${how}: kısa Yuvarlan dokunuşu çalışır`);
  }
  const face = await mert.page.evaluate(() => ['a', 'b'].map((k) => document.querySelector(`.pbtn.${k}`).textContent.trim()).join());
  check(face === 'Ateş,Yuvarlan', 'düğme yazıları', face);
  await shot(host, 'water-3-match');

  // ---------------------------------------------------------------- kopma ve dönüş
  await clear(mid);
  await mert.touch.down(1, 150, 220);
  await mert.touch.move(1, 200, 220);
  await waitFor(async () => (await f(mid)).v > 3, 'yürüyor');
  await mert.page.evaluate(() => {
    window.__cut(true);
    window.__cutP2P();
  });
  check(!!(await waitFor(async () => (await f(mid))?.away, 'koptu', 15_000).catch(() => false)), 'bağlantı kopunca karakter kalır (bot kapalıyken de)');
  const from = await f(mid);
  await water(() => __water.simulate(1.5));
  const to = await f(mid);
  check(!!to && !to.bot && (Math.hypot(to.x - from.x, to.z - from.z) > 0.5 || Math.hypot(to.x, to.z) < 2.2), 'kopanı bot oynar (bölgeye gider)', JSON.stringify([from, to]));
  await mert.touch.up(1);
  await mert.page.evaluate(() => window.__unblock());
  check(!!(await waitFor(async () => (await f(mid))?.away === false, 'döndü', 10_000).catch(() => false)), 'dönünce karakter yine oyuncuda');
  check(!!(await waitFor(async () => (await f(mid)).v < 0.01, 'dönünce durgun').catch(() => false)), 'dönüşte eski joystick basılı kalmamış');
  await mert.page.locator('.gp .stick').waitFor({ timeout: 10_000 });
  await clear(mid);
  await mert.touch.down(1, 150, 220);
  await mert.touch.move(1, 100, 220);
  check(!!(await waitFor(async () => (await f(mid)).vx < -3, 'sola').catch(() => false)), 'dönüşten sonra joystick çalışır');
  await mert.touch.up(1);

  // ---------------------------------------------------------------- duraklatma, sonuç, rövanş
  await admin.page.locator('.sys').tap();
  check(await until(() => __water.paused, 'duraklatıldı'), 'sistem tuşu duraklatır');
  await admin.page.locator('.sys-sheet .btn', { hasText: 'Devam' }).tap();
  check(await until(() => !__water.paused, 'devam'), 'Devam sürdürür');
  await waitFor(async () => !(await admin.page.locator('.sys-sheet').isVisible()), 'duraklatma kapandı');
  const finish = () => water(() => {
    __water.sim.match.score = [99, 3];
    __water.sim.fighters.forEach((o) => Object.assign(o, o.side ? { x: 8, z: 4 } : { x: __water.sim.zone.at.x, z: __water.sim.zone.at.z, alive: true, wet: 0 }));
    __water.simulate(4);
    return `${__water.phase} ${__water.sim.match.winner} ${__water.sim.match.score.join('-')}`;
  });
  const end = await finish();
  check(end === 'results 0 100-3', '100 puana varan kazanır, sonuç ekranı', end);
  await admin.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  await shot(host, 'water-5-results');
  await sleep(800);
  await press(mert, g, 'a');
  await sleep(200);
  check(await water(() => __water.phase === 'results'), 'yönetici olmayan rövanş başlatamaz');
  const ids = () => water(() => __water.sim?.fighters.map((o) => o.slot.id + o.side).sort().join());
  const before = await ids();
  await press(admin, g, 'a');
  check((await until(() => __water.phase === 'match', 'rövanş')) && (await ids()) === before && (await water(() => __water.sim.match.score.join() === '0,0')), 'A → aynı kadroyla rövanş');
  await water(() => __water.simulate(3.2));
  await finish();
  await admin.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  await sleep(800);
  await press(admin, g, 'b');
  check(await until(() => __water.phase === 'teams' && __water.select.members.every((m) => m.side !== null && !m.ready), 'takımlar'), 'B → takım seçme, herkes eski takımında');
  await admin.page.locator('.sys').tap();
  await admin.page.locator('.sys-sheet .btn', { hasText: 'Menüye dön' }).tap();
  check(!!(await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu'), 'menü').catch(() => false)), 'Menüye dön → platform menüsü');
  check(!!(await waitFor(async () => (await mert.page.locator('.gp .dpad').count()) === 1 && (await mert.page.locator('.gp .stick').count()) === 0, 'menü kumandası').catch(() => false)), 'telefon menü kumandasına döndü');

  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  for (const ph of phones) await ph.ctx.close();
  await host.context().close();
}
