// Bağlantı kopması, rövanş ve dolu oda.
// - Yarışta sunucu bağlantısı kopan oyuncu: P2P sürüyorsa hiçbir şey değişmez; P2P de giderse aracını
//   bot sürer, dönünce direksiyon yine onun. Aktarım yolundaki telefon da aracını kaybetmez.
// - Sonuç ekranında A rövanş (aynı kadro ve pist), B pist seçimi; süre dolunca da pist seçimi (platforma dönmez).
// - 9. telefon "Oda dolu" görür; yer açılınca "Tekrar dene" ile girer.
import { check, dirPoint, log, newPhone, padGeometry, press, shot, sleep, waitFor, watchErrors } from './lib.mjs';

/** Sayfanın soketlerini test edilebilir yapar: __cut(engelle) sunucu bağlantısını koparır, __cutP2P() P2P'yi. */
export function hookSockets() {
  const ws = [];
  const pcs = [];
  let blocked = false;
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(url, p) {
      // Engelliyken kimsenin dinlemediği bir kapıya gider (ağ yok gibi).
      super(blocked ? 'ws://127.0.0.1:9/' : url, p);
      ws.push(this);
    }
  };
  const PC = window.RTCPeerConnection;
  if (PC)
    window.RTCPeerConnection = class extends PC {
      constructor(...a) {
        super(...a);
        pcs.push(this);
      }
    };
  window.__cut = (block) => {
    blocked = block;
    ws.at(-1).close();
  };
  window.__unblock = () => (blocked = false);
  window.__cutP2P = () => pcs.forEach((p) => p.close());
  window.__wsOpen = () => ws.at(-1).readyState === 1;
}

export async function openRoom(browser, base, errors) {
  const host = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  watchErrors(host, 'ana ekran', errors);
  await host.goto(`${base}/`);
  const code = await waitFor(() => host.locator('.lobby .pin').textContent().then((t) => (/^\d{4}$/.test(t ?? '') ? t : null)), 'oda kodu');
  return { host, code };
}

export async function join(browser, base, code, name, errors, opts = {}) {
  const ph = await newPhone(browser, opts);
  await ph.ctx.addInitScript(hookSockets);
  watchErrors(ph.page, name, errors);
  await ph.page.goto(`${base}/play.html?r=${code}`);
  await ph.page.locator('.text-input').fill(name);
  await ph.page.locator('button[type=submit]').click();
  return { ...ph, name };
}

