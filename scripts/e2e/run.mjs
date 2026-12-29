// Uçtan uca testler (headless). Kullanım:
//   npm run e2e                          derle + hepsi (kumanda, platform, renk, ayarlar, 4 ve 8 araçlık yarış ve kupa)
//   npm run e2e -- --only platform       yalnız seçilenler: pad, platform, color, settings, drop (bağlantı kopması, sonuç ekranı), full (dolu oda), names (14 karakterlik isimler her ekranda tam), keyboard, race (klavye + yarış + zemin + mekanik), cup, water (Su Savaşı telefonlarla), rules (Su Savaşı kuralları ve tam maçlar), kahvehane (Pişti telefonlarla: eller, gizlilik, atış, duraklatma, kopma, döküm, eşli) (virgülle)
//   npm run e2e -- --cars 4,8 --tracks city,forest,snow     yarış testinin araç sayıları ve pistleri (zemin testi ilk pistte)
//   npm run e2e -- --no-build            derlemeden (dist hazırsa)
//   npm run e2e -- --jobs 1              grupları sırayla koş (varsayılan 3 grup aynı anda, ortak sunucuda)
// Ekran görüntüleri: /tmp/claude-1000/pp-e2e (PP_E2E_SHOTS ile değişir). Port: 8790 (PP_E2E_PORT).
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build, failed, launch, log, SHOTS, startServer } from './lib.mjs';
import { runColor } from './color.mjs';
import { runDrop, runFull } from './drop.mjs';
import { runKahvehane } from './kahvehane.mjs';
import { runNames } from './names.mjs';
import { runPad } from './pad.mjs';
import { runPlatform } from './platform.mjs';
import { runCup, runDriftArc, runDriftMouth, runKeyboard, runMech, runRace, runZones } from './race.mjs';
import { runSettings } from './settings.mjs';
import { runWater, runWaterRules } from './water.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const ALL = 'race,water,kahvehane,names,rules,cup,platform,drop,settings,full,color,pad';
const only = new Set(opt('only', ALL).split(','));
const cars = opt('cars', '4,8').split(',').map(Number);
const tracks = opt('tracks', 'city').split(',');

if (!args.includes('--no-build')) build();

// Birden çok grup: her biri ayrı süreç ve tarayıcı, sunucu ortak; çıktısı bitince toplu basılır.
const jobs = Number(opt('jobs', 3));
if (jobs > 1 && only.size > 1) {
  const queue = [...only];
  const shared = await startServer();
  const bad = [];
  const rest = ['--no-build', '--cars', cars.join(','), '--tracks', tracks.join(',')];
  const worker = async (only) => {
    for (let g = only ?? queue.shift(); g; g = only ? null : queue.shift()) {
      const t0 = Date.now();
      const p = spawn(process.execPath, [fileURLToPath(import.meta.url), '--only', g, ...rest], { env: { ...process.env, PP_E2E_BASE: shared.base } });
      let out = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (out += d));
      const code = await new Promise((r) => p.on('exit', r));
      log(`\n━━ ${g} · ${((Date.now() - t0) / 1000).toFixed(0)} sn\n${out.trim()}`);
      if (code) bad.push(g);
    }
  };
  // Menüde "basılı tutunca tekrar" denetlenir, zamanlamaya duyarlı: bu grup tek başına koşar.
  if (only.has('platform')) await worker(queue.splice(queue.indexOf('platform'), 1)[0]);
  await Promise.all(Array.from({ length: jobs }, () => worker()));
  shared.stop();
  log(`\n${bad.length ? `✗ kalan gruplar: ${bad.join(', ')}` : '✓ bütün gruplar geçti'}`);
  process.exit(bad.length ? 1 : 0);
}
const server = await startServer();
const browser = await launch();
let crashed = null;
try {
  if (only.has('pad')) await runPad(browser, server.base);
  if (only.has('platform')) await runPlatform(browser, server.base);
  if (only.has('color')) await runColor(browser, server.base);
  if (only.has('settings')) await runSettings(browser, server.base);
  if (only.has('drop')) await runDrop(browser, server.base);
  if (only.has('full')) await runFull(browser, server.base);
  if (only.has('names')) await runNames(browser, server.base);
  if (only.has('race') || only.has('keyboard')) await runKeyboard(browser, server.base);
  if (only.has('race')) {
    for (const t of tracks) for (const n of cars) await runRace(browser, server.base, { cars: n, track: t });
    await runZones(browser, server.base, tracks[0]);
    await runMech(browser, server.base, 'forest');
    await runDriftArc(browser, server.base);
    await runDriftMouth(browser, server.base);
  }
  if (only.has('rules')) await runWaterRules(browser, server.base);
  if (only.has('water')) await runWater(browser, server.base);
  if (only.has('kahvehane')) await runKahvehane(browser, server.base);
  if (only.has('cup')) for (const n of cars) await runCup(browser, server.base, { cars: n, shots: n === Math.max(...cars) });
} catch (e) {
  crashed = e;
  console.error(`\n✗ Test durdu: ${e.stack ?? e}`);
} finally {
  await browser.close();
  server.stop();
}
const n = failed() + (crashed ? 1 : 0);
log(`\n${n ? `✗ ${n} hata` : '✓ hepsi geçti'} · ekran görüntüleri: ${SHOTS}`);
process.exit(n ? 1 : 0);
