// Su Savaşı — ana ekran. Akış: menü → takım seçme → geri sayım → maç → sonuç (A rövanş, B takımlar).
// Doğrudan açılış (platformsuz): screen.html?humans=N (1. klavye) &bots=0|1 &auto=1 (hemen maç).
import { connectScreen, type GamePlayer, type PadConfig, type PadKey } from '@pocketplay/sdk';
import { PLAYER_COLORS } from '@pocketplay/protocol';
import { Roster, TeamSelect, TeamView } from '@pocketplay/arena';
import { botInput } from './bots';
import { Hud } from './hud';
import { LARGE, SMALL } from './map';
import { Sim, type Fighter, type Input } from './sim';
import * as T from './tuning';
import { View } from './view';

type Phase = 'menu' | 'teams' | 'match' | 'results';

const STEP = 1 / 120;
/** Sonuç açılınca elde kalan ateş basışı rövanşı başlatmasın. */
const RESULT_GUARD = 0.6;

const MENU_PAD: PadConfig = { dpad: '8way' };
/** Maç boyunca hiç değişmez. */
const MATCH_PAD: PadConfig = {
  dpad: 'stick',
  a: { icon: 'drop', label: 'Ateş', size: 'lg' },
  b: { icon: 'roll', label: 'Yuvarlan', size: 'sm' },
};

const params = new URLSearchParams(location.search);
const sdk = connectScreen();
const root = document.getElementById('hud')!;
const view = new View(document.getElementById('c') as HTMLCanvasElement, sdk.settings().quality);
const hud = new Hud();
const teamView = new TeamView(root, T.TEAMS as unknown as [{ name: string; color: string }, { name: string; color: string }]);
const select = new TeamSelect();

let phase: Phase = 'menu';
let row: 'fill' | 'start' = 'start';
let players: GamePlayer[] = [];
let roster: Roster | null = null;
let sim: Sim | null = null;
let paused = false;
/** Maç bitti / sonuç açıldı üstünden geçen süre. */
let phaseT = 0;
let lastCount = 0;
/** Kareler arasında gelen kısa basışlar kaybolmasın. */
const tapped = new Map<string, { a: boolean; b: boolean }>();
/** Test kancası: oyuncunun girdisini zorla. */
const forced = new Map<string, Partial<Input>>();

view.setMap(LARGE);

// ------------------------------------------------------------------ akış

function setPhase(p: Phase) {
  phase = p;
  phaseT = 0;
  sdk.setPad('*', p === 'match' ? MATCH_PAD : MENU_PAD);
  teamView.show(p === 'teams');
  if (p === 'teams') teamView.render(select);
  if (p === 'menu' || p === 'teams') {
    sim = null;
    view.clear();
    view.setMap(LARGE);
  }
  hud.menu(p === 'menu' ? { fill: select.fill, row } : null);
  if (p === 'results') hud.results(sim!);
}

function openTeams() {
  select.sync(players);
  select.reopen(roster?.slots);
  roster = null;
  setPhase('teams');
}

function startMatch() {
  roster ??= new Roster(select.members, select.fill);
  const map = roster.slots.length <= T.SMALL_MAX ? SMALL : LARGE;
  view.clear();
  view.setMap(map);
  sim = new Sim(map, roster);
  tapped.clear();
  lastCount = 0;
  setPhase('match');
}

/** Rövanş: aynı kadro. Bu arada herkes ayrılıp takım boşaldıysa takım seçmeye döner. */
function rematch() {
  if (roster && ([0, 1] as const).every((s) => roster!.team(s).length)) startMatch();
  else openTeams();
}

function press(pid: string, pressed: readonly PadKey[]) {
  const admin = players.find((p) => p.id === pid)?.admin;
  if (phase === 'menu') {
    if (!admin) return;
    for (const k of pressed) {
      if (k === 'up') row = 'fill';
      else if (k === 'down') row = 'start';
      else if (row === 'fill' && k !== 'b') select.fill = !select.fill;
      else if (k === 'a') return openTeams();
    }
    hud.menu({ fill: select.fill, row });
  } else if (phase === 'teams') {
    const r = select.press(pid, pressed);
    if (r === 'start') startMatch();
    else if (r === 'back') setPhase('menu');
    else teamView.render(select);
  } else if (phase === 'match') {
    const t = tapped.get(pid) ?? { a: false, b: false };
    tapped.set(pid, { a: t.a || pressed.includes('a'), b: t.b || pressed.includes('b') });
    const f = fighterOf(pid);
    if (f && sim!.match.phase === 'countdown' && pressed.includes('a')) view.hop(f);
  } else if (admin && phaseT > RESULT_GUARD) {
    if (pressed.includes('a')) rematch();
    else if (pressed.includes('b')) openTeams();
  }
}

