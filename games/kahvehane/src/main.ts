// Kahvehane — ana ekran (Pişti). Akış: menü → koltuklar → maç → döküm (A yeni deste, B koltuklar).
// Oyunu yalnız platform menüsü bitirir.
// Doğrudan açılış: screen.html?humans=N&seats=4&teams=1&auto=1&speed=4&manual=1&moment=pisti|vale|play|take|end
import { connectScreen, type GamePlayer, type PadKey } from '@pocketplay/sdk';
import { PLAYER_COLORS } from '@pocketplay/protocol';
import { Hud, MENU_ROWS, type MenuState } from './hud';
import { Demo, lineupOf, Match, MOMENTS, type Moment, type Player } from './match';
import { Notice } from './notice';
import type { SideScore } from './pisti/types';
import { Seats, type SeatCount } from './seats';
import { createSound } from './sound';
import { TableView } from './table/view';

type Phase = 'menu' | 'seats' | 'match' | 'score' | 'demo';

/** Döküm açılınca elde kalan basış yeni desteyi başlatmasın (sn). */
const SCORE_GUARD = 0.6;

const params = new URLSearchParams(location.search);
const sdk = connectScreen();
const view = new TableView(document.getElementById('c') as HTMLCanvasElement, sdk.settings().quality);
const hud = new Hud();
const notice = new Notice(document.getElementById('hud')!);
const sound = createSound(sdk);
const seats = new Seats();

let phase: Phase = 'menu';
let players: GamePlayer[] = [];
const menu: MenuState = { teams: false, count: 4, row: 'start' };
let match: Match | null = null;
let demo: Demo | null = null;
let moment = 0;
/** Sıradaki destede ilk oynayan koltuk. */
let first = 0;
let paused = false;
let phaseT = 0;
let speed = Number(params.get('speed')) || 1;
const autoHumans = sdk.standalone && params.get('manual') !== '1';

const seatCount = (): SeatCount => (menu.teams ? 4 : (menu.count as SeatCount));
const run = () => match ?? demo;

// ------------------------------------------------------------------ akış

/** Maçtan ya da demodan çık: eller kapanır, masa boşalır. */
function leave() {
  match?.close();
  match?.stop();
  demo?.stop();
  match = demo = null;
  notice.clear();
  hud.close();
  hud.demo(null);
  sdk.setPad('dpad');
}

function openMenu() {
  leave();
  phase = 'menu';
  view.setShot('menu');
  hud.menu(menu);
}

function openSeats() {
  leave();
  phase = 'seats';
  seats.open(players, seatCount());
  view.setShot('menu');
  hud.seats(seats, menu.teams);
}

function startMatch(lineup: Player[] = lineupOf(seats.slots)) {
  leave();
  phase = 'match';
  view.setShot('table');
  match = new Match(view, {
    lineup,
    teams: menu.teams,
    first: first % lineup.length,
    autoHumans,
    setHand: (pid, hand) => sdk.setHand(pid, hand),
  });
  // Oyuna sonradan katılan ya da ayakta kalan izler: normal kumanda.
  for (const p of players) if (!lineup.some((x) => x.id === p.id)) sdk.setHand(p.id, null);
  match.onEnd = showScore;
  match.start();
}

function showScore(score: SideScore[]) {
  if (match) {
    phase = 'score';
    phaseT = 0;
    first = (first + 1) % match.lineup.length;
    match.close();
  }
  view.setShot('score');
  notice.clear();
  hud.score(score, run()!.lineup, !!match);
}

function openDemo(at = 0) {
  leave();
  phase = 'demo';
  demo = new Demo(view);
  demo.onEnd = showScore;
  showMoment(at);
}

function showMoment(i: number) {
  moment = (i + MOMENTS.length) % MOMENTS.length;
  notice.clear();
  hud.close();
  hud.demo(MOMENTS[moment].label);
  view.setShot('table');
  demo!.show(MOMENTS[moment].key);
}

// ------------------------------------------------------------------ girdi

