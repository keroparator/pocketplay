// Oyuncu rengi (platform): girişte otomatik boş renk, lobide telefondan değiştirme, alınmış renk
// seçilemez, aynı anda aynı renk isteği (biri kazanır), ana ekranda anında güncelleme, telefon
// yenilenince kayıtlı renk, kayıtlı renk alınmışsa en yakın boş renk, menüde renk paneli.
import { check, log, newPhone, shot, sleep, waitFor, watchErrors } from './lib.mjs';

// packages/protocol PLAYER_COLORS ile aynı sıra.
const COLORS = ['#4cc9f0', '#ffd23f', '#3ddc97', '#b388ff', '#f25c78', '#5b8cff', '#ff9ecd', '#9be15d'];

/** protocol pickColor ile aynı ("redmean" uzaklığı, eşitlikte palet sırası). */
function nearestFree(pref, used) {
  const p = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const dist = (a, b) => {
    const r = (p(a, 0) + p(b, 0)) / 2;
    const dr = p(a, 0) - p(b, 0);
    const dg = p(a, 1) - p(b, 1);
    const db = p(a, 2) - p(b, 2);
    return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db);
  };
  return COLORS.filter((c) => !used.includes(c)).sort((x, y) => dist(pref, x) - dist(pref, y))[0];
}

/** Telefonun ana ekranın gönderdiği durumdaki kendi rengi (seçili daire). */
const myColor = (page) => page.evaluate(() => document.querySelector('.swatch.on')?.getAttribute('data-color') ?? null);
/** Ana ekran lobisinde oyuncunun avatar rengi. */
const hostColor = (host, name) =>
  host.evaluate((n) => {
    const row = [...document.querySelectorAll('.lobby .prow')].find((r) => r.querySelector('.pname')?.textContent === n);
    return row ? getComputedStyle(row.querySelector('.avatar')).backgroundColor : null;
  }, name);
const rgb = (hex) => `rgb(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)})`;

async function join(browser, base, code, name, errors, opts = {}) {
  const ph = await newPhone(browser, { width: 390, height: 844, ...opts });
  if (opts.pref) await ph.ctx.addInitScript((c) => localStorage.setItem('pp.color', c), opts.pref);
  watchErrors(ph.page, name, errors);
  await ph.page.goto(`${base}/play.html?r=${code}`);
  await ph.page.locator('.text-input').fill(name);
  await ph.page.locator('button[type=submit]').click();
  await ph.page.locator('.swatch.on').waitFor({ timeout: 15_000 });
  return { ...ph, name };
}

