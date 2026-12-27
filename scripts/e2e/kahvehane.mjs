// Kahvehane (Pişti) gerçek platformla: menü → koltuklar → maç. Telefonda yalnız kendi eli (gizlilik:
// telefona gelen her mesaj kaydedilip bakılır), fırlatarak / iki dokunuşla kart atma, süre dolması,
// duraklatma, sayfa yenileme ve kopma, döküm, eşli mod, maça sonradan katılan, menüye dönüş.
import { check, log, newPhone, padGeometry, press, shot, sleep, waitFor, watchErrors } from './lib.mjs';
import { hookSockets, openRoom } from './drop.mjs';

const GAME_URL = '/games/kahvehane/screen.html';
const SUIT = { S: 'Maça', H: 'Kupa', D: 'Karo', C: 'Sinek' };
const RANK = { 1: 'as', 11: 'vale', 12: 'kız', 13: 'papaz' };
const cardName = (c) => `${SUIT[c.s]} ${RANK[c.r] ?? c.r}`;

/** Telefona gelen her mesajı (sunucu soketi ve P2P kanalları) teste bildirir. */
function hookInbox() {
  const rec = (d) => typeof d === 'string' && window.__rec(d);
  const WS = window.WebSocket;
  window.WebSocket = class extends WS {
    constructor(...a) {
      super(...a);
      this.addEventListener('message', (e) => rec(e.data));
    }
  };
  const PC = window.RTCPeerConnection;
  if (PC)
    window.RTCPeerConnection = class extends PC {
      constructor(...a) {
        super(...a);
        this.addEventListener('datachannel', (e) => e.channel.addEventListener('message', (m) => rec(m.data)));
      }
    };
}

/** Bir mesajdaki eller ve el dışında kalan kart nesneleri. */
function scan(value, out = { hands: [], stray: [] }) {
  if (!value || typeof value !== 'object') return out;
  if (value.t === 'hand') out.hands.push(value.hand);
  else if (typeof value.s === 'string' && /^[SHDC]$/.test(value.s) && typeof value.r === 'number') out.stray.push(value);
  else for (const v of Object.values(value)) scan(v, out);
  return out;
}

