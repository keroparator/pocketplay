// Menüdeki pist kartlarının görüntülerini gerçek oyundan üretir (headless, pencere açılmaz):
//   node scripts/track-cards.mjs [--port 8882]
// Her pist için games/racer/src/screen/cards/ altına iki JPEG yazar: <pist>.jpg (kart, 1280x1080) ve
// <pist>-bg.jpg (menü arkası: küçük, bulanıklığı içine işlenmiş; TV'de CSS blur gerekmez).
// Pist değişince betiği yeniden çalıştırmak yeter (önce kendisi derler).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, launch, ROOT, startServer, waitFor } from './e2e/lib.mjs';

const OUT = join(ROOT, 'games/racer/src/screen/cards');
const MAX_BYTES = 350 * 1024;
/** Pist → yarışta art arda ilerletilen süreler (sn); görüntü sonuncusundan sonra alınır. */
const FRAMES = { city: [9], forest: [9, 13, 15], snow: [9, 4.3] };

const i = process.argv.indexOf('--port');
const port = i >= 0 ? Number(process.argv[i + 1]) : Number(process.env.PP_E2E_PORT ?? 8790);

build();
const server = await startServer(port);
const browser = await launch();
try {
  await Promise.all(Object.entries(FRAMES).map(async ([track, times]) => {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${server.base}/games/racer/screen.html?auto=1&humans=0&bots=8&track=${track}&intro=0&sound=0`);
    await waitFor(() => page.evaluate(() => window.__racer?.phase === 'countdown'), `${track} açılışı`, 60_000);
    await page.addStyleTag({ content: '#hud{visibility:hidden}' });
    for (const t of times) {
      await page.evaluate((t) => {
        window.__racer.paused = false;
        window.__racer.simulate(t);
        window.__racer.paused = true;
      }, t);
      await page.waitForTimeout(1200); // kamera yerine otursun
    }
    const shot = (await page.screenshot({ type: 'png' })).toString('base64');
    // Kırpma ve küçültme tarayıcının tuvalinde (ek görüntü kütüphanesi gerekmesin).
    const out = await page.evaluate(async ({ shot, max }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${shot}`;
      await img.decode();
      const draw = (w, h, sx, sw, blur, quality) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        g.imageSmoothingQuality = 'high';
        g.filter = blur ? `blur(${blur}px)` : 'none';
        // Bulanıklıkta kenarlar saydam kalmasın diye görüntü tuvalden biraz taşar.
        const m = blur * 3;
        g.drawImage(img, sx, 0, sw, img.height, -m, -m, w + 2 * m, h + 2 * m);
        return c.toDataURL('image/jpeg', quality);
      };
      let q = 0.9;
      let card = draw(1280, 1080, (img.width - 1280) / 2, 1280, 0, q);
      while (card.length * 0.75 > max && q > 0.5) card = draw(1280, 1080, (img.width - 1280) / 2, 1280, 0, (q -= 0.04));
      return { card, bg: draw(480, 270, 0, img.width, 1.75, 0.8) };
    }, { shot, max: MAX_BYTES });
    for (const [name, url] of [[`${track}.jpg`, out.card], [`${track}-bg.jpg`, out.bg]]) {
      const data = Buffer.from(url.split(',')[1], 'base64');
      writeFileSync(join(OUT, name), data);
      console.log(`${name}: ${Math.round(data.length / 1024)} KB`);
    }
    if (errors.length) throw new Error(`${track}: ${errors.join(' | ')}`);
    await page.close();
  }));
} finally {
  await browser.close();
  server.stop();
}
