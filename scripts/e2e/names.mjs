// İsim sınırı: platformun kabul ettiği her isim (14 karakter) bütün ekranlarda tam görünür.
// 8 telefon en geniş isimlerle girer; platform, Roket Ralli ve Su Savaşı ekranlarında hiçbir isim
// kırpılmaz ("…"), ekrandan taşmaz. Büyük ekran 720p ve 1080p'de bakılır.
import { check, log, padGeometry, press, shot, sleep, waitFor } from './lib.mjs';
import { join, openRoom } from './drop.mjs';

const NAMES = ['Keroparator', 'WWWWWWWWWWWWWW', 'Abdülkadir Şen', 'MMMMMMMMMMMMMM', 'Keroparator123', 'ĞÜŞİÖÇĞÜŞİÖÇĞÜ', 'Muhammed Emin', '@@@@@@@@@@@@@@'];
/** İsmin yazısı bundan küçük olmaz (px): 720p büyük ekran ve telefon. */
const MIN_PX = 9;
/** Bitiş sırası: en genişler önde (kürsüde yan yana gelirler). */
const WIDE = [1, 7, 3, 5, 4, 6, 2, 0].map((i) => NAMES[i]);

/** Sayfadaki isimler: kırpılan, taşan, küçük kalan. free: ekranda gezen etiketler (kenardan taşabilir). */
const audit = ({ names, free, min }) => {
  // Uzun isim önce: "Keroparator123" içinde "Keroparator" bulunmasın.
  names = [...names].sort((a, b) => b.length - a.length);
  const keys = names.flatMap((n) => [n, n.toLocaleUpperCase('tr')]);
  const bad = [];
  const seen = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let t; (t = walk.nextNode()); ) {
    const key = keys.find((k) => t.data.includes(k));
    if (!key) continue;
    const e = t.parentElement;
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const i = t.data.indexOf(key);
    const range = document.createRange();
    range.setStart(t, i);
    range.setEnd(t, i + key.length);
    const r = range.getBoundingClientRect();
    if (!r.width) continue;
    const where = `${e.closest('[class]')?.className} "${key}"`;
    seen.add(names[Math.floor(keys.indexOf(key) / 2)]);
    for (let a = e; a && a !== document.body; a = a.parentElement) {
      if (getComputedStyle(a).overflowX === 'visible') continue;
      const b = a.getBoundingClientRect();
      // Kesirli: 0,03 px taşma bile "…" çıkarıyordu (27 Aralık 2026, 1440 px ekran).
      if (r.left < b.left - 0.02 || r.right > b.right + 0.02) {
        bad.push(`kesik ${where} ${Math.round(r.width)}/${Math.round(b.width)}px`);
        break;
      }
    }
    if (!free && (r.left < -1 || r.right > innerWidth + 1)) bad.push(`taşma ${where}`);
    // Ekrandaki gerçek boy (ölçekler dahil).
    const px = parseFloat(getComputedStyle(e).fontSize) * (e.offsetWidth ? e.getBoundingClientRect().width / e.offsetWidth : 1);
    if (px < min) bad.push(`küçük ${where} ${px.toFixed(1)}px`);
  }
  return { bad: [...new Set(bad)], n: seen.size };
};