export async function runDrop(browser, base) {
  log('\n[kopma] yarışta bağlantı kopması, rövanş');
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
  await press(admin, await padGeometry(admin.page), 'a');
  const frame = await waitFor(() => host.frames().find((f) => f.url().includes('/games/racer/screen.html')), 'oyun çerçevesi');
  const racer = (fn, arg) => frame.evaluate(fn, arg);
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'game'), 'oyun fazı');
  await waitFor(() => racer(() => window.__racer?.phase === 'select' && window.__racer.track), 'pist seçimi', 20_000);
  await racer(() => {
    window.__racer.startRace();
    window.__racer.simulate(11);
  });
  check((await racer(() => window.__racer.phase)) === 'race', 'yarış başladı');

  const car = (id) =>
    racer((pid) => {
      const c = window.__racer.cars.find((x) => x.id === pid);
      return c ? { away: c.away, s: c.inS, dist: c.dist } : null;
    }, id);
  const steers = async (ph, pid) => {
    const g = await padGeometry(ph.page);
    const [x, y] = dirPoint(g, 'left');
    await ph.touch.down(1, x, y);
    const ok = await waitFor(async () => (await car(pid))?.s === -1, `${ph.name} direksiyon`, 5000).then(() => true, () => false);
    await ph.touch.up(1);
    return ok && (await waitFor(async () => (await car(pid))?.s === 0, `${ph.name} bırak`, 5000).then(() => true, () => false));
  };
  const pidOf = (ph) => ph.page.evaluate(() => localStorage.getItem('pp.pid'));
  const mid = await pidOf(mert);
  const zid = await pidOf(zeynep);
  for (const ph of phones) await ph.page.locator('.gp .lr').waitFor({ timeout: 10_000 });

  // 1) Sunucu bağlantısı kopuk, P2P sağlam.
  await mert.page.evaluate(() => window.__cut(true));
  await sleep(1500);
  const a = await car(mid);
  check(!!a && !a.away, 'sunucu koptu, P2P sağlam → araç yarışta ve oyuncuda', JSON.stringify(a));
  check(await steers(mert, mid), 'bu sırada direksiyon P2P üzerinden çalışır');

  // 2) P2P de gitti: araç kalır, bot sürer.
  await mert.page.evaluate(() => window.__cutP2P());
  const gone = await waitFor(async () => (await car(mid))?.away, 'araç bota geçti', 15_000).catch(() => false);
  check(!!gone, 'P2P de koptu → araç silinmez, bot sürer');
  const d0 = (await car(mid))?.dist ?? 0;
  await racer(() => window.__racer.simulate(4));
  const d1 = (await car(mid))?.dist ?? 0;
  check(d1 - d0 > 40, 'bot aracı ilerletir', `${(d1 - d0).toFixed(0)} m`);
  await shot(host, 'drop-1-away');

  // 3) Geri dönüş: direksiyon oyuncuda.
  await mert.page.evaluate(() => window.__unblock());
  check(!!(await waitFor(async () => (await car(mid))?.away === false, 'geri döndü', 10_000).catch(() => false)), 'telefon dönünce araç yine oyuncuda');
  check(await steers(mert, mid), 'dönüşten sonra direksiyon çalışır');

  // 4) Aktarım yolundaki telefon bir an kopar.
  await zeynep.page.evaluate(() => window.__cut(false));
  await waitFor(() => zeynep.page.evaluate(() => window.__wsOpen()), 'Zeynep yeniden bağlandı');
  check(!!(await waitFor(async () => (await car(zid))?.away === false, 'Zeynep döndü', 5000).catch(() => false)), 'aktarımdaki telefon kısa kopmada aracını kaybetmez');
  check(await steers(zeynep, zid), 'aktarımda dönüşten sonra direksiyon çalışır');

  // ---------------------------------------------------------------- rövanş
  const finish = () =>
    racer(() => {
      window.__racer.cars.forEach((c, i) => (c.finished = window.__racer.raceTime + i));
      window.__racer.simulate(3);
      return window.__racer.phase;
    });
  const before = await racer(() => ({ ids: window.__racer.cars.map((c) => c.id).sort(), sel: window.__racer.sel }));
  check((await finish()) === 'results', 'yarış bitti, sonuç ekranı');
  await admin.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  const g = await padGeometry(admin.page);
  await press(admin, g, 'a');
  await waitFor(() => racer(() => window.__racer.phase !== 'results'), 'sonuçtan çıkış');
  const after = await racer(() => ({ phase: window.__racer.phase, ids: window.__racer.cars.map((c) => c.id).sort(), sel: window.__racer.sel }));
  check(['intro', 'countdown', 'race'].includes(after.phase) && after.sel === before.sel && after.ids.join() === before.ids.join(), 'sonuçta A → aynı kadro ve pistle rövanş', JSON.stringify(after));
  await racer(() => window.__racer.simulate(11));
  check((await finish()) === 'results', 'rövanş bitti');
  await admin.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  await press(admin, g, 'b');
  check(!!(await waitFor(() => racer(() => window.__racer.phase === 'select'), 'pist seçimi').catch(() => false)), 'sonuçta B → pist seçimi');

  // Süre dolunca (25 sn) oyunda kalınır: tek yarışta ve kupada pist seçimi, platform hâlâ oyunda.
  const timeUp = async (what) => {
    await racer(() => window.__racer.simulate(26));
    await sleep(500); // platforma dönülseydi mesaj bu sürede işlenirdi
    const at = { oyun: await racer(() => window.__racer.phase).catch(() => 'kapandı'), platform: await host.evaluate(() => document.body.dataset.phase) };
    check(at.oyun === 'select' && at.platform === 'game', `${what}: süre dolunca pist seçimi, platform menüsü açılmaz`, JSON.stringify(at));
  };
  const race = async () => {
    await racer(() => window.__racer.simulate(11));
    return finish();
  };
  await racer(() => window.__racer.startRace());
  check((await race()) === 'results', 'üçüncü yarış bitti');
  await timeUp('tek yarış');
  await racer(() => {
    window.__racer.mode = 'cup';
    window.__racer.startRace();
  });
  const races = await racer(() => window.__racer.cup.order.length);
  for (let i = 0; i < races; i++) {
    await race();
    await racer(() => window.__racer.cupNext());
  }
  check((await racer(() => window.__racer.phase)) === 'results', `kupa bitti (${races} yarış), kürsü`);
  await timeUp('kupa');

  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  for (const ph of phones) await ph.ctx.close();
  await host.context().close();
}

export async function runFull(browser, base) {
  log('\n[dolu oda] 8 kişi + 9. telefon');
  const errors = [];
  const { host, code } = await openRoom(browser, base, errors);
  const phones = [];
  for (let i = 1; i <= 8; i++) {
    const ph = await join(browser, base, code, `Oyuncu ${i}`, errors);
    await ph.page.locator('.ready').waitFor({ timeout: 15_000 });
    phones.push(ph);
  }
  check(true, '8 telefon katıldı');
  const ninth = await join(browser, base, code, 'Dokuzuncu', errors);
  const full = ninth.page.locator('.join-title', { hasText: 'Oda dolu' });
  check(await full.waitFor({ timeout: 8000 }).then(() => true, () => false), '9. telefon "Oda dolu" ekranını görür');
  await sleep(1500);
  check(await full.isVisible(), 'ekran kalıcı ("Bağlanıyor…"a dönmez)');
  await shot(ninth.page, 'full-1-ninth');
  const retry = ninth.page.locator('button', { hasText: 'Tekrar dene' });
  await retry.tap();
  await sleep(1500);
  check(await full.isVisible(), 'oda hâlâ doluyken tekrar deneme yine "Oda dolu"');
  const count = () => host.locator('.lobby').textContent();
  check(!(await count()).includes('Dokuzuncu'), '9. kişi ana ekranda görünmez');
  await phones[7].ctx.close();
  await waitFor(async () => !(await count()).includes('Oyuncu 8'), '8. oyuncu ayrıldı', 15_000);
  await retry.tap();
  check(await ninth.page.locator('.ready').waitFor({ timeout: 10_000 }).then(() => true, () => false), 'yer açılınca "Tekrar dene" ile girer');

  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  for (const ph of [...phones.slice(0, 7), ninth]) await ph.ctx.close();
  await host.context().close();
}
