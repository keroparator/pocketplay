// Ayarlar: yönetici menüde Ayarlar kartına gider, üç ayarı ortak kumandayla değiştirir, B ile
// döner; ana ekran yenilenince ayarlar korunur; titreşim kapalıyken ne kumanda tuşu ne oyunun
// vibrate isteği telefona ulaşır (açıkken ulaşır); oyun ayarları SDK'dan okur (settings(),
// onSettings); doğrudan açılışta adres parametreleri.
import { check, log, newPhone, padGeometry, press, shot, sleep, waitFor, watchErrors } from './lib.mjs';

/** Telefonda navigator.vibrate çağrılarını say (gerçek titreşim yerine). */
async function countVibrate(ctx) {
  await ctx.addInitScript(() => {
    window.__vib = 0;
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: () => {
        window.__vib++;
        return true;
      },
    });
  });
}

const vib = (ph) => ph.page.evaluate(() => window.__vib);
const phase = (host) => host.evaluate(() => document.body.dataset.phase);
const value = (host, key) => host.evaluate((k) => document.querySelector(`.setting[data-key="${k}"] .seg-opt.on`)?.textContent, key);
const selRow = (host) => host.evaluate(() => document.querySelector('.setting.sel')?.getAttribute('data-key'));
const selTile = (host) => host.evaluate(() => [...document.querySelectorAll('.shelf .tile')].findIndex((t) => t.classList.contains('sel')));