export async function runNames(browser, base) {
  log('\n[isimler] 8 telefon, 14 karakterlik en geniş isimler');
  const errors = [];
  const { host, code } = await openRoom(browser, base, errors);
  const look = async (page, what, { min = 1, free = false } = {}) => {
    // Ekran açılırken (geçiş animasyonu) isimler henüz görünmeyebilir.
    const run = () => page.evaluate(audit, { names: NAMES, free, min: MIN_PX });
    await waitFor(async () => (await run()).n >= min, what, 5000).catch(() => {});
    const r = await run();
    check(r.n >= min && !r.bad.length, `${what}: ${r.n} isim tam görünüyor`, r.bad.slice(0, 10).join(' · ') || 'isim bulunamadı');
  };
  /** Büyük ekranda iki boyda bak. */
  const big = async (page, what, opt) => {
    for (const [w, h] of [[1920, 1080], [1280, 720]]) {
      await host.setViewportSize({ width: w, height: h });
      await sleep(250);
      await look(page, `${what} ${h}p`, opt);
    }
    await shot(host, `names-${what.replace(/\s+/g, '-')}`);
  };

  const enter = async (name) => {
    const ph = await join(browser, base, code, name, errors);
    await ph.page.locator('.ready').waitFor({ timeout: 15_000 });
    return ph;
  };
  // İlk giren yönetici olur; diğerleri aynı anda.
  const phones = [await enter(NAMES[0])];
  phones.push(...(await Promise.all(NAMES.slice(1).map(enter))));
  const typed = await phones[0].page.evaluate(() => localStorage.getItem('pp.name'));
  check(typed === NAMES[0], 'isim kısalmadan kaydedildi', typed);
  await big(host, 'lobi', { min: 8 });
  for (const [i, ph] of phones.entries()) if (i < 2) await look(ph.page, `telefonda oda (${ph.name})`);
  await shot(phones[1].page, 'names-telefon-oda');
  for (const ph of phones) await ph.page.locator('.ready').tap();
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu'), 'menü');
  const admin = phones[0];
  await admin.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  await sleep(300);
  await big(host, 'platform menüsü');
  for (const ph of phones.slice(0, 2)) await look(ph.page, `telefonda kumanda (${ph.name})`);
  await shot(phones[1].page, 'names-telefon-kumanda');
  const g = await padGeometry(admin.page);
  const frameOf = (game) => waitFor(() => host.frames().find((f) => f.url().includes(`/games/${game}/screen.html`)), `${game} çerçevesi`, 20_000);

  // ---------------------------------------------------------------- Roket Ralli
  await press(admin, g, 'a');
  let f = await frameOf('racer');
  await waitFor(() => f.evaluate(() => window.__racer?.phase === 'select'), 'pist seçimi', 30_000);
  await big(f, 'pist seçimi', { min: 8 });
  await f.evaluate(() => ((__racer.mode = 'cup'), __racer.startRace()));
  await waitFor(() => f.evaluate(() => __racer.phase === 'intro' && __racer.introShot != null), 'açılış turu');
  await sleep(500);
  await look(f, 'açılış turu etiketleri', { min: 0, free: true });
  await f.evaluate(() => __racer.skipIntro());
  await waitFor(() => f.evaluate(() => __racer.phase === 'race'), 'yarış', 15_000);
  await f.evaluate(() => (__racer.paused = true));
  // Sırayla herkes lider: birinci satır daha büyük yazılır.
  const lead = (i) =>
    f.evaluate((i) => {
      const max = Math.max(...__racer.cars.map((c) => c.dist));
      __racer.cars[i].dist = max + 3;
      __racer.paused = false;
    }, i).then(() => sleep(500)).then(() => f.evaluate(() => (__racer.paused = true)));
  for (let i = 0; i < 8; i++) {
    await lead(i);
    await look(f, `sıralama, lider ${NAMES[i]}`, { min: 8 });
  }
  await big(f, 'sıralama', { min: 8 });
  for (const [kind, text] of [['rocket', 'roketlendi!'], ['off', 'koptu, bot sürüyor']])
    for (const name of [NAMES[0], NAMES[1]]) {
      await f.evaluate(([kind, name, text]) => ((__racer.paused = false), __racer.notice({ kind, name, color: '#ffd23f', text })), [kind, name, text]);
      await sleep(700);
      await look(f, `duyuru ${name} ${text}`);
    }
  const finish = () =>
    f.evaluate(async (order) => {
      const R = __racer;
      R.paused = false;
      order.map((n) => R.cars.find((c) => c.name === n)).forEach((c, i) => setTimeout(() => (c.dist = R.tuning.LAPS * R.track.L + 0.1), i * 60));
    }, WIDE);
  await finish();
  await waitFor(() => f.evaluate(() => __racer.cars.every((c) => c.finished != null) && __racer.phase === 'race'), 'herkes bitirdi');
  await sleep(450);
  await look(f, 'bitiş süreleriyle sıralama', { min: 8 });
  await shot(host, 'names-bitis-sureleri');
  await waitFor(() => f.evaluate(() => __racer.phase === 'standings'), 'kupa ara tablosu', 15_000);
  await sleep(300);
  await big(f, 'kupa ara tablosu', { min: 8 });
  for (let k = 0; k < 2; k++) {
    await f.evaluate(() => (__racer.cupNext(), __racer.skipIntro()));
    await waitFor(() => f.evaluate(() => __racer.phase === 'race'), 'sonraki yarış', 20_000);
    await finish();
    await waitFor(() => f.evaluate(() => __racer.phase === 'standings'), 'ara tablo', 20_000);
  }
  await f.evaluate(() => __racer.cupNext());
  await waitFor(() => f.evaluate(() => __racer.phase === 'results'), 'kürsü');
  await sleep(2500);
  await big(f, 'kürsü', { min: 8 });
  const tags = await f.evaluate(() => {
    const r = [...document.querySelectorAll('.ptag')].map((e) => e.getBoundingClientRect());
    const hit = r.some((a, i) => r.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
    const title = document.querySelector('.ptitle').getBoundingClientRect();
    return { n: r.length, hit, title: r.some((a) => a.top < title.bottom) };
  });
  check(tags.n === 3 && !tags.hit && !tags.title, 'kürsüde etiketler birbirine ve başlığa binmiyor', JSON.stringify(tags));

  // ---------------------------------------------------------------- sistem menüsü, sonra Su Savaşı
  const sys = await padGeometry(admin.page);
  await admin.touch.tap(sys.sys.x, sys.sys.y);
  await sleep(600);
  await big(host, 'duraklatma');
  for (const ph of phones.slice(0, 2)) await look(ph.page, `telefonda duraklatma (${ph.name})`, { min: 0 });
  await admin.page.locator('button', { hasText: 'Menüye dön' }).tap();
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu'), 'platform menüsü');
  await admin.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  await sleep(300);
  const sel = () => host.evaluate(() => [...document.querySelectorAll('.shelf .tile')].findIndex((t) => t.classList.contains('sel')));
  for (let i = 0; i < 8 && (await sel()) !== 1; i++) {
    await press(admin, g, 'right');
    await sleep(150);
  }
  await press(admin, g, 'a');
  f = await frameOf('water');
  await waitFor(() => f.evaluate(() => window.__water?.phase === 'menu'), 'Su Savaşı menüsü', 30_000);
  await press(admin, g, 'a');
  await waitFor(() => f.evaluate(() => __water.phase === 'teams'), 'takım seçme');
  await big(f, 'takım seçme ortada', { min: 8 });
  for (const [i, ph] of phones.entries()) {
    await press(ph, g, i % 2 ? 'right' : 'left');
    await press(ph, g, 'a');
  }
  await waitFor(() => f.evaluate(() => __water.select.canStart), 'herkes hazır');
  await big(f, 'takım seçme hazır', { min: 8 });
  await press(admin, g, 'a');
  await waitFor(() => f.evaluate(() => __water.phase === 'match'), 'maç');
  await sleep(400);
  await big(f, 'su savaşı maçı', { min: 8, free: true });
  // En geniş isim en geniş ikinciyi eler: ortadaki haber satırı.
  await f.evaluate((names) => {
    const W = __water;
    W.simulate(4);
    const [a, b] = names.map((n) => W.sim.fighters.find((x) => x.slot.name === n));
    Object.assign(a, { x: -2, z: 1.5, tank: 12, alive: true });
    Object.assign(b, { x: 1, z: 1.5, wet: 90, safe: 0, alive: true });
    W.drive(a.slot.id, { fire: true, aim: 0 });
    W.simulate(1);
    W.drive(a.slot.id, null);
  }, [NAMES[1], NAMES[4]]);
  check(await f.evaluate(() => document.querySelectorAll('.feed div').length > 0), 'eleme haberi çıktı');
  await look(f, 'su savaşı haber satırı', { free: true });
  await shot(host, 'names-su-savaşı-haber');
  await f.evaluate(() => ((__water.sim.match.score[0] = 9), (__water.sim.match.left = 0.01), __water.simulate(1)));
  await waitFor(() => f.evaluate(() => __water.phase === 'results'), 'su savaşı sonucu', 20_000);
  await sleep(200);
  await big(f, 'su savaşı sonucu', { min: 8 });

  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  for (const ph of phones) await ph.ctx.close();
  await host.context().close();
}
