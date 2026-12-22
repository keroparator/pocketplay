// Uçtan uca testler (headless). Kullanım:
//   npm run e2e                          derle + hepsi (kumanda, platform, renk, ayarlar, 4 ve 8 araçlık yarış ve kupa)
//   npm run e2e -- --only platform       yalnız seçilenler: pad, platform, color, settings, drop (bağlantı kopması, rövanş), full (dolu oda), keyboard, race (klavye + yarış + zemin + mekanik), cup (virgülle)
//   npm run e2e -- --cars 4,8 --tracks city,forest,snow     yarış testinin araç sayıları ve pistleri (zemin testi ilk pistte)
//   npm run e2e -- --no-build            derlemeden (dist hazırsa)
// Ekran görüntüleri: /tmp/claude-1000/pp-e2e (PP_E2E_SHOTS ile değişir). Port: 8790 (PP_E2E_PORT).
import { build, failed, launch, log, SHOTS, startServer } from './lib.mjs';
import { runColor } from './color.mjs';
import { runDrop, runFull } from './drop.mjs';
import { runPad } from './pad.mjs';
import { runPlatform } from './platform.mjs';
import { runCup, runKeyboard, runMech, runRace, runZones } from './race.mjs';
import { runSettings } from './settings.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : def;
};
const only = new Set(opt('only', 'pad,platform,color,settings,drop,full,race,cup').split(','));
const cars = opt('cars', '4,8').split(',').map(Number);
const tracks = opt('tracks', 'city').split(',');

if (!args.includes('--no-build')) build();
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
  if (only.has('race') || only.has('keyboard')) await runKeyboard(browser, server.base);
  if (only.has('race')) {
    for (const t of tracks) for (const n of cars) await runRace(browser, server.base, { cars: n, track: t });
    await runZones(browser, server.base, tracks[0]);
    await runMech(browser, server.base, 'forest');
  }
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
