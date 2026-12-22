// Kumanda önizlemesi (play.html?demo=race|menu, ağsız): farklı telefon boyutlarında yerleşim,
// dokunma alanları, iki yön düzeni (Roket Ralli: sol/sağ; menü: 8 yön), sabit A/B ve çoklu
// dokunma. Ekran görüntüleri SHOTS klasörüne.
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

/** A ve B her yerde aynı: harf, ikon/etiket yok, sönük değil (menüde yönetici olmayan hariç). */
const faces = (page) =>
  page.evaluate(() =>
    ['a', 'b'].map((k) => {
      const el = document.querySelector(`.pbtn.${k}`);
      return `${el?.textContent?.trim()}|${el?.querySelector('svg') ? 'ikon' : ''}|${el?.getAttribute('data-state') ?? ''}`;
    }).join(' '),
  );
const FACES_ON = 'A|| B||';

async function touchBits(ph, x, y) {
  await ph.touch.down(1, x, y);
  await sleep(40);
  const got = await padBits(ph.page);
  await ph.touch.up(1);
  await sleep(40);
  return got;
}

export async function runPad(browser, base) {
  log('\n[kumanda] yerleşim ve dokunma (önizleme)');
  for (const [w, h] of SIZES) {
    const ph = await newPhone(browser, { width: w, height: h });
    await ph.page.goto(`${base}/play.html?demo=race`);
    await ph.page.locator('.lr').waitFor();
    const g = await padGeometry(ph.page);
    const inside = (r) => r.left >= 0 && r.top >= 0 && r.right <= w + 0.5 && r.bottom <= h + 0.5;
    const ok =
      !g.dpad &&
      inside(g.lrL) &&
      inside(g.lrR) &&
      inside(g.a) &&
      inside(g.b) &&
      g.lrL.right <= g.lrR.left &&
      g.lrR.right <= w / 2 &&
      g.lrL.w >= 100 &&
      g.lrL.h >= h * 0.55 &&
      g.a.left >= w / 2 &&
      g.b.left >= w / 2 &&
      Math.hypot(g.a.x - g.b.x, g.a.y - g.b.y) > (g.a.w + g.b.w) / 2 &&
      g.a.w >= 48 &&
      g.sys.w >= 44 &&
      g.sys.bottom < Math.min(g.a.top, g.lrL.top + g.lrL.h * 0.2);
    check(ok, `${w}x${h}: yarışta solda büyük ← / → (D-pad yok), A/B sağ yarıda ve ayrık, sistem tuşu üstte`, JSON.stringify(g));
    check((await faces(ph.page)) === FACES_ON, `${w}x${h}: A ve B harfle, ikonsuz, açık`, await faces(ph.page));
    await shot(ph.page, `pad-race-lr-${w}x${h}`);

    if (w === 844) {
      // Sol / sağ: düğmenin ortası, sol yarının köşeleri ve ayrım çizgisinin iki yanı.
      const mid = (g.lrL.right + g.lrR.left) / 2;
      const cases = [
        ['← düğmesi', g.lrL.x, g.lrL.y, B.left],
        ['→ düğmesi', g.lrR.x, g.lrR.y, B.right],
        ['sol-alt köşe', 6, h - 6, B.left],
        ['sol-üst (şerit altı)', 6, g.lrL.top - 4, B.left],
        ['ayrımın hemen solu', mid - 6, g.lrL.y, B.left],
        ['ayrımın hemen sağı', mid + 6, g.lrL.y, B.right],
        ['sol yarının sağ kenarı', w / 2 - 4, h - 10, B.right],
        ['düğmenin üst ucu (↑ yok)', g.lrR.x, g.lrR.top + 4, B.right],
        ['düğmenin alt ucu (↓ yok)', g.lrL.x, g.lrL.bottom - 4, B.left],
      ];
      let all = true;
      for (const [name, x, y, bits] of cases) {
        const got = await touchBits(ph, x, y);
        if (got !== bits) {
          all = false;
          log(`    ${name}: beklenen ${bits}, gelen ${got}`);
        }
      }
      check(all, 'sol/sağ: sol yarının tamamı iki dokunma alanı, ↑ ↓ biti hiç gelmez');
      // İki parmak: ← ve → birlikte; biri kalkınca öbürü sürer.
      await ph.touch.down(1, g.lrL.x, g.lrL.y);
      await ph.touch.down(2, g.lrR.x, g.lrR.y);
      await sleep(40);
      check((await padBits(ph.page)) === (B.left | B.right), 'iki parmak: ← ve → birlikte basılı');
      await ph.touch.up(1);
      await sleep(40);
      check((await padBits(ph.page)) === B.right, '← bırakılınca → sürer');
      // Kaydırma: → üstündeki parmak ←'ye kayar.
      await ph.touch.move(2, g.lrL.x, g.lrL.y + 20);
      await sleep(40);
      check((await padBits(ph.page)) === B.left, "parmak →'den ←'ye kayınca yön değişir");
      await ph.touch.up(2);
      // Çoklu dokunma: ← + B + A aynı anda.
      await ph.touch.down(1, g.lrL.x, g.lrL.y);
      await ph.touch.down(2, g.b.x, g.b.y);
      await ph.touch.down(3, g.a.x, g.a.y);
      await sleep(40);
      check((await padBits(ph.page)) === (B.left | B.a | B.b), 'üç parmak: ← + B + A birlikte', await padLine(ph.page));
      await shot(ph.page, 'pad-race-lr-multitouch');
      // Sağ başparmak B'den A'ya kayar.
      await ph.touch.up(3);
      await ph.touch.move(2, g.a.x, g.a.y);
      await sleep(40);
      check((await padBits(ph.page)) === (B.left | B.a), 'B → A kaydırma: A basılı, B bırakıldı');
      await ph.touch.up(2);
      await ph.touch.up(1);
      await sleep(40);
      check((await padBits(ph.page)) === 0, 'hepsi bırakıldı');
      // Klavye (önizleme): ↑ sol/sağ düzeninde gitmez, ← gider.
      await ph.page.keyboard.down('ArrowUp');
      await sleep(30);
      const up = await padBits(ph.page);
      await ph.page.keyboard.up('ArrowUp');
      await ph.page.keyboard.down('ArrowLeft');
      await sleep(30);
      const left = await padBits(ph.page);
      await ph.page.keyboard.up('ArrowLeft');
      check(up === 0 && left === B.left, 'klavyede ↑ sol/sağ düzeninde gitmez, ← gider', `↑ ${up}, ← ${left}`);

      // 8 yönlü D-pad (oyun 8way seçerse; menü hep bu).
      await ph.page.goto(`${base}/play.html?demo=race&dpad=8way`);
      await ph.page.locator('.dpad').waitFor();
      const g8 = await padGeometry(ph.page);
      check(!g8.lrL && g8.dpad.right <= w / 2 && Math.abs(g8.a.x - g.a.x) < 1 && Math.abs(g8.b.y - g.b.y) < 1, '8 yön: D-pad sol yarıda, A/B yeri aynı');
      check((await faces(ph.page)) === FACES_ON, '8 yön: A ve B aynı görünüm');
      const want = {
        up: B.up,
        down: B.down,
        left: B.left,
        right: B.right,
        upleft: B.up | B.left,
        upright: B.up | B.right,
        downleft: B.down | B.left,
        downright: B.down | B.right,
      };
      let all8 = true;
      for (const [dir, bits] of Object.entries(want)) {
        const [x, y] = dirPoint(g8, dir);
        const got = await touchBits(ph, x, y);
        if (got !== bits) {
          all8 = false;
          log(`    ${dir}: beklenen ${bits}, gelen ${got}`);
        }
      }
      check(all8, '8 yön doğru bitleri üretir');
      check((await touchBits(ph, 6, h - 6)) === (B.down | B.left), 'sol-alt köşeye dokunma ↙ (sol yarının tamamı yön alanı)');
      check((await touchBits(ph, g8.dpad.x + 4, g8.dpad.y + 3)) === 0, 'merkezde ölü bölge');
      // 8 yönde sol yarıda yeni parmak yönü devralır.
      const [lx, ly] = dirPoint(g8, 'left');
      const [rx, ry] = dirPoint(g8, 'right');
      await ph.touch.down(1, lx, ly);
      await ph.touch.down(2, rx, ry);
      await sleep(40);
      check((await padBits(ph.page)) === B.right, '8 yönde ikinci parmak yönü devralır');
      await ph.touch.up(2);
      await ph.touch.up(1);
      await shot(ph.page, 'pad-race-8way');

      // Menü önizlemesi (8 yön) ve duraklatma paneli.
      await ph.page.goto(`${base}/play.html?demo=menu`);
      await ph.page.locator('.dpad').waitFor();
      check((await faces(ph.page)) === FACES_ON, 'menü: 8 yönlü D-pad, A ve B aynı görünüm');
      await shot(ph.page, 'pad-menu-8way');
      await ph.page.goto(`${base}/play.html?demo=menu&admin=0`);
      await ph.page.locator('.dpad').waitFor();
      check((await faces(ph.page)) === 'A||off B||off', 'menü, yönetici olmayan: kumanda sönük (platform)');
      await shot(ph.page, 'pad-menu-guest');
      await ph.page.goto(`${base}/play.html?demo=race&paused=1`);
      await ph.page.locator('.sys-sheet').waitFor();
      await sleep(300); // açılış geçişi
      await shot(ph.page, 'pad-paused');
    }
    await ph.ctx.close();
  }
  await runStick(browser, base);
  // Dik tutuş: "yan çevir" göstergesi.
  const ph = await newPhone(browser, { width: 390, height: 844 });
  await ph.page.goto(`${base}/play.html?demo=race`);
  await waitFor(() => ph.page.locator('.rotate').isVisible(), 'yan çevir');
  check(true, 'dik tutuşta "Telefonu yan çevir"');
  await shot(ph.page, 'pad-portrait');
  await ph.ctx.close();
}

