// Roket Ralli tek başına (platformsuz) tam yarış: yalnız botlar, verilen araç sayısı ve pistle.
// screen.html?auto=1&humans=0&bots=N&track=T açılır, hemen duraklatılır ve simülasyon çizimsiz ilerletilir
// (__racer.simulate), sonuçlar kontrol edilir.
import { check, log, shot, waitFor, watchErrors } from './lib.mjs';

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

/** Doğrudan açılış + klavye (klavye → pad durumu): pist seçimi, başlatma, direksiyon/fren, eşya. */
export async function runKeyboard(browser, base) {
  log('\n[klavye] tek başına açılış, klavye ile seçim ve sürüş');
  const errors = [];
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(page, 'klavye', errors);
  await page.goto(`${base}/games/racer/screen.html?bots=3`);
  await waitFor(() => page.evaluate(() => window.__racer?.phase === 'select'), 'pist seçimi', 30_000);
  const r = (fn) => page.evaluate(fn);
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
  await page.keyboard.down('ArrowDown');
  check(await waitFor(async () => {
    const c = await k1();
    return c.s === 0 && c.b;
  }, '↓').catch(() => false), '↓ → fren');
  await page.keyboard.up('ArrowDown');
  await r(() => (window.__racer.cars.find((x) => x.id === 'k1').item = 'shield'));
  const uses = await r(() => window.__racer.stats.uses);
  await page.keyboard.press('Space');
  check(await waitFor(async () => (await r(() => window.__racer.stats.uses)) === uses + 1, 'eşya').catch(() => false), 'Boşluk (A) → eşya');
  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  await page.context().close();
}