export async function runColor(browser, base) {
  log('\n[renk] otomatik renk, lobide seçim, çakışma, kayıtlı renk');
  const errors = [];
  const host = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(host, 'ana ekran', errors);
  await host.goto(`${base}/`);
  const code = await waitFor(
    () => host.locator('.lobby .pin').textContent().then((t) => (/^\d{4}$/.test(t ?? '') ? t : null)),
    'oda kodu',
  );

  // ---------------------------------------------------------------- otomatik renk
  const a = await join(browser, base, code, 'Ayşe', errors);
  const b = await join(browser, base, code, 'Mert', errors);
  const ca = await myColor(a.page);
  const cb = await myColor(b.page);
  check(COLORS.includes(ca) && COLORS.includes(cb) && ca !== cb, `iki telefon farklı otomatik renk aldı (${ca}, ${cb})`);
  check(
    await waitFor(async () => (await hostColor(host, 'Mert')) === rgb(cb), 'ana ekran rengi').catch(() => false),
    'ana ekran lobisinde renkler telefondakiyle aynı',
  );
  check(
    await b.page.locator(`.swatch[data-color="${ca}"]`).isDisabled(),
    'alınmış renk telefonda seçilemez (soluk, devre dışı)',
  );
  check(await a.page.evaluate(() => localStorage.getItem('pp.color')), 'ilk verilen renk telefonda saklandı');

  // ---------------------------------------------------------------- lobide değiştirme
  const pick = COLORS.find((c) => c !== ca && c !== cb && c !== COLORS[3]);
  await b.page.locator(`.swatch[data-color="${pick}"]`).tap();
  check(await waitFor(async () => (await myColor(b.page)) === pick, 'B yeni renk').catch(() => false), 'lobide renk değişti');
  check(
    await waitFor(async () => (await hostColor(host, 'Mert')) === rgb(pick), 'ana ekran güncellendi').catch(() => false),
    'ana ekranda renk anında güncellendi',
  );
  check(
    await waitFor(() => a.page.locator(`.swatch[data-color="${pick}"]`).isDisabled(), 'A için alınmış').catch(() => false),
    'diğer telefonda yeni renk alınmış görünür, eski renk serbest',
  );
  check(!(await a.page.locator(`.swatch[data-color="${cb}"]`).isDisabled()), 'bırakılan renk yeniden seçilebilir');
  check((await b.page.evaluate(() => localStorage.getItem('pp.color'))) === pick, 'seçilen renk telefonda saklandı');
  await shot(b.page, 'color-1-phone-lobby-portrait');

  // ---------------------------------------------------------------- aynı anda aynı renk
  const race = COLORS[3];
  await Promise.all(
    [a, b].map((ph) => ph.page.evaluate((c) => document.querySelector(`.swatch[data-color="${c}"]`)?.click(), race)),
  );
  await sleep(600);
  const ra = await myColor(a.page);
  const rb = await myColor(b.page);
  const winners = [ra, rb].filter((c) => c === race).length;
  check(winners === 1, `aynı anda aynı renk: biri aldı (${ra === race ? 'Ayşe' : 'Mert'})`, `${ra} ${rb}`);
  check(ra === race ? rb === pick : ra === ca, 'kaybeden eski rengini korudu');
  const loser = ra === race ? b : a;
  check(
    await loser.page.locator('.toast').filter({ hasText: 'alınmış' }).waitFor({ timeout: 3000 }).then(() => true, () => false),
    'kaybedene "Bu renk alınmış" bildirimi',
  );

  // ---------------------------------------------------------------- yenileyince kayıtlı renk
  const saved = await b.page.evaluate(() => localStorage.getItem('pp.color'));
  await b.page.reload();
  await b.page.locator('.swatch.on').waitFor({ timeout: 15_000 });
  check(
    await waitFor(async () => (await myColor(b.page)) === saved, 'yenileme sonrası renk').catch(() => false),
    'telefon yenilenince kayıtlı rengi geri aldı',
    `${await myColor(b.page)} ≠ ${saved}`,
  );

  // ---------------------------------------------------------------- kayıtlı renk alınmışsa
  const used = [await myColor(a.page), await myColor(b.page)];
  const want = used[0];
  const c = await join(browser, base, code, 'Zeynep', errors, { width: 844, height: 390, pref: want });
  const got = await myColor(c.page);
  const expect = nearestFree(want, used);
  check(got === expect, `kayıtlı renk alınmış → en yakın boş renk (${want} → ${got})`, `beklenen ${expect}`);
  check(
    (await c.page.evaluate(() => localStorage.getItem('pp.color'))) === want,
    'kayıtlı tercih bozulmadı (sonraki girişte yine istenir)',
  );
  await shot(c.page, 'color-2-phone-lobby-landscape');
  await shot(host, 'color-3-host-lobby-1280');
  await host.setViewportSize({ width: 1920, height: 1080 });
  await sleep(200);
  await shot(host, 'color-4-host-lobby-1920');
  await host.setViewportSize({ width: 1280, height: 720 });

  // ---------------------------------------------------------------- menüde renk paneli
  for (const ph of [a, b, c]) await ph.page.locator('.ready').tap();
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu'), 'menü');
  // Yatay telefon (Zeynep): menüde ortak kumanda; adına dokununca renk paneli.
  await c.page.locator('.me-btn').waitFor({ timeout: 10_000 });
  await c.page.locator('.me-btn').tap();
  await c.page.locator('.color-sheet').waitFor({ timeout: 5000 });
  const menuPick = await c.page.evaluate(
    () => [...document.querySelectorAll('.color-sheet .swatch')].find((s) => !s.disabled && !s.classList.contains('on'))?.getAttribute('data-color'),
  );
  await sleep(350); // açılış geçişi
  await shot(c.page, 'color-5-phone-menu-sheet');
  await c.page.locator(`.color-sheet .swatch[data-color="${menuPick}"]`).tap();
  check(
    await waitFor(
      () =>
        host.evaluate((c) => {
          const li = [...document.querySelectorAll('.side-players li')].find((l) => l.querySelector('.pname')?.textContent === 'Zeynep');
          return li && getComputedStyle(li.querySelector('.avatar')).backgroundColor === c;
        }, rgb(menuPick)),
      'menüde renk',
    ).catch(() => false),
    'menüde adına dokunup renk değişti, ana ekran yan panelinde güncellendi',
  );

  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  for (const ph of [a, b, c]) await ph.ctx.close();
  await host.context().close();
}