/** Joystick'li düzen (önizleme): yerleşim, yön, şiddet, bırakma, düğmeyle birlikte, klavye. */
async function runStick(browser, base) {
  log('\n[kumanda] joystick ve düğme parçaları (önizleme)');
  for (const [w, h] of SIZES) {
    const ph = await newPhone(browser, { width: w, height: h });
    await ph.page.goto(`${base}/play.html?demo=stick`);
    await ph.page.locator('.stick').waitFor();
    const g = await padGeometry(ph.page);
    const inside = (r) => r.left >= 0 && r.top >= 0 && r.right <= w + 0.5 && r.bottom <= h + 0.5;
    check(
      !g.dpad && !g.lrL && inside(g.stick) && g.stick.right <= w / 2 && inside(g.a) && inside(g.b) && g.a.left >= w / 2 && g.b.left >= w / 2 &&
        g.a.w > g.b.w && Math.hypot(g.a.x - g.b.x, g.a.y - g.b.y) > (g.a.w + g.b.w) / 2 && g.sys.right < g.a.left && g.stick.right < g.b.left,
      `${w}x${h}: solda joystick, sağda büyük Ateş ve küçük Yuvarlan, hiçbiri taşmıyor`,
      JSON.stringify(g),
    );
    const text = await ph.page.evaluate(() => ['a', 'b'].map((k) => {
      const el = document.querySelector(`.pbtn.${k}`);
      const f = el.querySelector('.pbtn-face');
      return { t: el.textContent.trim(), icon: !!f.querySelector('svg'), px: parseFloat(getComputedStyle(f).fontSize), fits: f.scrollWidth <= el.clientWidth };
    }));
    check(text[0].t === 'Ateş' && text[1].t === 'Yuvarlan' && text.every((x) => x.icon && x.px >= 14 && x.fits), `${w}x${h}: düğmelerde simge + yazı, yazı ≥ 14px ve sığıyor`, JSON.stringify(text));
    if (w === 844) {
      const stick = () => ph.page.evaluate(() => window.__pad?.stick ?? 0);
      /** Kod → yön (0-31) ve kademe (0-2). */
      const read = async () => {
        await sleep(40);
        const c = await stick();
        return c ? { dir: (c - 1) % 32, lvl: Math.floor((c - 1) / 32) } : null;
      };
      // Parmağın bastığı yer merkez: sol yarının üç ayrı yerinde aynı kaydırma aynı sonucu verir.
      let anywhere = true;
      for (const [x, y] of [[60, 330], [360, 120], [200, 220]]) {
        await ph.touch.down(1, x, y);
        const rest = await read();
        await ph.touch.move(1, x + 50, y);
        const right = await read();
        await ph.touch.up(1);
        if (rest || right?.dir !== 0 || right.lvl !== 2) {
          anywhere = false;
          log(`    (${x},${y}): dokununca ${JSON.stringify(rest)}, sağa ${JSON.stringify(right)}`);
        }
      }
      check(anywhere, 'sol yarının her yerinde: basılan yer merkez, kaydırınca yön');
      await ph.touch.down(1, 200, 220);
      const dirs = [];
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        await ph.touch.move(1, 200 + Math.cos(a) * 48, 220 + Math.sin(a) * 48);
        dirs.push((await read())?.dir);
      }
      check(dirs.every((d, i) => d === i * 2), '16 yönün hepsi doğru', dirs.join(','));
      const lvls = [];
      for (const d of [5, 16, 32, 48]) {
        await ph.touch.move(1, 200, 220 + d);
        lvls.push((await read())?.lvl ?? '-');
      }
      check(lvls.join() === '-,0,1,2', 'şiddet: ölü bölge, yavaş, orta, tam', lvls.join());
      // Uzağa giden parmağın merkezi peşinden gelir: ters yöne dönmek kısa sürer.
      await ph.touch.move(1, 400, 220);
      await sleep(40);
      await ph.touch.move(1, 260, 220);
      check((await read())?.dir === 16, 'uzağa kaydırınca merkez izler, geri çekince yön hemen döner');
      // Joystick + düğme aynı anda.
      await ph.touch.down(2, g.a.x, g.a.y);
      await sleep(40);
      check((await padBits(ph.page)) === B.a && (await stick()) > 0, 'joystick ile A aynı anda');
      await ph.touch.move(2, g.b.x, g.b.y);
      await sleep(40);
      check((await padBits(ph.page)) === B.b && (await stick()) > 0, 'A → B kaydırınca joystick sürer');
      await shot(ph.page, 'pad-stick-multitouch');
      await ph.touch.up(1);
      check((await read()) === null && (await padBits(ph.page)) === B.b, 'joystick bırakılınca sıfır, düğme sürer');
      await ph.touch.up(2);
      await ph.page.keyboard.down('ArrowUp');
      await ph.page.keyboard.down('ArrowRight');
      await sleep(40);
      check((await padBits(ph.page)) === (B.up | B.right), 'klavye 8 yön verir');
      await ph.page.keyboard.up('ArrowUp');
      await ph.page.keyboard.up('ArrowRight');
      check((await ph.page.locator('.pbtn.a .pbtn-ring').count()) === 1 && (await ph.page.locator('.pbtn.b .pbtn-ring').count()) === 0, 'doluluk halkası yalnız bildirilen düğmede');
    }
    await ph.ctx.close();
  }
}