function setPlayers(list: GamePlayer[]) {
  players = list;
  select.sync(list);
  if (phase === 'teams') teamView.render(select);
  if (roster && sim) {
    sim.apply(roster.sync(list));
    if (phase === 'results') hud.results(sim);
  }
}

// ------------------------------------------------------------------ maç

const fighterOf = (pid: string) => sim?.fighters.find((f) => f.slot.id === pid && !f.slot.bot);

function input(f: Fighter): Input {
  const id = f.slot.id;
  const force = forced.get(id);
  if (force) return { x: 0, z: 0, fire: false, roll: false, ...force };
  if (f.slot.bot || f.slot.away) return botInput(f, sim!, STEP);
  const s = sdk.stick(id);
  const p = sdk.pad(id);
  const t = tapped.get(id);
  const i = { x: s.x, z: s.y, fire: p.a || !!t?.a, roll: !!t?.b };
  if (t) t.a = t.b = false;
  return i;
}

function handleEvents() {
  for (const e of sim!.events.splice(0)) {
    view.event(e);
    const buzz = (f: Fighter, p: number | number[]) => {
      if (!f.slot.bot && !f.slot.away) sdk.vibrate(f.slot.id, p);
    };
    if (e.type === 'hit') buzz(e.f, 40);
    else if (e.type === 'kill') {
      hud.kill(e.by, e.f);
      buzz(e.f, [60, 40, 120]);
      buzz(e.by, 30);
    } else if (e.type === 'play') {
      hud.flash('BAŞLA', true);
      tapped.clear(); // sayımda basılanlar
    } else if (e.type === 'golden') hud.flash('SON PUAN', true);
  }
}

function step(dt: number) {
  if (phase === 'match') {
    sim!.step(dt, input);
    const m = sim!.match;
    if (m.phase === 'countdown' && Math.ceil(m.left) !== lastCount) hud.flash(String((lastCount = Math.ceil(m.left))));
    if (m.phase === 'over' && (phaseT += dt) >= T.END_HOLD) setPhase('results');
  } else phaseT += dt;
}

let last = performance.now();
let acc = 0;
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (!paused) for (acc += dt; acc >= STEP; acc -= STEP) step(STEP);
  draw(paused ? 0 : dt);
}

/** Menüde ve takım seçmede arkada boş bahçe durur. */
const idle = new Sim(LARGE, new Roster([], false));
function draw(dt: number) {
  if (sim) handleEvents();
  view.frame(sim ?? idle, dt);
  hud.match(phase === 'match' ? sim : null, view);
  if (sim && phase === 'match') for (const f of sim.fighters) if (!f.slot.bot && !f.slot.away) sdk.setFill(f.slot.id, 'a', f.tank / T.TANK);
}

// ------------------------------------------------------------------ bağlantı

addEventListener('resize', () => view.resize());
sdk.onSettings((s) => view.setQuality(s.quality));
sdk.onPad((pid, _s, pressed) => {
  if (pressed.length && !paused) press(pid, pressed);
});
sdk.onPause((on) => (paused = on));
sdk.onStart(setPlayers);
sdk.onPlayers(setPlayers);
setPhase('menu');

if (sdk.standalone) {
  const n = Math.min(8, Number(params.get('humans') ?? 1));
  select.fill = params.get('bots') !== '0';
  setPlayers(Array.from({ length: n }, (_, i) => ({ id: `k${i + 1}`, name: `Oyuncu ${i + 1}`, color: PLAYER_COLORS[i], admin: i === 0 })));
  sdk.bindKeyboard('k1');
  if (params.get('auto') === '1') {
    select.members.forEach((m, i) => (m.side = (i % 2) as 0 | 1));
    startMatch();
  }
}

// Test kancası (uçtan uca testler).
(window as unknown as { __water: unknown }).__water = {
  get phase() { return phase; },
  get paused() { return paused; },
  set paused(v: boolean) { paused = v; },
  get row() { return row; },
  get sim() { return sim; },
  get roster() { return roster; },
  select,
  setPlayers,
  tuning: T,
  /** Oyuncunun girdisini zorla; null geri verir. */
  drive(id: string, i: Partial<Input> | null) {
    if (i) forced.set(id, i);
    else forced.delete(id);
  },
  /** Çizmeden ilerlet (sn). */
  simulate(sec: number) {
    for (let i = 0; i < sec / STEP; i++) step(STEP);
    if (sim) handleEvents();
  },
};

requestAnimationFrame(frame);