function pressMenu(pressed: readonly PadKey[]) {
  for (const k of pressed) {
    const i = MENU_ROWS.indexOf(menu.row);
    if (k === 'up') menu.row = MENU_ROWS[Math.max(0, i - 1)];
    else if (k === 'down') menu.row = MENU_ROWS[Math.min(MENU_ROWS.length - 1, i + 1)];
    else if (k === 'b') continue;
    else if (menu.row === 'mode') menu.teams = !menu.teams;
    else if (menu.row === 'seats') {
      if (!menu.teams) menu.count = 2 + ((menu.count - 2 + (k === 'left' ? 2 : 1)) % 3);
    } else if (k === 'a') return menu.row === 'demo' ? openDemo() : openSeats();
  }
  hud.menu(menu);
}

function press(pid: string, pressed: readonly PadKey[]) {
  const admin = players.find((p) => p.id === pid)?.admin;
  if (phase === 'seats') {
    const action = seats.press(pid, pressed);
    if (action === 'start') startMatch();
    else if (action === 'back') openMenu();
    else hud.seats(seats, menu.teams);
  } else if (!admin) return;
  else if (phase === 'menu') pressMenu(pressed);
  else if (phase === 'demo') {
    if (pressed.includes('b')) openMenu();
    else if (pressed.includes('a')) showMoment(moment);
    else if (pressed.includes('left')) showMoment(moment - 1);
    else if (pressed.includes('right')) showMoment(moment + 1);
  } else if (phase === 'score' && phaseT > SCORE_GUARD) {
    if (pressed.includes('a')) startMatch(match!.lineup);
    else if (pressed.includes('b')) openSeats();
  }
}

function setPlayers(list: GamePlayer[]) {
  players = list;
  if (phase === 'seats') {
    seats.sync(list);
    hud.seats(seats, menu.teams);
  } else match?.setPlayers(list);
}

// ------------------------------------------------------------------ masa

view.onSlide = () => sound('slide');
view.onImpact = ({ seat, kind }) => {
  const p = run()?.lineup[seat];
  if (!p) return;
  if (kind === 'play') return sound('slap');
  if (kind === 'normal') return sound('swish');
  sound('slam');
  notice.show(kind, p.name, p.color);
  if (p.id) sdk.vibrate(p.id, [40, 40, 120]);
};

let last = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const real = paused ? 0 : Math.min(0.25, (now - last) / 1000);
  const dt = real * speed;
  last = now;
  phaseT += dt;
  run()?.tick(dt);
  view.frame(dt);
  notice.tick(real);
  if (hud.tick(dt)) sound('tick');
  hud.table(phase === 'match' || (phase === 'demo' && !hud.scoring) ? run() : null, view, phase === 'match' && menu.teams);
}

// ------------------------------------------------------------------ bağlantı

addEventListener('resize', () => view.resize());
sdk.onSettings((s) => view.setQuality(s.quality));
sdk.onPad((pid, _s, pressed) => {
  if (pressed.length && !paused) press(pid, pressed);
});
sdk.onPlay((pid, card) => {
  if (!paused) match?.play(pid, card);
});
sdk.onPause((on) => {
  paused = on;
  // Telefon duraklatmada da saymış olabilir: kalan süreyi yeniden yolla.
  if (!on) match?.sync(true);
});
sdk.onStart(setPlayers);
sdk.onPlayers(setPlayers);
openMenu();

if (sdk.standalone) {
  const n = Math.min(8, Number(params.get('humans') ?? 1));
  menu.teams = params.get('teams') === '1';
  menu.count = Math.min(4, Math.max(2, Number(params.get('seats')) || 4));
  setPlayers(Array.from({ length: n }, (_, i) => ({ id: `k${i + 1}`, name: `Oyuncu ${i + 1}`, color: PLAYER_COLORS[i], admin: i === 0 })));
  sdk.bindKeyboard('k1');
  hud.menu(menu);
}

void view.ready().then(() => {
  const at = MOMENTS.findIndex((m) => m.key === (params.get('moment') as Moment));
  if (sdk.standalone && at >= 0) openDemo(at);
  else if (sdk.standalone && params.get('auto') === '1') {
    seats.open(players, seatCount());
    startMatch();
  }
  requestAnimationFrame(frame);
});

// Test kancası (uçtan uca testler).
(window as unknown as { __kahvehane: unknown }).__kahvehane = {
  get phase() { return phase; },
  get match() { return match?.game ?? null; },
  get table() { return run(); },
  get speed() { return speed; },
  set speed(v: number) { speed = v; },
  seats,
  view,
  setPlayers,
  press,
  play: (pid: string, cardId: number) => match?.play(pid, cardId) ?? false,
};