export async function runKahvehane(browser, base) {
  log('\n[kahvehane] telefonlarla: menü → koltuklar → maç → döküm → eşli → menü');
  const errors = [];
  const { host, code } = await openRoom(browser, base, errors);
  await host.setViewportSize({ width: 1280, height: 720 });
  const phones = [];
  /** Kaçıncı deste (mesajlar bununla etiketlenir). */
  let deckNo = 0;

  const join = async (name, opts) => {
    const ph = { ...(await newPhone(browser, opts)), name, inbox: [] };
    await ph.ctx.exposeBinding('__rec', (_src, data) => ph.inbox.push({ deck: deckNo, data }));
    await ph.ctx.addInitScript(hookSockets);
    await ph.ctx.addInitScript(hookInbox);
    watchErrors(ph.page, name, errors);
    await ph.page.goto(`${base}/play.html?r=${code}`);
    await ph.page.locator('.text-input').fill(name);
    await ph.page.locator('button[type=submit]').click();
    phones.push(ph);
    return ph;
  };

  const admin = await join('Ayşe');
  const mert = await join('Mert', { relay: true });
  for (const ph of [admin, mert]) await ph.page.locator('.ready').waitFor({ timeout: 15_000 });
  await waitFor(() => admin.page.evaluate(() => document.querySelector('.badge')?.dataset.kind === 'p2p'), 'Ayşe P2P');
  for (const ph of [admin, mert]) await ph.page.locator('.ready').tap();
  await waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu'), 'menü');
  for (const ph of [admin, mert]) await ph.page.locator('.gp .dpad').waitFor({ timeout: 10_000 });
  await sleep(300);
  const g = await padGeometry(admin.page);
  const gm = await padGeometry(mert.page);

  // ---------------------------------------------------------------- oyunu aç
  const selected = () => host.evaluate(() => [...document.querySelectorAll('.shelf .tile')].findIndex((t) => t.classList.contains('sel')));
  for (let i = 0; i < 8 && (await selected()) !== 2; i++) {
    await press(admin, g, 'right');
    await sleep(150);
  }
  check((await selected()) === 2, 'rafta Kahvehane seçildi');
  await shot(host, 'kahvehane-01-shelf');
  await press(admin, g, 'a');
  const frame = await waitFor(() => host.frames().find((f) => f.url().includes(GAME_URL)), 'oyun çerçevesi');
  const kv = (fn, arg) => frame.evaluate(fn, arg);
  const until = (fn, what, arg, ms) => waitFor(() => kv(fn, arg), what, ms).then(() => true, () => false);
  const ok = (p) => p.then(() => true, () => false);
  const speed = (v) => kv((s) => (window.__kahvehane.speed = s), v);
  check(await until(() => window.__kahvehane?.phase === 'menu', 'oyun menüsü', undefined, 30_000), 'Kahvehane açıldı, menü');
  const menu = () =>
    kv(() => {
      const rows = [...document.querySelectorAll('.menu .row')];
      return { focus: rows.findIndex((r) => r.classList.contains('focus')), mode: rows[0]?.textContent.replace('Mod', '').trim(), count: rows[1]?.textContent.replace('Koltuk', '').trim(), locked: rows[1]?.classList.contains('locked') };
    });
  const menuIs = (want) => ok(waitFor(async () => { const m = await menu(); return Object.entries(want).every(([k, v]) => m[k] === v); }, 'menü satırı', 5000));

  // ---------------------------------------------------------------- oyun menüsü
  check(await menuIs({ focus: 3, mode: 'Herkes tek', count: '4' }), 'menü: Başla seçili, Herkes tek, 4 koltuk', JSON.stringify(await menu()));
  await press(admin, g, 'up');
  await press(admin, g, 'up');
  await press(admin, g, 'right');
  check(await menuIs({ focus: 1, count: '2' }), '↑ Koltuk satırı, → sayıyı değiştirir (4 → 2)', JSON.stringify(await menu()));
  await press(admin, g, 'left');
  check(await menuIs({ count: '4' }), '← geri (2 → 4)');
  await press(mert, gm, 'left');
  await sleep(200);
  check((await menu()).count === '4', 'yönetici olmayan menüyü değiştiremez');
  await press(admin, g, 'down');
  await press(admin, g, 'down');
  await shot(host, 'kahvehane-02-menu');
  await press(admin, g, 'a');
  check(await until(() => __kahvehane.phase === 'seats', 'koltuklar'), 'Başla → koltuklar ekranı');

  // ---------------------------------------------------------------- koltuklar
  const seatNames = () => kv(() => __kahvehane.seats.slots.map((m) => m?.name ?? '-').join());
  check((await seatNames()) === 'Ayşe,Mert,-,-', 'katılış sırasıyla oturulur, boşlar bot', await seatNames());
  await press(mert, gm, 'right');
  check(await ok(waitFor(async () => (await seatNames()) === 'Ayşe,-,Mert,-', 'sağ', 5000)), '→ boş koltuğa geçer', await seatNames());
  await press(mert, gm, 'left');
  check(await ok(waitFor(async () => (await seatNames()) === 'Ayşe,Mert,-,-', 'sol', 5000)), '← geri döner');
  await press(admin, g, 'a');
  await sleep(200);
  check(await kv(() => __kahvehane.phase === 'seats'), 'herkes hazır olmadan başlamaz');
  await press(mert, gm, 'a');
  await until(() => __kahvehane.seats.allReady, 'hazır');
  await shot(host, 'kahvehane-03-seats');
  await speed(1);
  deckNo = 1;
  await press(admin, g, 'a');
  check(await until(() => __kahvehane.phase === 'match', 'maç'), 'herkes hazır, yönetici A → maç');

  // ---------------------------------------------------------------- ortak okumalar
  /** Destenin başında her koltuğun bütün elleri boyunca alacağı kart kimlikleri. */
  const allocation = () =>
    kv(() => {
      const G = __kahvehane.match;
      const n = G.seats;
      return { round: G.round, seats: G.hands.map((h, seat) => [...h.map((c) => c.id), ...Array.from({ length: G.deck.length / (4 * n) }, (_, r) => G.deck.slice(r * 4 * n + seat * 4, r * 4 * n + seat * 4 + 4).map((c) => c.id)).flat()]) };
    });
  const lineup = () => kv(() => __kahvehane.table.lineup.map((p) => ({ name: p.name, id: p.id, away: !!p.away })));
  const engine = (seat) => kv((s) => __kahvehane.match.hands[s].map((c) => ({ ...c })), seat);
  const engineAll = () => kv(() => __kahvehane.match.hands.map((h) => h.map((c) => c.id)));
  const seen = (ph) => ph.page.evaluate(() => [...document.querySelectorAll('.hand .hcard:not([data-gone])')].map((e) => ({ id: Number(e.dataset.id), label: e.getAttribute('aria-label') })));
  const key = (list) => list.map((c) => `${c.id}:${c.label ?? cardName(c)}`).sort().join();
  const handMatches = (ph, seat, ms = 8000) => ok(waitFor(async () => key(await seen(ph)) === key(await engine(seat)), `${ph.name} eli`, ms));
  const waitingFor = (seat, ms = 30_000) => until((s) => __kahvehane.table.waiting === s, `sıra ${seat}`, seat, ms);
  const myTurn = (ph) => ph.page.evaluate(() => document.querySelector('.hand')?.dataset.turn === '1');
  /** Kartın üstte kalan bir noktası; kart yerine oturduktan sonra. */
  const cardPoint = async (ph, id) => {
    const at = () =>
      ph.page.evaluate((cid) => {
        const el = document.querySelector(`.hcard[data-id="${cid}"]`);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        for (const fx of [0.5, 0.3, 0.2, 0.1, 0.7]) {
          const x = b.left + b.width * fx;
          const y = Math.min(innerHeight - 16, b.top + b.height * 0.55);
          if (document.elementFromPoint(x, y)?.closest('.hcard') === el) return [Math.round(x), Math.round(y)];
        }
        return null;
      }, id);
    let last = '';
    return waitFor(async () => {
      const p = await at();
      const same = p && String(p) === last;
      last = String(p);
      return same ? p : null;
    }, `${ph.name} kartı ${id} duruyor`, 8000, 200);
  };
  const flick = async (ph, id) => {
    const [x, y] = await cardPoint(ph, id);
    await ph.touch.down(1, x, y);
    for (let i = 1; i <= 5; i++) await ph.touch.move(1, x, y - i * 32);
    await ph.touch.up(1);
  };
  const doubleTap = async (ph, id) => {
    const [x, y] = await cardPoint(ph, id);
    await ph.touch.tap(x, y, 40);
    const sel = await ok(waitFor(() => ph.page.evaluate((c) => document.querySelector(`.hcard[data-id="${c}"]`)?.hasAttribute('data-sel'), id), 'seçildi', 3000));
    await sleep(250);
    await ph.touch.tap(x, y, 40);
    return sel;
  };
  /** Atıştan sonra motorda yalnız o koltuktan yalnız o kart eksildi mi. */
  const onlyPlayed = (before, after, seat, id) => after.every((h, i) => h.join() === (i === seat ? before[i].filter((c) => c !== id) : before[i]).join());

  // ---------------------------------------------------------------- eller
  for (const ph of [admin, mert]) await ph.page.locator('.hand .hcard').first().waitFor({ timeout: 20_000 });
  const alloc = { 1: await allocation() };
  check(alloc[1].round === 1 && new Set(alloc[1].seats.flat()).size === 48, 'ilk dağıtım okundu (4 koltuk × 12 kart)', JSON.stringify(alloc[1]));
  check(await waitingFor(0), 'ilk sıra 1. koltukta');
  for (const [i, ph] of [admin, mert].entries()) {
    const list = await seen(ph);
    check(list.length === 4 && (await handMatches(ph, i)), `${ph.name}: telefonda tam kendi 4 kartı (kimlik ve ad)`, `${key(list)} / ${key(await engine(i))}`);
    check((await ph.page.locator('.gp .dpad').count()) === 0, `${ph.name}: el açıkken kumanda yok`);
  }
  check(await ok(waitFor(async () => (await myTurn(admin)) && !(await myTurn(mert)), 'sıra göstergesi', 5000)), 'sıra yalnız sırası gelende');
  await shot(host, 'kahvehane-04-match');
  await shot(admin.page, 'kahvehane-05-hand-turn');
  await shot(mert.page, 'kahvehane-06-hand-wait');

  // ---------------------------------------------------------------- kart atma
  let before = await engineAll();
  await flick(mert, before[1][0]);
  await sleep(500);
  check(JSON.stringify(await engineAll()) === JSON.stringify(before) && (await seen(mert)).length === 4, 'sırası olmayanın fırlatması bir şey yapmaz');

  const first = before[0][0];
  await flick(admin, first);
  check(await ok(waitFor(async () => (await engine(0)).length === 3, 'atıldı', 5000)), 'fırlatınca kart atılır (P2P)');
  check(onlyPlayed(before, await engineAll(), 0, first), 'motor tam o kartı aldı, başkasının eli değişmedi', `${first} / ${JSON.stringify(await engineAll())}`);
  check(await handMatches(admin, 0), 'telefonda 3 kart kaldı');

  check(await waitingFor(1), 'sıra Mert');
  before = await engineAll();
  const second = before[1][2];
  await ok(waitFor(() => myTurn(mert), 'Mert sırası', 5000));
  check(await doubleTap(mert, second), 'ilk dokunuş kartı seçer');
  check(await ok(waitFor(async () => (await engine(1)).length === 3, 'atıldı', 5000)), 'ikinci dokunuş kartı atar (aktarım)');
  check(onlyPlayed(before, await engineAll(), 1, second), 'motor tam o kartı aldı', `${second} / ${JSON.stringify(await engineAll())}`);
  check(await handMatches(mert, 1), 'Mert\'in telefonunda 3 kart kaldı');

  // ---------------------------------------------------------------- süre dolması
  check(await waitingFor(0), 'botlar oynadı, sıra yine Ayşe');
  before = await engineAll();
  await sleep(2000);
  check((await engine(0)).length === 3 && (await kv(() => __kahvehane.table.elapsed)) > 1500, 'süre dolmadan oyun onun yerine oynamaz');
  check(await admin.page.locator('.hand-time.turn i').isVisible(), 'telefonda süre çubuğu');
  const left0 = await kv(() => 15000 - __kahvehane.table.elapsed);
  await speed(8);
  const t0 = Date.now();
  await waitFor(async () => (await engine(0)).length === 2, 'süre doldu', 10_000, 20);
  await speed(1);
  const took = (Date.now() - t0) / 1000;
  check(took > (left0 / 8000) * 0.7 && took < left0 / 8000 + 2, `süre dolunca oyun onun yerine oynar (${took.toFixed(1)} sn, hız 8)`, `kalan ${left0.toFixed(0)} ms`);
  check((await engineAll())[1].length === before[1].length, 'yalnız süresi dolanın kartı atıldı');
  check(await handMatches(admin, 0), 'telefondaki el güncellendi');

  // ---------------------------------------------------------------- duraklatma
  const table = () =>
    kv(() => ({
      elapsed: __kahvehane.table.elapsed,
      waiting: __kahvehane.table.waiting,
      hands: __kahvehane.match.hands.map((h) => h.length).join(),
      cards: JSON.stringify(__kahvehane.view.cards.slots.map((s) => [s.now.x, s.now.y, s.now.z, s.now.yaw, s.now.flip].map((v) => +v.toFixed(4)))),
    }));
  const pause = async () => {
    await admin.page.locator('.sys').tap();
    await admin.page.locator('.sys-sheet').waitFor({ timeout: 5000 });
    await sleep(250);
  };
  const resume = async () => {
    await admin.page.locator('.sys-sheet .btn', { hasText: 'Devam' }).tap();
    await admin.page.locator('.sys-sheet').waitFor({ state: 'detached', timeout: 5000 });
  };
  const bar = () => mert.page.evaluate(() => { const i = document.querySelector('.hand-time i'); return i ? new DOMMatrix(getComputedStyle(i).transform).a : null; });

  check(await waitingFor(1), 'sıra Mert');
  await sleep(2000);
  await pause();
  const a = await table();
  const barA = await bar();
  await shot(host, 'kahvehane-07-paused');
  await sleep(1000);
  const b = await table();
  check(a.elapsed === b.elapsed && a.waiting === 1 && b.waiting === 1 && a.hands === b.hands, 'duraklatmada hamle süresi durur', `${a.elapsed} → ${b.elapsed}`);
  check(a.cards === b.cards, 'duraklatmada kartlar kıpırdamaz');
  const barB = await bar();
  check(barA !== null && Math.abs(barA - barB) < 0.005, 'telefondaki süre çubuğu durur', `${barA} → ${barB}`);
  await resume();
  await sleep(150);
  const c = await table();
  const barC = await bar();
  check(c.waiting === 1 && c.elapsed > b.elapsed && c.elapsed - b.elapsed < 1500, 'Devam: süre kaldığı yerden işler', `${b.elapsed.toFixed(0)} → ${c.elapsed.toFixed(0)}`);
  check(barC !== null && Math.abs(barC - barB) < 0.12 && Math.abs(barC - (1 - c.elapsed / 15000)) < 0.1, 'kalan süre sıçramaz', `${barB} → ${barC}, ekranda ${(1 - c.elapsed / 15000).toFixed(2)}`);

  // Uçan kart havada dururken.
  before = await engineAll();
  await speed(0.25);
  await flick(mert, before[1][0]);
  await ok(waitFor(async () => (await engine(1)).length === 2, 'atıldı', 5000));
  await pause();
  const d = await table();
  await sleep(1000);
  const e = await table();
  check(d.cards === e.cards, 'atış sırasında duraklatma: kartlar havada kalır');
  await resume();
  check(await ok(waitFor(async () => (await table()).cards !== e.cards, 'sürdü', 5000)), 'Devam: atış sürer');
  await speed(1);

  // ---------------------------------------------------------------- sayfa yenileme
  check(await waitingFor(0), 'sıra Ayşe');
  await speed(0.1);
  const held = await engine(1);
  const inboxAt = mert.inbox.length;
  await mert.page.reload();
  check(await ok(mert.page.locator('.hand .hcard').first().waitFor({ timeout: 20_000 })), 'yenilenen telefon el ekranıyla döner');
  check(await handMatches(mert, 1), 'güncel eli geldi', `${key(await seen(mert))} / ${key(held.length ? held : [])}`);
  check(mert.inbox.length > inboxAt, 'yenilemeden sonra mesajlar kaydedildi');

  // ---------------------------------------------------------------- kopma ve dönüş
  await mert.page.evaluate(() => {
    window.__cut(true);
    window.__cutP2P();
  });
  check(await until(() => __kahvehane.table.lineup[1].away, 'koptu', undefined, 15_000), 'bağlantı kopunca koltuk onda kalır (kopuk)');
  const gone = (await engine(1)).length;
  await speed(2);
  await flick(admin, (await engine(0))[0].id);
  check(await ok(waitFor(async () => (await engine(1)).length < gone, 'bot oynadı', 15_000)), 'kopanın yerine bot oynar');
  await speed(0.1);
  await mert.page.evaluate(() => window.__unblock());
  check(await until(() => !__kahvehane.table.lineup[1].away, 'döndü', undefined, 15_000), 'dönünce koltuk yine oyuncuda');
  check(await handMatches(mert, 1), 'dönünce güncel eli gelir');
  await speed(2);
  if ((await kv(() => __kahvehane.table.waiting)) === 0) await flick(admin, (await engine(0))[0].id);
  check(await waitingFor(1), 'sıra yine Mert\'e gelir');
  await ok(waitFor(() => myTurn(mert), 'Mert sırası', 5000));
  before = await engineAll();
  const back = before[1][0];
  await flick(mert, back);
  check(await ok(waitFor(async () => !(await engine(1)).some((x) => x.id === back), 'atıldı', 5000)), 'döndükten sonra yine kendisi oynar');

  // ---------------------------------------------------------------- deste sonu
  const finish = async () => {
    await speed(30);
    const done = await until(() => __kahvehane.phase === 'score', 'döküm', undefined, 90_000);
    await speed(1);
    return done;
  };
  const scoreInfo = () =>
    kv(() => ({
      columns: document.querySelectorAll('.result thead th').length - 1,
      heads: [...document.querySelectorAll('.result thead th')].slice(1).map((t) => [...t.querySelectorAll('span')].map((s) => s.textContent).join('+')),
      cards: [...document.querySelectorAll('.result td[data-line="0"]')].reduce((n, t) => n + Number(t.dataset.to), 0),
    }));
  const handsClosed = async (list, what) => {
    for (const ph of list) {
      const closed = await ok(waitFor(async () => (await ph.page.locator('.hand').count()) === 0 && (await ph.page.locator('.gp .dpad').count()) === 1, 'kumanda', 8000));
      check(closed, `${what}: ${ph.name} eli kapandı, D-pad döndü`);
    }
  };
  check(await finish(), 'deste bitti, döküm');
  let s = await scoreInfo();
  check(s.columns === 4 && s.cards === 52, 'döküm: 4 sütun, toplam 52 kart', JSON.stringify(s));
  await handsClosed([admin, mert], 'döküm');
  await sleep(2500);
  await shot(host, 'kahvehane-08-score');
  await shot(mert.page, 'kahvehane-09-pad-score');
  await press(mert, gm, 'a');
  await sleep(300);
  check(await kv(() => __kahvehane.phase === 'score'), 'yönetici olmayan yeni deste başlatamaz');
  deckNo = 2;
  await press(admin, g, 'a');
  check(await until(() => __kahvehane.phase === 'match', 'yeni deste'), 'A → yeni deste');
  for (const ph of [admin, mert]) check(await ok(ph.page.locator('.hand .hcard').first().waitFor({ timeout: 20_000 })), `${ph.name}: yeni destede el yine telefonda`);
  alloc[2] = await allocation();
  check(await handMatches(admin, 0), 'Ayşe: yeni eli doğru');
  check(await handMatches(mert, 1), 'Mert: yeni eli doğru');
  check(await finish(), 'ikinci deste bitti');
  await handsClosed([admin, mert], 'ikinci döküm');
  await sleep(700);
  await press(admin, g, 'b');
  check(await until(() => __kahvehane.phase === 'seats', 'koltuklar'), 'B → koltuklar');

  // ---------------------------------------------------------------- eşli
  await press(admin, g, 'b');
  check(await until(() => __kahvehane.phase === 'menu', 'menü'), 'koltuklarda yönetici B → menü');
  const row = async (n) => {
    for (let i = 0; i < 4 && (await menu()).focus !== n; i++) await press(admin, g, (await menu()).focus > n ? 'up' : 'down');
  };
  await row(0);
  await press(admin, g, 'a');
  check(await menuIs({ mode: 'Eşli', locked: true }), 'mod Eşli, koltuk satırı kilitli', JSON.stringify(await menu()));
  await row(1);
  await press(admin, g, 'left');
  await press(admin, g, 'right');
  await sleep(200);
  check(/^4\s*sabit$/.test((await menu()).count), 'Eşli: koltuk sayısı 4 sabit', (await menu()).count);
  await shot(host, 'kahvehane-10-menu-teams');
  await row(3);
  await press(admin, g, 'a');
  check(await until(() => __kahvehane.phase === 'seats', 'koltuklar'), 'Eşli: koltuklar');
  const teams = () => kv(() => [...document.querySelectorAll('.pairs .team')].map((t) => [...t.querySelectorAll('.seat')].map((x) => `${x.querySelector('small').textContent[0]}:${x.querySelector('span').textContent}`).join(' ')));
  const pairs = await teams();
  check(pairs.length === 2 && /^1:Ayşe 3:/.test(pairs[0]) && /^2:Mert 4:/.test(pairs[1]), 'eşler: 1+3 ve 2+4', JSON.stringify(pairs));
  await shot(host, 'kahvehane-11-seats-teams');
  await press(mert, gm, 'a');
  await press(admin, g, 'a');
  await until(() => __kahvehane.seats.allReady, 'hazır');
  deckNo = 3;
  await press(admin, g, 'a');
  check(await until(() => __kahvehane.phase === 'match', 'eşli maç'), 'eşli maç başladı');
  for (const ph of [admin, mert]) await ph.page.locator('.hand .hcard').first().waitFor({ timeout: 20_000 });
  alloc[3] = await allocation();

  // ---------------------------------------------------------------- maça sonradan katılan
  const zeynep = await join('Zeynep');
  check(await ok(zeynep.page.locator('.gp .dpad').waitFor({ timeout: 20_000 })), 'maç sırasında katılan normal kumandayı görür');
  await sleep(1500);
  check((await zeynep.page.locator('.hand').count()) === 0 && (await kv(() => __kahvehane.table.lineup.every((p) => p.name !== 'Zeynep'))), 'katılana el yok, koltuklarda değil');
  await shot(zeynep.page, 'kahvehane-12-late-pad');
  await shot(host, 'kahvehane-13-teams-match');

  check(await finish(), 'eşli deste bitti');
  s = await scoreInfo();
  const names = (await lineup()).map((p) => p.name);
  check(s.columns === 2 && s.cards === 52, 'eşli döküm: 2 sütun, toplam 52 kart', JSON.stringify(s));
  check(s.heads.join('|') === `${names[0]}+${names[2]}|${names[1]}+${names[3]}`, 'sütunlar 1+3 ve 2+4', s.heads.join('|'));
  await handsClosed([admin, mert], 'eşli döküm');
  await sleep(2500);
  await shot(host, 'kahvehane-14-score-teams');

  // ---------------------------------------------------------------- beşinci oyuncu
  await press(admin, g, 'b');
  check(await until(() => __kahvehane.phase === 'seats', 'koltuklar'), 'B → koltuklar');
  check((await seatNames()) === 'Ayşe,Mert,Zeynep,-', 'sonradan katılan boş koltuğa oturur', await seatNames());
  const can = await join('Can');
  await can.page.locator('.gp .dpad').waitFor({ timeout: 20_000 });
  const elif = await join('Elif');
  await elif.page.locator('.gp .dpad').waitFor({ timeout: 20_000 });
  check(await until(() => document.querySelector('.standing')?.textContent.includes('Elif'), 'ayakta') && (await seatNames()) === 'Ayşe,Mert,Zeynep,Can', 'beşinci oyuncu "Ayakta" görünür', await seatNames());
  await shot(host, 'kahvehane-15-standing');

  const seated = [admin, mert, zeynep, can];
  for (const ph of [mert, zeynep, can, admin]) await press(ph, await padGeometry(ph.page), 'a');
  await until(() => __kahvehane.seats.allReady, 'hazır');
  deckNo = 4;
  await press(admin, g, 'a');
  check(await until(() => __kahvehane.phase === 'match', 'maç'), 'dört oyuncuyla maç');
  for (const ph of seated) await ph.page.locator('.hand .hcard').first().waitFor({ timeout: 20_000 });
  alloc[4] = await allocation();
  for (const [i, ph] of seated.entries()) check(await handMatches(ph, i), `${ph.name}: yalnız kendi eli`);
  check((await elif.page.locator('.hand').count()) === 0 && (await elif.page.locator('.gp .dpad').count()) === 1, 'ayaktaki oyuncuda normal kumanda, el yok');

  // ---------------------------------------------------------------- menüye dön
  await admin.page.locator('.sys').tap();
  await admin.page.locator('.sys-sheet .btn', { hasText: 'Menüye dön' }).tap();
  check(await ok(waitFor(() => host.evaluate(() => document.body.dataset.phase === 'menu' && !!document.querySelector('.shelf') && !document.querySelector('iframe')), 'raf', 8000)), 'Menüye dön: raf geri, oyun kapandı');
  await handsClosed(seated, 'menüye dönüş');
  await shot(host, 'kahvehane-16-back-shelf');
  await shot(admin.page, 'kahvehane-17-back-pad');

  for (let i = 0; i < 8 && (await selected()) !== 0; i++) {
    await press(admin, g, 'left');
    await sleep(150);
  }
  await press(admin, g, 'a');
  const racerFrame = await waitFor(() => host.frames().find((f) => f.url().includes('/games/racer/screen.html')), 'Roket Ralli');
  await waitFor(() => racerFrame.evaluate(() => window.__racer?.phase === 'select' && window.__racer.track), 'pist seçimi', 30_000);
  check((await mert.page.locator('.hand').count()) === 0 && (await mert.page.locator('.gp .dpad').count()) === 1, 'Roket Ralli menüsünde kendi kumandası, el yok');
  await racerFrame.evaluate(() => {
    window.__racer.startRace();
    window.__racer.simulate(11);
  });
  for (const ph of [admin, mert]) check(await ok(ph.page.locator('.gp .lr').waitFor({ timeout: 10_000 })) && (await ph.page.locator('.hand').count()) === 0, `yarışta ${ph.name}: sol/sağ kumandası, el yok`);
  await shot(mert.page, 'kahvehane-18-racer-pad');

  // ---------------------------------------------------------------- gizlilik
  const seatOf = [admin, mert, zeynep, can];
  const stray = [];
  const foreign = [];
  const leaked = [];
  for (const ph of phones) {
    const own = {};
    for (const { deck, data } of ph.inbox) {
      let m;
      try {
        m = JSON.parse(data);
      } catch {
        continue; // 'pong'
      }
      const found = scan(m);
      if (found.stray.length || /"t":"state".*"(hand|hands|cards)"/.test(data)) stray.push(`${ph.name}: ${data.slice(0, 200)}`);
      for (const h of found.hands) {
        if (!h) continue;
        const seat = seatOf.indexOf(ph);
        // Deste 1-3'te yalnız ilk iki telefon oturuyordu.
        const seated = seat >= 0 && (seat < 2 || deck === 4);
        for (const id of [...h.cards.map((c) => c.id), ...(h.glow ?? [])]) {
          if (!seated || !alloc[deck]?.seats[seat].includes(id)) foreign.push(`${ph.name} deste ${deck}: ${id}`);
          (own[deck] ??= new Set()).add(id);
        }
      }
    }
    ph.got = own;
    if (!ph.inbox.some((x) => x.data.includes('"t":"state"'))) leaked.push(`${ph.name}: kayıtta state yok`);
  }
  check(!leaked.length, 'her telefonun mesajları kaydedildi', leaked.join(' | '));
  // Kayıt gerçekten elleri görüyor: tam oynanan destelerde kendi 12 kartının hepsi gelmiş (Mert kopukken bot oynadığı el hariç).
  check([1, 2, 3].every((d) => admin.got[d]?.size === 12) && [2, 3].every((d) => mert.got[d]?.size === 12), 'kayıtta her destenin kendi 12 kartı var', phones.map((p) => `${p.name} ${Object.entries(p.got).map(([d, v]) => `${d}:${v.size}`).join(' ')}`).join(' | '));
  check(!foreign.length, 'hiçbir telefona başkasının kartı gitmedi', foreign.slice(0, 6).join(' | '));
  check(!stray.length, 'el mesajı dışında (state dahil) kart yok', stray.slice(0, 3).join(' | '));
  check(!elif.got[4] && !elif.inbox.some((x) => /"t":"hand","hand":\{/.test(x.data)), 'ayaktaki oyuncuya hiç el gitmedi');

  check(errors.length === 0, 'sayfa ve konsol hatası yok', errors.slice(0, 5).join(' | '));
  for (const ph of phones) await ph.ctx.close();
  await host.context().close();
}
