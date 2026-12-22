// Uçtan uca test yardımcıları: sunucu (wrangler dev), headless tarayıcı, telefon (dokunmatik,
// yatay) sayfaları, çoklu dokunma, bekleme ve kontrol. Görünür pencere açılmaz.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** Ekran görüntüleri depoya girmez. */
export const SHOTS = process.env.PP_E2E_SHOTS ?? '/tmp/claude-1000/pp-e2e';
mkdirSync(SHOTS, { recursive: true });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ kayıt ve kontrol

let failures = 0;
export function log(...a) {
  console.log(...a);
}
export function check(ok, what, extra = '') {
  if (ok) console.log(`  ✓ ${what}`);
  else {
    failures++;
    console.log(`  ✗ ${what}${extra ? ` — ${extra}` : ''}`);
  }
  return ok;
}
export const failed = () => failures;

/** fn() doğru (truthy) dönene kadar bekler; değeri döner. Süre dolarsa hata. */
export async function waitFor(fn, what, timeout = 10_000, every = 50) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await sleep(every);
  }
  throw new Error(`Beklenen olmadı: ${what} (son: ${last instanceof Error ? last.message : JSON.stringify(last)})`);
}

// ------------------------------------------------------------------ sunucu

export function build() {
  log('· derleniyor (npm run build)');
  const r = spawnSync('npm', ['run', 'build', '--silent'], { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status !== 0) throw new Error('Derleme başarısız');
}

/** wrangler dev'i (Worker + Durable Object + statik dosyalar) yerelde kaldırır. */
export async function startServer(port = Number(process.env.PP_E2E_PORT ?? 8790)) {
  // Paralel gruplar üst sürecin sunucusunu paylaşır (run.mjs).
  if (process.env.PP_E2E_BASE) return { base: process.env.PP_E2E_BASE, stop() {} };
  if (!existsSync(join(ROOT, 'apps/platform/dist/index.html'))) build();
  const proc = spawn('npx', ['wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1', '--log-level', 'warn'], {
    cwd: join(ROOT, 'services/signal'),
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  let out = '';
  proc.stdout.on('data', (d) => (out += d));
  proc.stderr.on('data', (d) => (out += d));
  const base = `http://127.0.0.1:${port}`;
  try {
    await waitFor(
      async () => (await fetch(`${base}/version.json`).catch(() => null))?.ok,
      `sunucu ${base}`,
      60_000,
      300,
    );
  } catch (e) {
    stop();
    throw new Error(`${e.message}\n${out.slice(-2000)}`);
  }
  function stop() {
    try {
      process.kill(-proc.pid, 'SIGTERM');
    } catch {
      /* zaten kapalı */
    }
  }
  log(`· sunucu hazır: ${base}`);
  return { base, stop };
}

// ------------------------------------------------------------------ tarayıcı

/**
 * Headless tarayıcı. Çizim GPU'da (pencere yine açılmaz): yazılımla (swiftshader) oyun ~2 fps çiziyor,
 * dokunuşlar uzayıp testler makine yüküne göre kalıyordu. GPU'suz makinede: PP_E2E_GL=swiftshader.
 */
export async function launch() {
  const gl = process.env.PP_E2E_GL ?? (existsSync('/dev/dri') ? 'gl' : 'swiftshader');
  const args = [`--use-angle=${gl}`, '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'];
  try {
    return await chromium.launch({ headless: true, args });
  } catch (e) {
    // Playwright'in kendi Chromium'u yoksa sistemdekine düş.
    const path = process.env.PP_CHROMIUM ?? '/usr/bin/chromium';
    if (!existsSync(path)) throw e;
    return chromium.launch({ headless: true, executablePath: path, args });
  }
}

/** Sayfa hatalarını toplar (test sonunda kontrol edilir). */
export function watchErrors(page, name, list) {
  page.on('pageerror', (e) => list.push(`${name}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|fonts\.g|ERR_INTERNET|net::ERR/.test(m.text())) list.push(`${name}: ${m.text()}`);
  });
}

/** Telefon: yatay, dokunmatik, mobil. relay: WebRTC yok (aktarım yolu, ≤20 Hz birleştirme). */
export async function newPhone(browser, { width = 844, height = 390, relay = false } = {}) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    locale: 'tr-TR',
  });
  if (relay) await ctx.addInitScript(() => delete window.RTCPeerConnection);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, touch: new Touch(cdp) };
}

/**
 * Çoklu dokunma (CDP). Her olay yalnız değişen parmağı taşır (kimliğiyle); tarayıcı bunlardan
 * gerçek pointer olayları üretir (pointerType touch). Diğer parmaklar basılı kalır.
 */
export class Touch {
  constructor(cdp) {
    this.cdp = cdp;
  }
  async send(type, id, x, y) {
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ id, x, y, radiusX: 8, radiusY: 8, force: 1 }] });
  }
  down(id, x, y) {
    this.last = { ...this.last, [id]: [x, y] };
    return this.send('touchStart', id, x, y);
  }
  move(id, x, y) {
    this.last = { ...this.last, [id]: [x, y] };
    return this.send('touchMove', id, x, y);
  }
  up(id) {
    const [x, y] = this.last?.[id] ?? [0, 0];
    return this.send('touchEnd', id, x, y);
  }
  async tap(x, y, ms = 50, id = 99) {
    // Basış süresi komutun onayını beklemez: yavaş onay kısa basışı "basılı tutma"ya çevirmesin.
    const down = this.down(id, x, y);
    await sleep(ms);
    await Promise.all([down, this.up(id)]);
  }
}

/** Kumanda öğelerinin konumları (ekran pikseli). */
export async function padGeometry(page) {
  return page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width, h: b.height, left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    };
    return {
      vw: innerWidth,
      vh: innerHeight,
      dpad: r('.dpad'),
      lrL: r('.lrk.left'),
      lrR: r('.lrk.right'),
      a: r('.pbtn.a'),
      b: r('.pbtn.b'),
      sys: r('.sys'),
      dir: r('.gp-dir'),
      stick: r('.stick'),
    };
  });
}

/**
 * Bir yönün dokunma noktası: 8 yönde D-pad merkezinden yarıçapın ~%70'i, sol/sağ düzeninde
 * ('lr') düğmenin ortası.
 */
export function dirPoint(g, dir) {
  if (!g.dpad && g.lrL) {
    if (dir === 'left') return [g.lrL.x, g.lrL.y];
    if (dir === 'right') return [g.lrR.x, g.lrR.y];
    throw new Error(`sol/sağ düzeninde ${dir} yok`);
  }
  const k = g.dpad.w * 0.35;
  const v = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], upleft: [-0.7, -0.7], upright: [0.7, -0.7], downleft: [-0.7, 0.7], downright: [0.7, 0.7] }[dir];
  return [g.dpad.x + v[0] * k, g.dpad.y + v[1] * k];
}

/** Bir yöne / tuşa kısa bas. */
export async function press(phone, g, key, ms = 60) {
  const [x, y] = key === 'a' || key === 'b' ? [g[key].x, g[key].y] : dirPoint(g, key);
  await phone.touch.tap(x, y, ms);
  await sleep(80);
}

export async function shot(page, name) {
  const path = join(SHOTS, `${name}.png`);
  await page.screenshot({ path });
  return path;
}