export async function runSettings(browser, base) {
  log('\n[ayarlar] menüde Ayarlar, kalıcılık, titreşim yutma, SDK');
  const errors = [];
  const host = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(host, 'ana ekran', errors);
  await host.goto(`${base}/`);
  const code = await waitFor(
    () => host.locator('.lobby .pin').textContent().then((t) => (/^\d{4}$/.test(t ?? '') ? t : null)),
    'oda kodu',
  );

  const phones = [];
  for (const name of ['Kerem', 'Ece']) {
    const ph = await newPhone(browser);
    await countVibrate(ph.ctx);
    watchErrors(ph.page, name, errors);
    await ph.page.goto(`${base}/play.html?r=${code}`);
    await ph.page.locator('.text-input').fill(name);
    await ph.page.locator('button[type=submit]').click();
    await ph.page.locator('.ready').waitFor({ timeout: 15_000 });
    phones.push({ ...ph, name });
  }
  const [admin, guest] = phones;
  const readyAll = async () => {
    for (const ph of phones) await ph.page.locator('.ready').tap();
    await waitFor(async () => (await phase(host)) === 'menu', 'menü', 15_000);
    await admin.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  };
  await readyAll();
  let g = await padGeometry(admin.page);

  /** Menüde üst bardan Ayarlar ikonuna çık (↑) ve aç. */
  const openSettings = async () => {
    const inTop = () => host.evaluate(() => document.querySelector('.top-item.sel')?.getAttribute('data-top') ?? null);
    if (!(await inTop())) await press(admin, g, 'up');
    for (let i = 0; i < 6 && (await inTop()) !== 'settings'; i++) await press(admin, g, 'right');
    check((await inTop()) === 'settings', 'menü üst barında Ayarlar seçildi');
    await press(admin, g, 'a');
    await waitFor(async () => (await phase(host)) === 'settings', 'ayarlar ekranı');
  };

  // ---------------------------------------------------------------- değiştir
  await openSettings();
  check(true, 'A → Ayarlar ekranı');
  check(
    (await value(host, 'quality')) === 'Yüksek' && (await value(host, 'sound')) === 'Açık' && (await value(host, 'vibration')) === 'Açık',
    'varsayılan: Yüksek, Açık, Açık',
  );
  check((await selRow(host)) === 'quality', 'ilk satır seçili');
  await shot(host, 'settings-1-host-1280');
  await shot(admin.page, 'settings-2-pad-admin');

  const vibBefore = await vib(admin);
  await press(admin, g, 'right');
  check(await waitFor(async () => (await value(host, 'quality')) === 'Düşük', 'düşük').catch(() => false), '→ Grafik kalitesi Düşük');
  check((await vib(admin)) > vibBefore, 'titreşim açıkken kumanda tuşu titreşir');
  await press(admin, g, 'left');
  check(await waitFor(async () => (await value(host, 'quality')) === 'Yüksek', 'yüksek').catch(() => false), '← Grafik kalitesi Yüksek');
  await press(admin, g, 'a');
  check(await waitFor(async () => (await value(host, 'quality')) === 'Düşük', 'A düşük').catch(() => false), 'A → değer değişti (Düşük)');
  await press(admin, g, 'down');
  check(await waitFor(async () => (await selRow(host)) === 'sound', 'ses satırı').catch(() => false), '↓ → Ses satırı');
  await press(admin, g, 'a');
  check(await waitFor(async () => (await value(host, 'sound')) === 'Kapalı', 'ses kapalı').catch(() => false), 'A → Ses Kapalı');
  await press(admin, g, 'down');
  await press(admin, g, 'down'); // son satırda kalır
  check((await selRow(host)) === 'vibration', '↓ → Titreşim satırı (sonda durur)');
  await press(admin, g, 'a');
  check(await waitFor(async () => (await value(host, 'vibration')) === 'Kapalı', 'titreşim kapalı').catch(() => false), 'A → Titreşim Kapalı');
  await sleep(300);
  const quiet = await vib(admin);
  await press(admin, g, 'up');
  await press(admin, g, 'down');
  await sleep(200);
  check((await vib(admin)) === quiet, 'titreşim kapalıyken kumanda tuşu titreşmez');
  await shot(host, 'settings-3-host-changed-1280');
  await host.setViewportSize({ width: 1920, height: 1080 });
  await sleep(250);
  await shot(host, 'settings-4-host-changed-1920');
  await host.setViewportSize({ width: 1280, height: 720 });

  await press(admin, g, 'b');
  check(await waitFor(async () => (await phase(host)) === 'menu', 'B menü').catch(() => false), 'B → menüye dönüldü');
  check(
    (await host.evaluate(() => document.querySelector('.top-item.sel')?.getAttribute('data-top'))) === 'settings',
    'menü üst barında Ayarlar seçili kaldı',
  );
  // ↓ ile oyun rafına geri in.
  await press(admin, g, 'down');
  check(await waitFor(() => host.evaluate(() => !document.querySelector('.top-item.sel')), 'rafa dönüş').catch(() => false), '↓ → oyun rafına dönüldü');
  const stored = await host.evaluate(() => JSON.parse(localStorage.getItem('pp.settings') ?? 'null'));
  check(stored?.quality === 'low' && stored?.sound === false && stored?.vibration === false, 'ayarlar ana ekran tarayıcısında saklandı');

  // ---------------------------------------------------------------- ana ekran yenilenince
  await host.reload();
  await waitFor(async () => (await phase(host)) === 'lobby', 'yenileme sonrası lobi');
  await waitFor(() => host.evaluate(() => document.querySelectorAll('.lobby .prow').length === 2), 'telefonlar geri döndü', 20_000);
  await admin.page.locator('.ready').waitFor({ timeout: 15_000 });
  await guest.page.locator('.ready').waitFor({ timeout: 15_000 });
  await readyAll();
  g = await padGeometry(admin.page);
  await openSettings();
  check(
    (await value(host, 'quality')) === 'Düşük' && (await value(host, 'sound')) === 'Kapalı' && (await value(host, 'vibration')) === 'Kapalı',
    'ana ekran yenilenince ayarlar korundu',
  );
  await press(admin, g, 'b');
  await waitFor(async () => (await phase(host)) === 'menu', 'menü');

  // ---------------------------------------------------------------- oyun: SDK ve titreşim
  const launchRacer = async () => {
    if (await host.evaluate(() => !!document.querySelector('.top-item.sel'))) await press(admin, g, 'down');
    for (let i = 0; i < 10 && (await selTile(host)) !== 0; i++) await press(admin, g, 'right');
    await press(admin, g, 'a');
    await waitFor(async () => (await phase(host)) === 'game', 'oyun');
    const frame = await waitFor(() => host.frames().find((f) => f.url().includes('/games/racer/screen.html')), 'oyun çerçevesi');
    await waitFor(() => frame.evaluate(() => !!window.__ppSdk && !!window.__racer), 'SDK', 20_000);
    return frame;
  };
  const exitGame = async () => {
    await admin.page.locator('.sys').tap();
    await admin.page.locator('.sys-sheet .btn', { hasText: 'Menüye dön' }).tap();
    await waitFor(async () => (await phase(host)) === 'menu', 'menüye dönüş');
  };

  let frame = await launchRacer();
  const s1 = await frame.evaluate(() => window.__ppSdk.settings());
  check(s1.quality === 'low' && s1.sound === false && s1.vibration === false, 'oyun ayarları SDK settings() ile okur', JSON.stringify(s1));
  check(/[?&]quality=low/.test(frame.url()) && /[?&]sound=0/.test(frame.url()), 'oyun adresinde ayar parametreleri (ilk satırdan doğru)');
  const gv = await vib(guest);
  const guestPid = await guest.page.evaluate(() => localStorage.getItem('pp.pid'));
  await frame.evaluate((pid) => {
    window.__ppSdk.vibrate('*', 80);
    window.__ppSdk.vibrate(pid, [40, 30, 40]);
  }, guestPid);
  await sleep(500);
  check((await vib(guest)) === gv, 'titreşim kapalıyken oyunun vibrate isteği telefona ulaşmaz');

  // onSettings: ana ekran oyuna yeni ayar yollar (ileride oyun içi menü için yol).
  await frame.evaluate(() => {
    window.__gotSettings = [];
    window.__ppSdk.onSettings((s, prev) => window.__gotSettings.push([s, prev]));
  });
  await host.evaluate(() =>
    document.querySelector('.game iframe').contentWindow.postMessage({ pp: 'settings', settings: { quality: 'high', sound: false, vibration: false } }, '*'),
  );
  const got = await waitFor(() => frame.evaluate(() => window.__gotSettings.length && window.__gotSettings), 'onSettings').catch(() => null);
  check(
    !!got && got.length === 1 && got[0][0].quality === 'high' && got[0][1].quality === 'low',
    'ayar değişince SDK onSettings(yeni, eski) çağrılır',
    JSON.stringify(got),
  );
  await host.evaluate(() =>
    document.querySelector('.game iframe').contentWindow.postMessage({ pp: 'settings', settings: { quality: 'high', sound: false, vibration: false } }, '*'),
  );
  await sleep(200);
  check((await frame.evaluate(() => window.__gotSettings.length)) === 1, 'aynı ayar tekrar olay üretmez');
  await exitGame();

  // Titreşimi aç: aynı istek bu kez telefona ulaşır (kontrol).
  await openSettings();
  await press(admin, g, 'down');
  await press(admin, g, 'down');
  await press(admin, g, 'left');
  check(await waitFor(async () => (await value(host, 'vibration')) === 'Açık', 'titreşim açık').catch(() => false), '← Titreşim Açık');
  await press(admin, g, 'b');
  await waitFor(async () => (await phase(host)) === 'menu', 'menü');
  frame = await launchRacer();
  check((await frame.evaluate(() => window.__ppSdk.settings().vibration)) === true, 'SDK titreşimi açık görüyor');
  const gv2 = await vib(guest);
  await frame.evaluate((pid) => window.__ppSdk.vibrate(pid, 60), guestPid);
  check(
    await waitFor(async () => (await vib(guest)) > gv2, 'titreşim ulaştı').catch(() => false),
    'titreşim açıkken oyunun vibrate isteği telefona ulaşır',
  );
  await exitGame();

  // ---------------------------------------------------------------- doğrudan açılış
  const solo = await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  watchErrors(solo, 'standalone', errors);
  await solo.goto(`${base}/games/racer/screen.html?quality=low&sound=0`);
  await waitFor(() => solo.evaluate(() => !!window.__ppSdk), 'standalone SDK', 20_000);
  const s3 = await solo.evaluate(() => window.__ppSdk.settings());
  check(s3.quality === 'low' && s3.sound === false && s3.vibration === true, 'doğrudan açılışta ?quality=low&sound=0 okunur', JSON.stringify(s3));
  await solo.goto(`${base}/games/racer/screen.html`);
  await waitFor(() => solo.evaluate(() => !!window.__ppSdk), 'standalone SDK 2', 20_000);
  const s4 = await solo.evaluate(() => window.__ppSdk.settings());
  check(s4.quality === 'high' && s4.sound === true && s4.vibration === true, 'parametresiz doğrudan açılış: varsayılanlar');
  await solo.context().close();

  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  for (const ph of phones) await ph.ctx.close();
  await host.context().close();
}
