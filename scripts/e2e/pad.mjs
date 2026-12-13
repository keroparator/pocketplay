// Kumanda önizlemesi (play.html?demo=race|menu, ağsız): farklı telefon boyutlarında yerleşim,
// dokunma alanları, 8 yön ve çoklu dokunma. Ekran görüntüleri SHOTS klasörüne.
import { check, dirPoint, log, newPhone, padGeometry, shot, sleep, waitFor } from './lib.mjs';

const SIZES = [
  [640, 360],
  [844, 390],
  [915, 412],
];

const padLine = (page) => page.evaluate(() => window.__pad?.line ?? '');
const padBits = (page) => page.evaluate(() => window.__pad?.bits ?? 0);
// PAD_KEYS sırası: up, down, left, right, a, b
const B = { up: 1, down: 2, left: 4, right: 8, a: 16, b: 32 };

export async function runPad(browser, base) {
  log('\n[kumanda] yerleşim ve dokunma (önizleme)');
  for (const [w, h] of SIZES) {
    const ph = await newPhone(browser, { width: w, height: h });
    await ph.page.goto(`${base}/play.html?demo=race&item=rocket`);
    await ph.page.locator('.dpad').waitFor();
    const g = await padGeometry(ph.page);
    const inside = (r) => r.left >= 0 && r.top >= 0 && r.right <= w + 0.5 && r.bottom <= h + 0.5;
    const ok =
      inside(g.dpad) &&
      inside(g.a) &&
      inside(g.b) &&
      g.dpad.right <= w / 2 &&
      g.a.left >= w / 2 &&
      g.b.left >= w / 2 &&
      Math.hypot(g.a.x - g.b.x, g.a.y - g.b.y) > (g.a.w + g.b.w) / 2 &&
      g.a.w >= 48 &&
      g.sys.w >= 44 &&
      g.sys.bottom < Math.min(g.a.top, g.dpad.top + g.dpad.h * 0.2);
    check(ok, `${w}x${h}: D-pad sol yarıda, A/B sağ yarıda ve ayrık, sistem tuşu üstte`, JSON.stringify(g));
    await shot(ph.page, `pad-race-${w}x${h}`);

    if (w === 844) {
      // 8 yön: D-pad üstünde ve D-pad dışında (sol yarının kenarında) aynı sonuç.
      const want = { up: 0, down: B.down, left: B.left, right: B.right, downleft: B.down | B.left, downright: B.down | B.right };
      // ↑ yarışta kapalı: up ve çaprazları (up+…) yalnız yatay kalır.
      let all = true;
      for (const [dir, bits] of Object.entries(want)) {
        const [x, y] = dirPoint(g, dir);
        await ph.touch.down(1, x, y);
        await sleep(40);
        const got = await padBits(ph.page);
        await ph.touch.up(1);
        await sleep(40);
        if (got !== bits) {
          all = false;
          log(`    ${dir}: beklenen ${bits}, gelen ${got}`);
        }
      }
      check(all, 'yönler (↑ kapalıyken) doğru bitleri üretir');
      // Sol yarının uzak köşesi de yön alanıdır.
      await ph.touch.down(1, 6, h - 6);
      await sleep(40);
      check((await padBits(ph.page)) === (B.down | B.left), 'sol-alt köşeye dokunma ↙ (sol yarının tamamı yön alanı)');
      await ph.touch.up(1);
      // Ölü bölge.
      await ph.touch.down(1, g.dpad.x + 4, g.dpad.y + 3);
      await sleep(40);
      check((await padBits(ph.page)) === 0, 'merkezde ölü bölge');
      await ph.touch.up(1);
      // Çoklu dokunma: sol + B + A aynı anda.
      const [lx, ly] = dirPoint(g, 'left');
      await ph.touch.down(1, lx, ly);
      await ph.touch.down(2, g.b.x, g.b.y);
      await ph.touch.down(3, g.a.x, g.a.y);
      await sleep(40);
      check((await padBits(ph.page)) === (B.left | B.a | B.b), 'üç parmak: ← + B + A birlikte', await padLine(ph.page));
      await shot(ph.page, 'pad-race-multitouch');
      // Sağ başparmak B'den A'ya kayar.
      await ph.touch.up(3);
      await ph.touch.move(2, g.a.x, g.a.y);
      await sleep(40);
      check((await padBits(ph.page)) === (B.left | B.a), 'B → A kaydırma: A basılı, B bırakıldı');
      await ph.touch.up(2);
      await ph.touch.up(1);
      await sleep(40);
      check((await padBits(ph.page)) === 0, 'hepsi bırakıldı');
      // A sönükken (eşya yok) basış gitmez.
      await ph.page.goto(`${base}/play.html?demo=race&item=none`);
      await ph.page.locator('.dpad').waitFor();
      await ph.touch.down(1, g.a.x, g.a.y);
      await sleep(40);
      check((await padBits(ph.page)) === 0, 'sönük A basışı gitmez');
      await ph.touch.up(1);
      await shot(ph.page, 'pad-race-noitem');
      // Menü önizlemesi ve duraklatma paneli.
      await ph.page.goto(`${base}/play.html?demo=menu`);
      await ph.page.locator('.dpad').waitFor();
      await shot(ph.page, 'pad-menu');
      await ph.page.goto(`${base}/play.html?demo=race&paused=1`);
      await ph.page.locator('.sys-sheet').waitFor();
      await sleep(300); // açılış geçişi
      await shot(ph.page, 'pad-paused');
    }
    await ph.ctx.close();
  }
  // Dik tutuş: "yan çevir" göstergesi.
  const ph = await newPhone(browser, { width: 390, height: 844 });
  await ph.page.goto(`${base}/play.html?demo=race`);
  await waitFor(() => ph.page.locator('.rotate').isVisible(), 'yan çevir');
  check(true, 'dik tutuşta "Telefonu yan çevir"');
  await shot(ph.page, 'pad-portrait');
  await ph.ctx.close();
}
