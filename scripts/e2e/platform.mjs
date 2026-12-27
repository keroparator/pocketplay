// Platform akışı: lobi (PIN ile katılma, hazır) → menü (yönetici ortak kumandayla gezer) →
// Roket Ralli (oyun menüsünde pist/bot seçimi 8 yönle, yarış sol/sağ düzeninde) → girdi
// (direksiyon, B fren, çoklu dokunma, eşya; A/B hep aynı görünür) → sistem tuşu (duraklat, devam,
// menüye dön; kumanda 8 yöne döner).
import { check, dirPoint, log, newPhone, padGeometry, press, shot, sleep, waitFor, watchErrors } from './lib.mjs';

const NAMES = ['Ayşe', 'Mert', 'Zeynep'];

export async function runPlatform(browser, base, { phones: count = 3 } = {}) {
  log('\n[platform] lobi → menü → Roket Ralli → sistem tuşu');
  const errors = [];
  const host = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  watchErrors(host, 'ana ekran', errors);
  await host.goto(`${base}/`);
  const code = await waitFor(
    () => host.locator('.lobby .pin').textContent().then((t) => (/^\d{4}$/.test(t ?? '') ? t : null)),
    'oda kodu',
  );
  check(true, `oda açıldı (${code})`);

  // ---------------------------------------------------------------- katılma
  const phones = [];
  for (const [i, name] of NAMES.slice(0, count).entries()) {
    // Üçüncü telefon WebRTC'siz: aktarım yolu (hızlı mesaj birleştirme) da denensin.
    const ph = await newPhone(browser, { relay: i === 2 });
    watchErrors(ph.page, name, errors);
    await ph.page.goto(`${base}/play.html?r=${code}`);
    await ph.page.locator('.text-input').fill(name);
    await ph.page.locator('button[type=submit]').click();
    await ph.page.locator('.ready').waitFor({ timeout: 15_000 });
    phones.push({ ...ph, name });
  }
  check(true, `${phones.length} telefon PIN ile katıldı`);
  for (const ph of phones) await ph.page.locator('.ready').tap();
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu'), 'herkes hazır → menü');
  check(true, 'herkes hazır → menü');
  const [admin, p2, p3] = phones;

  // ---------------------------------------------------------------- platform menüsü
  for (const ph of phones) await ph.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  const g = await padGeometry(admin.page);
  check(!!g.dpad && !!g.a && !!g.b, 'telefonlarda ortak kumanda çizildi');
  check(!g.sys, 'menüde sistem tuşu yok');
  const selected = () => host.evaluate(() => [...document.querySelectorAll('.shelf .tile')].findIndex((t) => t.classList.contains('sel')));
  // Dış sunucu yanıt vermeyince sayfa beyaz kalmasın: her şey, yazı tipi dahil, kendi adresimizden.
  for (const [what, p] of [['ana ekran', host], ['telefon', admin.page]]) {
    const r = await p.evaluate(async () => {
      await document.fonts.load('700 16px Lexend', 'Aığşİ');
      return {
        fonts: [...document.fonts].filter((f) => f.family.includes('Lexend') && f.status === 'loaded').length,
        out: performance.getEntriesByType('resource').map((e) => e.name).filter((u) => /^http/.test(u) && !u.startsWith(location.origin)),
      };
    });
    check(r.fonts === 2 && !r.out.length, `${what}: yazı tipi projeden yüklendi, dış kaynak yok`, JSON.stringify(r));
  }
  check((await selected()) === 0, 'menüde ilk oyun seçili');
  await press(admin, g, 'right');
  check(await waitFor(async () => (await selected()) === 1, 'sağ → 2. oyun').catch(() => false), 'yönetici sağ → seçim ilerledi');
  await press(admin, g, 'left');
  check(await waitFor(async () => (await selected()) === 0, 'sol → 1. oyun').catch(() => false), 'yönetici sol → seçim geri');
  // Basılı tutunca tekrar (4 oyunluk rafta başa sarmaması için 600 ms tut).
  {
    const [x, y] = dirPoint(g, 'right');
    await admin.touch.down(1, x, y);
    await sleep(600);
    await admin.touch.up(1);
    await sleep(150);
    const n = await selected();
    check(n >= 2, 'yön basılı tutulunca tekrar eder', `seçili ${n}`);
    for (let i = 0; i < 8 && (await selected()) !== 0; i++) await press(admin, g, 'left');
  }
  const g2 = await padGeometry(p2.page);
  check(
    await p2.page.evaluate(() => document.querySelector('.pbtn.a')?.getAttribute('data-state') === 'off'),
    'yönetici olmayanın kumandası menüde sönük',
  );
  await press(p2, g2, 'right');
  await sleep(200);
  check((await selected()) === 0, 'yönetici olmayanın basışı menüyü değiştirmez');
  await shot(host, 'platform-1-menu');
  await shot(admin.page, 'platform-2-pad-menu-admin');
  await shot(p2.page, 'platform-3-pad-menu-guest');

  // ---------------------------------------------------------------- Roket Ralli: oyun menüsü
  await press(admin, g, 'a');
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'game'), 'A → oyun açıldı');
  check(true, 'A → Roket Ralli açıldı');
  const frame = await waitFor(() => host.frames().find((f) => f.url().includes('/games/racer/screen.html')), 'oyun çerçevesi');
  const racer = (fn, arg) => frame.evaluate(fn, arg);
  await waitFor(() => racer(() => window.__racer?.phase === 'select'), 'pist seçimi', 20_000);
  check(true, 'oyun menüsü (pist seçimi) ana ekranda');
  // A/B görünümü oyunda da aynı: harf, ikon yok, sönük değil (yönetici olmayanda da).
  const facesOn = (page) =>
    page.evaluate(() =>
      ['a', 'b'].every((k) => {
        const el = document.querySelector(`.pbtn.${k}`);
        return el && el.textContent?.trim() === k.toUpperCase() && !el.querySelector('svg') && el.getAttribute('data-state') !== 'off';
      }),
    );
  check(await waitFor(() => facesOn(p2.page), 'oyunda A/B açık').catch(() => false), 'oyun menüsünde A/B aynı görünüm, yönetici olmayanda da sönük değil');
  check((await admin.page.locator('.gp .dpad').count()) === 1, 'oyun menüsünde (pist seçimi) 8 yönlü D-pad');
  check(await admin.page.locator('.sys').isEnabled(), 'oyunda yöneticide sistem tuşu açık');
  check(!(await p2.page.locator('.sys').isEnabled()), 'yönetici olmayanda sistem tuşu sönük');

  await press(admin, g, 'right');
  check(await waitFor(() => racer(() => window.__racer.sel === 1), 'pist 2').catch(() => false), 'sağ → sonraki pist');
  await press(admin, g, 'left');
  check(await waitFor(() => racer(() => window.__racer.sel === 0), 'pist 1').catch(() => false), 'sol → önceki pist');
  // Alt şerit yatay: ↓ en baştaki Mod'a iner, ←→ Mod / Botlar / BAŞLA (uçta durur), A değiştirir, ↑ kartlar.
  const onRow = (name) => waitFor(() => racer((n) => window.__racer.menuRow === n, name), name).catch(() => false);
  await press(admin, g, 'down');
  check(await onRow('mode'), 'aşağı → Mod (şeridin başı)');
  await press(admin, g, 'right');
  check(await onRow('bots'), 'sağ → Botlar');
  await press(admin, g, 'right');
  check(await onRow('start'), 'sağ → BAŞLA');
  await press(admin, g, 'right');
  await sleep(200);
  check(await racer(() => window.__racer.menuRow === 'start'), 'sağ uçta (BAŞLA) durur');
  await press(admin, g, 'left');
  check(await onRow('bots'), 'sol → Botlar');
  await press(admin, g, 'a');
  check(await waitFor(() => racer(() => window.__racer.fillBots === false), 'botlar kapalı').catch(() => false), 'A → botlar kapandı');
  await press(admin, g, 'a');
  check(await waitFor(() => racer(() => window.__racer.fillBots === true), 'botlar açık').catch(() => false), 'A → botlar açıldı');
  await press(admin, g, 'left');
  check(await onRow('mode'), 'sol → Mod');
  await press(admin, g, 'left');
  await sleep(200);
  check(await racer(() => window.__racer.menuRow === 'mode' && window.__racer.mode === 'single'), 'sol uçta (Mod) durur');
  await press(admin, g, 'a');
  check(await waitFor(() => racer(() => window.__racer.mode === 'cup'), 'kupa').catch(() => false), 'A → mod Kupa');
  check(await racer(() => window.__racer.menuRow === 'mode'), 'mod değişince odak Mod\'da kalır');
  await press(admin, g, 'up');
  await sleep(200);
  check(await racer(() => window.__racer.menuRow === 'mode'), 'kupada yukarı bir şey yapmaz');
  await press(admin, g, 'a');
  check(await waitFor(() => racer(() => window.__racer.mode === 'single'), 'tek yarış').catch(() => false), 'A → mod Tek yarış');
  await press(admin, g, 'up');
  check(await onRow('track'), 'yukarı → pist kartları');
  await press(admin, g, 'down');
  check(await onRow('mode'), 'aşağı → yine Mod');
  await press(admin, g, 'right');
  await onRow('bots');
  await press(admin, g, 'right');
  check(await onRow('start'), 'sağ, sağ → BAŞLA');
  await shot(host, 'platform-4-racer-select');
  await press(p2, g2, 'a');
  await sleep(200);
  check(await racer(() => window.__racer.phase === 'select'), 'yönetici olmayan yarışı başlatamaz');
  await press(admin, g, 'a');
  await waitFor(() => racer(() => window.__racer.phase !== 'select'), 'yarış başladı');
  check(true, 'A → yarış başladı');
  if (await racer(() => window.__racer.phase === 'intro')) {
    await sleep(700); // BAŞLA basışı turu hemen atlatmasın diye ilk 0,4 sn korumalı
    await press(admin, g, 'a');
    await waitFor(() => racer(() => window.__racer.phase !== 'intro'), 'yönetici A → açılış turu atlandı', 10_000, 100);
    check(true, 'yönetici A → açılış turu atlandı');
  }
  await waitFor(() => racer(() => window.__racer.phase === 'race'), 'yarış fazı', 45_000, 200);
  check(true, 'geri sayım bitti, yarış');

  // ---------------------------------------------------------------- yarış girdisi
  const car = (id) => racer((pid) => {
    const c = window.__racer.cars.find((x) => x.id === pid);
    return c && { s: c.inS, b: c.inB, item: c.item };
  }, id);
  const pid2 = await p2.page.evaluate(() => localStorage.getItem('pp.pid'));
  await p2.page.locator('.gp .lr').waitFor({ timeout: 10_000 });
  const ga = await padGeometry(p2.page);
  check(!ga.dpad && !!ga.lrL && !!ga.lrR, 'yarışta Roket Ralli düzeni: yalnız büyük ← / → (D-pad yok)');
  check(await facesOn(p2.page), 'yarışta A/B aynı görünüm (fren/eşya ikonu yok)');

  const [lx, ly] = dirPoint(ga, 'left');
  await p2.touch.down(1, lx, ly);
  await p2.touch.down(2, ga.b.x, ga.b.y);
  const both = await waitFor(async () => {
    const c = await car(pid2);
    return c && c.s === -1 && c.b === true ? c : null;
  }, 'sol + B').catch(() => null);
  check(!!both, 'çoklu dokunma: sol başparmak ← + sağ başparmak B → direksiyon sol ve fren');
  await shot(p2.page, 'platform-5-pad-race-multitouch');
  await p2.touch.up(2);
  check(await waitFor(async () => {
    const c = await car(pid2);
    return c && c.s === -1 && c.b === false;
  }, 'B bırak').catch(() => false), 'B bırakılınca fren biter, direksiyon sürer');
  const [rx, ry] = dirPoint(ga, 'right');
  await p2.touch.move(1, rx, ry);
  check(await waitFor(async () => (await car(pid2))?.s === 1, 'sağa kaydır').catch(() => false), 'parmak kayınca yön değişir (→)');
  // İki başparmak ← ve → birlikte: direksiyon düz; biri kalkınca öbürü sürer.
  const [lx2, ly2] = dirPoint(ga, 'left');
  await p2.touch.down(3, lx2, ly2);
  check(await waitFor(async () => (await car(pid2))?.s === 0, '← + →').catch(() => false), '← ve → birlikte → direksiyon düz');
  await p2.touch.up(3);
  check(await waitFor(async () => (await car(pid2))?.s === 1, '→ sürer').catch(() => false), '← bırakılınca → sürer');
  await p2.touch.down(2, ga.b.x, ga.b.y);
  check(await waitFor(async () => {
    const c = await car(pid2);
    return c && c.s === 1 && c.b === true;
  }, '→ + B').catch(() => false), '→ + B → direksiyon sağ + fren (drift girdisi)');
  await p2.touch.up(2);
  await p2.touch.up(1);
  check(await waitFor(async () => {
    const c = await car(pid2);
    return c && c.s === 0 && c.b === false;
  }, 'bırak').catch(() => false), 'parmak kalkınca girdi sıfırlanır');

  // Eşya: A hep aynı görünür; eşya yokken basış boşa gider, eşya varken kullanır.
  await racer((pid) => {
    window.__racer.cars.find((x) => x.id === pid).item = null;
  }, pid2);
  const uses0 = await racer(() => window.__racer.stats.uses);
  await p2.touch.tap(ga.a.x, ga.a.y, 40);
  await sleep(250);
  check((await racer(() => window.__racer.stats.uses)) === uses0, 'eşya yokken A basışı bir şey yapmaz');
  await racer((pid) => {
    const c = window.__racer.cars.find((x) => x.id === pid);
    c.item = 'turbo';
  }, pid2);
  await sleep(200);
  check(await facesOn(p2.page), 'eşya alınca A değişmez (ikon yok, eşya ana ekranda)');
  await shot(p2.page, 'platform-6-pad-race-item');
  const uses = await racer(() => window.__racer.stats.uses);
  await p2.touch.tap(ga.a.x, ga.a.y, 25);
  check(await waitFor(async () => (await racer(() => window.__racer.stats.uses)) === uses + 1, 'eşya kullanıldı').catch(() => false), 'kısa A basışı → eşya kullanıldı');
  await shot(host, 'platform-7-race');

  // Aktarım yolundaki telefon (WebRTC yok): direksiyon ve kısa basış kaybolmaz.
  if (p3) {
    check((await p3.page.locator('.badge').textContent())?.includes('Aktarım'), '3. telefon aktarım yolunda');
    const pid3 = await p3.page.evaluate(() => localStorage.getItem('pp.pid'));
    await p3.page.locator('.gp .lr').waitFor({ timeout: 10_000 });
    const g3 = await padGeometry(p3.page);
    const [x3, y3] = dirPoint(g3, 'right');
    await p3.touch.down(1, x3, y3);
    check(await waitFor(async () => (await car(pid3))?.s === 1, 'aktarım →').catch(() => false), 'aktarımda direksiyon (→)');
    await p3.touch.up(1);
    check(await waitFor(async () => (await car(pid3))?.s === 0, 'aktarım bırak').catch(() => false), 'aktarımda bırakma');
    await racer((pid) => {
      window.__racer.cars.find((x) => x.id === pid).item = 'shield';
    }, pid3);
    const u3 = await racer(() => window.__racer.stats.uses);
    // Çok kısa basış: aynı 50 ms penceresinde bas-bırak (yalnız sayaç taşır).
    await p3.touch.tap(g3.a.x, g3.a.y, 5);
    check(await waitFor(async () => (await racer(() => window.__racer.stats.uses)) === u3 + 1, 'aktarım eşya').catch(() => false), 'aktarımda çok kısa A basışı kaybolmaz (basış sayacı)');
  }

  // ---------------------------------------------------------------- sistem tuşu
  await admin.page.locator('.sys').tap();
  await waitFor(() => host.locator('.pause').isVisible(), 'ana ekranda duraklatma');
  check(await racer(() => window.__racer.paused === true), 'sistem tuşu → oyun duraklar');
  const visible = (loc) => loc.waitFor({ timeout: 5000 }).then(() => true, () => false);
  check(await visible(admin.page.locator('.sys-sheet .btn', { hasText: 'Menüye dön' })), 'yöneticide Devam / Menüye dön');
  check(await visible(p2.page.locator('.sys-sheet')), 'diğerlerinde "Duraklatıldı"');
  await sleep(300); // açılış geçişi
  await shot(host, 'platform-8-paused');
  await shot(admin.page, 'platform-9-pad-paused');
  await admin.page.locator('.sys-sheet .btn', { hasText: 'Devam' }).tap();
  check(await waitFor(() => racer(() => window.__racer.paused === false), 'devam').catch(() => false), 'Devam → oyun sürer');
  // Kumandadaki duraklatma sayfası kapanmadan tekrar açma: eski sayfadaki düğmeye basılıp kaybolmasın
  // (ana ekran yavaş çizerken — headless yazılım GPU'su — durum gecikmeli gelir).
  await waitFor(async () => !(await admin.page.locator('.sys-sheet').isVisible()), 'kumandada duraklatma kapandı');
  await admin.page.locator('.sys').tap();
  await admin.page.locator('.sys-sheet .btn', { hasText: 'Menüye dön' }).tap();
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu'), 'menüye dönüş');
  check(true, 'Menüye dön → platform menüsü');
  await waitFor(() => admin.page.locator('.gp-caption').isVisible(), 'telefon menü kumandası');
  check(!(await admin.page.locator('.sys').count()), 'menüde telefonlar menü kumandasına döndü');
  check(
    await waitFor(async () => (await p2.page.locator('.gp .dpad').count()) === 1 && (await p2.page.locator('.gp .lr').count()) === 0, 'menüde 8 yön').catch(() => false),
    'oyundan menüye dönünce düzen 8 yöne sıfırlandı',
  );
  await shot(p2.page, 'platform-10-pad-menu-after-game');

  check(errors.length === 0, 'sayfa hatası yok', errors.slice(0, 5).join(' | '));
  for (const ph of phones) await ph.ctx.close();
  await host.context().close();
}
