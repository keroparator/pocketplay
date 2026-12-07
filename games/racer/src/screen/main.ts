// Roket Ralli — ana ekran (3B). Oyunun tüm durumu burada hesaplanır (otoriter host).
// Akış: select → (giriş uçuşu) countdown → race → results.
import * as THREE from 'three';
import { connectScreen, type GamePlayer } from '@pocketplay/sdk';
import { PLAYER_COLORS } from '@pocketplay/protocol';
import type { ItemKind, PadInput, PadMsg, PadState, RacePhase, ScreenMsg, TrackInfo } from '../protocol';
import { Track, type TrackDef } from './track';
import { forest } from './tracks/forest';
import { desert } from './tracks/desert';
import { buildWorld, type World } from './world';
import {
  collideCars, createCar, LAPS, placeCar, SHIELD_TIME, STEP, stepCar, STUN_TIME, TURBO_TIME, unsafeAt,
  type Car, type PhysEvent,
} from './physics';
import { ItemBoxes, Rockets, rollItem } from './items';
import { botThink } from './bots';
import { CarView } from './car';
import { INTRO_TIME, RaceCamera, type CamMode } from './camera';
import { Particles } from './fx';
import { Hud } from './hud';
import { clamp } from './util';

const params = new URLSearchParams(location.search);
const sdk = connectScreen();
const LOW = params.get('q') === 'low';
const DEFS: TrackDef[] = [forest, desert];
const TRACKS: TrackInfo[] = DEFS.map((d) => d.info);
const COUNTDOWN = 3;
const FINISH_GRACE = 20;
const RESULTS_TIME = 25;
/** Lider bu kadar öndeyse ve araç kadraj dışındaysa gruba geri getirilir. */
const CATCHUP_GAP = 170;
/** Kadraj dışındaki araç ancak bu kadar gerideyse ve bu kadar süre dışarıda kaldıysa geri getirilir.
 *  (Önceki 55 m / 2 sn çok sıktı: çöl yarışında 3 dakikada ~20 bildirim.) */
const CATCHUP_OFFSCREEN_GAP = 80;
const CATCHUP_DELAY = 3;

// ------------------------------------------------------------------ çizim kurulumu
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW, powerPreference: 'high-performance' });
const pixelRatio = Math.min(devicePixelRatio || 1, LOW ? 1 : 1.5);
renderer.setPixelRatio(pixelRatio);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new RaceCamera(innerWidth / innerHeight);
const particles = new Particles(pixelRatio);
scene.add(particles.points);
const hud = new Hud(document.getElementById('hud')!);

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.cam.aspect = innerWidth / innerHeight;
  camera.cam.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ pistler
interface Loaded {
  track: Track;
  world: World;
  boxes: ItemBoxes;
  rockets: Rockets;
  card: string;
  mini: ReturnType<Track['outline']>;
}
const loaded = new Map<number, Loaded>();
let cur: Loaded;

function loadTrack(i: number) {
  let L = loaded.get(i);
  if (!L) {
    const track = new Track(DEFS[i]);
    const world = buildWorld(track, LOW);
    const boxes = new ItemBoxes(track);
    const rockets = new Rockets(track);
    world.root.add(boxes.mesh, rockets.group);
    L = { track, world, boxes, rockets, card: track.outline(320, 180, 18).d, mini: track.outline(260, 200, 14) };
    loaded.set(i, L);
  }
  if (cur === L) return;
  if (cur) scene.remove(cur.world.root);
  cur = L;
  scene.add(L.world.root);
  const env = L.track.def.env;
  scene.fog = new THREE.Fog(env.fog, env.fogNear, env.fogFar);
  scene.background = new THREE.Color(env.fog);
  camera.setWorld(L.world);
  hud.setMinimap(L.mini.d);
}

// ------------------------------------------------------------------ durum
type Phase = 'select' | 'intro' | 'countdown' | 'race' | 'results' | 'done';
let phase: Phase = 'select';
let phaseT = 0;
let sel = params.get('track') === 'desert' ? 1 : 0;
let players: GamePlayer[] = [];
let cars: Car[] = [];
const views = new Map<string, CarView>();
let raceTime = 0;
let firstFinish: number | null = null;
let finishCount = 0;
let lastLapShown = false;
let lastCount = 0;
let results: { id: string; name: string; color: string; place: number; time: number | null }[] = [];
const carById = (id: string) => cars.find((c) => c.id === id);
const adminId = () => (players.find((p) => p.admin) ?? players[0])?.id;
const adminName = () => (players.find((p) => p.id === adminId())?.name ?? 'Yönetici');

/** Test için olay sayaçları. */
const stats = { falls: 0, catchups: 0, hits: 0, blocks: 0, lands: 0, items: 0, uses: 0 };

const BOT_NAMES = ['Ada', 'Efe', 'Mira', 'Kaan', 'Lale', 'Arda', 'Nil', 'Deniz'];
const GRID = 8;
/** Platformda boş yerleri botlarla 8 araca tamamla (yönetici kumandadan açar/kapatır). */
let fillBots = true;

/** Yarışa girecek botlar: oyuncuların kullanmadığı ad ve renklerle. */
function botList(): GamePlayer[] {
  const n = sdk.standalone ? clamp(Number(params.get('bots') ?? 3), 0, 7) : fillBots ? Math.max(0, GRID - players.length) : 0;
  const names = new Set(players.map((p) => p.name.toLocaleLowerCase('tr')));
  const colors = new Set(players.map((p) => p.color.toLowerCase()));
  const freeNames = BOT_NAMES.filter((b) => !names.has(b.toLocaleLowerCase('tr')));
  const freeColors = [...PLAYER_COLORS, '#ff5a36', '#7ff3ff', '#f4f4f5', '#ffa34d'].filter((c) => !colors.has(c.toLowerCase()));
  return Array.from({ length: n }, (_, i) => ({
    id: `bot${i}`,
    name: freeNames[i] ?? `Bot ${i + 1}`,
    color: freeColors[i % freeColors.length],
  }));
}

function send(c: Car | string, m: ScreenMsg) {
  const id = typeof c === 'string' ? c : c.id;
  if (typeof c !== 'string' && c.bot) return;
  sdk.send(id, m);
}

// ------------------------------------------------------------------ akış
function goSelect() {
  phase = 'select';
  loadTrack(sel);
  clearCars();
  hud.hideResults();
  hud.setRaceVisible(false);
  hud.clearEvents();
  refreshSelect();
  camera.snap();
  syncAll(true);
}

function refreshSelect() {
  if (phase !== 'select') return;
  hud.showSelect(
    DEFS.map((d, i) => ({ info: d.info, path: cardPath(i) })),
    sel,
    adminName(),
    players,
    sdk.standalone,
    sdk.standalone ? null : { on: fillBots, n: botList().length },
  );
}

const cardPaths: string[] = [];
function cardPath(i: number) {
  return (cardPaths[i] ??= loaded.get(i)?.card ?? new Track(DEFS[i]).outline(320, 180, 18).d);
}

function clearCars() {
  for (const v of views.values()) {
    v.root.removeFromParent();
    v.shadow.removeFromParent();
  }
  views.clear();
  cars = [];
  cur?.rockets.clear();
}

function startRace() {
  loadTrack(sel);
  clearCars();
  const track = cur.track;
  const list: { p: GamePlayer; bot: boolean }[] = players.map((p) => ({ p, bot: false }));
  for (const p of botList()) list.push({ p, bot: true });
  list.forEach(({ p, bot }, i) => {
    const c = createCar(p, bot || (sdk.standalone && params.get('humans') === '0'));
    const row = Math.floor(i / 2);
    const side = i % 2 ? 1 : -1;
    placeCar(track, c, -7 - row * 7 - (i % 2) * 2.5, side * track.hw * 0.42, 0);
    c.dist = -7 - row * 7 - (i % 2) * 2.5;
    c.skill = c.bot ? 0.93 + Math.random() * 0.06 : 1;
    c.lane = (Math.random() * 2 - 1) * track.hw * 0.35;
    cars.push(c);
    const v = new CarView(c, track);
    views.set(c.id, v);
    scene.add(v.root, v.shadow);
  });
  cur.boxes.reset();
  cur.rockets.clear();
  raceTime = 0;
  firstFinish = null;
  finishCount = 0;
  lastLapShown = false;
  lastCount = 0;
  phase = 'intro';
  phaseT = INTRO_TIME;
  hud.hideSelect();
  hud.hideResults();
  hud.setRaceVisible(true);
  camera.snap();
  syncAll(true);
}

function endRace() {
  phase = 'results';
  phaseT = RESULTS_TIME;
  results = rank().map((c) => ({ id: c.id, name: c.name, color: c.color, place: c.place, time: c.finished }));
  hud.setRaceVisible(false);
  hud.clearEvents();
  hud.showResults(results, phaseT, adminName(), sdk.standalone);
  syncAll(true);
}

function finishGame() {
  if (sdk.standalone) return goSelect();
  phase = 'done';
  sdk.end(results.map((r) => ({ id: r.id, place: r.place, time: r.time })));
}

function rank() {
  const sorted = [...cars].sort((a, b) => {
    if (a.finished != null && b.finished != null) return a.finished - b.finished;
    if (a.finished != null) return -1;
    if (b.finished != null) return 1;
    return b.dist - a.dist;
  });
  sorted.forEach((c, i) => (c.place = i + 1));
  return sorted;
}

const lapOf = (c: Car) => clamp(Math.floor(c.dist / cur.track.L) + 1, 1, LAPS);

// ------------------------------------------------------------------ eşyalar
function useItem(c: Car | undefined) {
  if (!c || phase !== 'race' || !c.item || c.finished != null || c.respawn > 0 || c.stun > 0) return;
  const kind = c.item;
  c.item = null;
  stats.uses++;
  if (kind === 'rocket') cur.rockets.fire(c, cars);
  else if (kind === 'shield') {
    c.shield = SHIELD_TIME;
    c.activeMax = SHIELD_TIME;
  } else {
    c.turbo = TURBO_TIME;
    c.activeMax = TURBO_TIME;
    particles.burst(views.get(c.id)!.root.position, 0x7ff3ff, 14, 8, 0.8);
  }
  syncOne(c.id, true);
}

function giveItem(c: Car) {
  const kind: ItemKind = rollItem(c.place, cars.length);
  stats.items++;
  c.item = kind;
  c.itemT = 0.6 + Math.random() * 1.6;
  particles.burst(c.pos.clone().setY(c.pos.y + 1.5), 0xffc933, 10, 6, 0.6, 0.5, 1);
  send(c, { got: kind });
  syncOne(c.id, true);
}

// ------------------------------------------------------------------ olaylar
function onPhys(e: PhysEvent) {
  const c = e.car;
  const v = views.get(c.id);
  const dust = cur.track.def.env.dust;
  if (e.type === 'land') {
    stats.lands++;
    v?.bump(e.impact * 0.05);
    if (c.finished == null) camera.shake(Math.min(0.4, e.impact / 45));
    particles.burst(c.pos, dust, 14, 7, 1.2, 0.7, 0.3);
    if (e.impact > 9) send(c, { land: 1 });
  } else if (e.type === 'fall') {
    stats.falls++;
    hud.toast(`${c.name} düştü!`, c.color);
    syncOne(c.id, true);
  } else if (e.type === 'boost') {
    particles.burst(c.pos, 0x7ff3ff, 8, 6, 0.6, 0.4, 0.6);
  } else if (e.type === 'scrape') {
    particles.burst(c.pos.clone().setY(c.pos.y + 0.6), 0xffd35a, 6, 7, 0.35, 0.3, 0.8);
  }
}

function onRocketHit(t: Car, r: { owner: Car; pos: THREE.Vector3 }) {
  if (t.shield > 0) {
    t.shield = 0;
    particles.burst(r.pos, 0x66e0ff, 20, 10, 0.9, 0.6, 1);
    stats.blocks++;
    hud.toast(`${t.name} kalkanla korundu`, t.color);
    return;
  }
  stats.hits++;
  t.stun = STUN_TIME;
  t.v *= 0.3;
  t.vy = 6;
  t.air = true;
  t.airT = 0;
  particles.explosion(r.pos);
  camera.shake(0.45);
  hud.banner(`${t.name} roketlendi!`, true, 1.5);
  send(t, { hit: 1 });
}

// ------------------------------------------------------------------ simülasyon adımı
const keys = new Set<string>();

function step(dt: number) {
  if (phase === 'select' || phase === 'done') return;
  const track = cur.track;
  const now = performance.now();
  if (sdk.standalone) {
    const k = carById('k1');
    if (k && !k.bot) {
      k.inS = (keys.has('ArrowRight') ? 1 : 0) - (keys.has('ArrowLeft') ? 1 : 0);
      k.inB = keys.has('ArrowDown');
      k.inAt = now;
    }
  }
  if (phase === 'intro') {
    phaseT -= dt;
    if (phaseT <= 0) {
      phase = 'countdown';
      phaseT = COUNTDOWN;
    }
  } else if (phase === 'countdown') {
    phaseT -= dt;
    const n = Math.ceil(phaseT);
    if (n !== lastCount && n > 0) {
      lastCount = n;
      hud.count(String(n));
      syncAll(true);
    }
    if (phaseT <= 0) {
      phase = 'race';
      hud.count('BAŞLA!');
      syncAll(true);
    }
  } else if (phase === 'race') raceTime += dt;
  else if (phase === 'results') {
    phaseT -= dt;
    if (Math.ceil(phaseT) !== Math.ceil(phaseT + dt)) hud.showResults(results, phaseT, adminName(), sdk.standalone);
    if (phaseT <= 0) finishGame();
  }

  const racing = phase === 'race' || phase === 'results';
  for (const c of cars) {
    if (!c.bot && now - c.inAt > 1200) {
      c.inS = 0;
      c.inB = false;
    }
    if ((c.bot || c.finished != null) && racing) botThink(track, c, cars, cur.rockets, dt, useItem);
    if (c.finished != null && !c.bot) c.item = null;
    stepCar(track, c, dt, { racing, emit: onPhys });
  }
  collideCars(track, cars);
  if (phase === 'race') {
    cur.boxes.step(dt, cars, giveItem);
  } else cur.boxes.step(dt, [], giveItem);
  cur.rockets.step(dt, cars, onRocketHit, (r) => particles.burst(r.pos, 0xffa34d, 8, 5, 0.7));

  if (phase !== 'race') return;
  // Tur, son tur, bitiş.
  for (const c of cars) {
    if (c.finished != null) continue;
    if (c.dist >= LAPS * track.L) {
      c.finished = raceTime;
      finishCount++;
      firstFinish ??= raceTime;
      rank();
      send(c, { fin: c.place });
      hud.toast(`${c.name} bitirdi · ${c.place}.`, c.color);
      if (finishCount === 1) hud.banner(`${c.name} kazandı!`, false, 2.2);
      particles.burst(c.pos.clone().setY(c.pos.y + 2), 0xffc933, 30, 12, 1, 1, 1.2);
      syncOne(c.id, true);
      continue;
    }
    const lap = lapOf(c);
    if (lap === LAPS && !c.lastLap) {
      c.lastLap = true;
      send(c, { last: 1 });
      if (!lastLapShown) {
        lastLapShown = true;
        hud.banner('SON TUR!', true, 2);
      }
    }
  }
  rank();
  const humans = cars.filter((c) => !c.bot);
  const base = humans.length ? humans : cars;
  if (base.every((c) => c.finished != null) || (firstFinish != null && raceTime - firstFinish > FINISH_GRACE)) endRace();
}

/** Micro Machines kuralı: kadraj dışında kalan ve çok geride olan araç, grubun arkasına geri konur. */
function catchUpCheck(dt: number) {
  if (phase !== 'race') return;
  const active = cars.filter((c) => c.finished == null && c.respawn <= 0);
  if (active.length < 2) return;
  const lead = Math.max(...active.map((c) => c.dist));
  const onScreen = active.filter((c) => !camera.offscreen(views.get(c.id)!.root.position, 1.0));
  for (const c of active) {
    const v = views.get(c.id)!;
    const off = camera.offscreen(v.root.position);
    const behind = lead - c.dist;
    if (c.ghost > 0) c.offT = 0;
    else if ((off && behind > CATCHUP_OFFSCREEN_GAP && !c.air) || behind > CATCHUP_GAP) c.offT += dt;
    else c.offT = Math.max(0, c.offT - dt * 2);
    if (c.offT > CATCHUP_DELAY) {
      c.offT = 0;
      const tail = onScreen.filter((o) => o !== c).reduce((m, o) => Math.min(m, o.dist), Infinity);
      // Görünen kuyruğun biraz gerisine, ama kameranın baktığı yerin yakınına (kadraj içinde kalsın).
      let target = Math.min((Number.isFinite(tail) ? tail : lead) - 5, camera.centerDist - 12);
      target = Math.max(target, c.dist);
      let tries = 0;
      while (unsafeAt(cur.track, cur.track.wrap(target)) && tries++ < 30) target += 4;
      c.respawn = 0.7;
      c.falling = false;
      c.respawnS = cur.track.wrap(target);
      c.respawnDist = target;
      stats.catchups++;
      hud.toast(`${c.name} gruba geri getirildi`, c.color);
      syncOne(c.id, true);
    }
  }
}

// ------------------------------------------------------------------ kumanda eşitleme
const lastSent = new Map<string, { json: string; at: number }>();
let syncTimer = 0;

function padState(id: string): PadState {
  const c = carById(id);
  const ph: RacePhase = phase === 'intro' ? 'countdown' : phase === 'done' ? 'results' : phase;
  const st: PadState = {
    phase: ph,
    admin: id === adminId(),
    place: c?.place ?? 0,
    n: cars.length,
    lap: c ? lapOf(c) : 0,
    laps: LAPS,
    item: c?.item ?? null,
  };
  if (phase === 'select') {
    st.tracks = TRACKS;
    st.sel = sel;
    st.bots = fillBots;
    st.botN = botList().length;
  }
  if (phase === 'intro') st.count = 3;
  if (phase === 'countdown') st.count = Math.max(1, Math.ceil(phaseT));
  if (c) {
    const active = c.shield > 0 ? 'shield' : c.turbo > 0 ? 'turbo' : null;
    st.active = active;
    if (active) st.activeT = Math.round(((active === 'shield' ? c.shield / SHIELD_TIME : c.turbo / Math.max(0.1, c.activeMax)) * 10)) / 10;
    if (c.finished != null) st.fin = c.place;
    if (c.respawn > 0) st.respawn = true;
  }
  return st;
}

function syncOne(id: string, force = false) {
  const st = padState(id);
  const json = JSON.stringify(st);
  const last = lastSent.get(id);
  const now = performance.now();
  if (!force && last && last.json === json && now - last.at < 450) return;
  if (last && last.json === json && now - last.at < 100) return;
  lastSent.set(id, { json, at: now });
  sdk.send(id, { st } satisfies ScreenMsg);
}

function syncAll(force = false) {
  for (const p of players) syncOne(p.id, force);
}

// ------------------------------------------------------------------ platform bağlantısı
sdk.onStart((list) => {
  players = list;
  goSelect();
});
sdk.onPlayers((list) => {
  players = list;
  // Ayrılanın aracını kaldır. Yarış ortasında katılan izler, sonraki yarışa girer.
  for (const c of [...cars]) {
    if (c.bot || players.some((p) => p.id === c.id)) continue;
    const v = views.get(c.id);
    v?.root.removeFromParent();
    v?.shadow.removeFromParent();
    views.delete(c.id);
    cars = cars.filter((x) => x !== c);
  }
  refreshSelect();
  syncAll(true);
});
sdk.onInput((pid, d: PadInput) => {
  const c = carById(pid);
  if (!c || !d || typeof d !== 'object') return;
  c.inS = d.s === 1 ? 1 : d.s === -1 ? -1 : 0;
  c.inB = !!d.b;
  c.inAt = performance.now();
});
sdk.onMessage((pid, d: PadMsg) => {
  if (!d || typeof d !== 'object') return;
  const admin = pid === adminId();
  if ('use' in d) useItem(carById(pid));
  else if ('nav' in d && admin && phase === 'select') {
    sel = (sel + (d.nav > 0 ? 1 : -1) + DEFS.length) % DEFS.length;
    loadTrack(sel);
    refreshSelect();
    syncAll(true);
  } else if ('bots' in d && admin && phase === 'select') {
    fillBots = !!d.bots;
    refreshSelect();
    syncAll(true);
  } else if ('go' in d && admin && phase === 'select') startRace();
  else if ('again' in d && admin && phase === 'results') goSelect();
  else if ('quit' in d && admin && phase === 'results') finishGame();
});

// Doğrudan açıldığında: klavye + botlar (geliştirme/deneme).
if (sdk.standalone) {
  addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'Space') useItem(carById('k1'));
    if (phase === 'select') {
      if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
        sel = (sel + 1) % DEFS.length;
        loadTrack(sel);
        refreshSelect();
      }
      if (e.code === 'Enter') startRace();
    } else if (phase === 'results' && e.code === 'Enter') goSelect();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  players = params.get('humans') === '0' ? [] : [{ id: 'k1', name: 'Sen', color: '#ff5a36', admin: true }];
  queueMicrotask(() => {
    goSelect();
    if (params.has('auto')) startRace();
  });
}

// ------------------------------------------------------------------ döngü
let paused = false;
const speedMul = clamp(Number(params.get('speed') ?? 1), 0.1, 20);
let last = performance.now();
let acc = 0;
let time = 0;
let uiT = 0;
const tagPos = new THREE.Vector3();

function render(dt: number) {
  if (!cur) return;
  time += dt;
  const alpha = clamp(acc / STEP, 0, 1);
  for (const v of views.values()) v.update(alpha, dt, time);
  cur.boxes.render(time);
  cur.rockets.render(alpha, time);
  // Toz: yerdeki hızlı araçların arkasından.
  const dust = cur.track.def.env.dust;
  for (const v of views.values()) {
    const c = v.car;
    if (c.air || c.respawn > 0 || Math.abs(c.v) < 9 || !v.root.visible) continue;
    const drift = c.inB && Math.abs(c.steer) > 0.3;
    if (Math.random() < (drift ? 0.9 : 0.35) * dt * 60) {
      const p = v.root.position;
      const yaw = Math.atan2(c.pos.z - c.prevPos.z, c.pos.x - c.prevPos.x);
      particles.emit(p.x - Math.cos(yaw) * 1.8 + (Math.random() - 0.5), p.y + 0.3, p.z - Math.sin(yaw) * 1.8 + (Math.random() - 0.5), (Math.random() - 0.5) * 2, 0.8 + Math.random(), (Math.random() - 0.5) * 2, dust, drift ? 0.9 : 0.6, 0.6, { grow: 2.4, drag: 1.5, alpha: 0.45 });
    }
  }
  for (const r of cur.rockets.list) particles.emit(r.view.position.x, r.view.position.y, r.view.position.z, 0, 0.5, 0, 0xdedad2, 0.7, 0.6, { grow: 2.5 });
  particles.update(dt);

  const subjects = cars.map((c) => ({ car: c, pos: views.get(c.id)!.root.position }));
  const mode: CamMode =
    phase === 'select' ? 'orbit' : phase === 'intro' ? 'intro' : phase === 'results' || phase === 'done' ? 'results' : cars.length === 1 ? 'solo' : 'group';
  camera.update(dt, time, mode, subjects, INTRO_TIME - phaseT);
  catchUpCheck(dt);
  hud.tick(dt);

  // İsim etiketleri her karede; tablo ve harita 10 Hz.
  const W = innerWidth, H = innerHeight;
  const showTags = phase === 'countdown' || phase === 'race';
  hud.setTags(
    cars.map((c) => {
      const v = views.get(c.id)!;
      tagPos.copy(v.root.position);
      tagPos.y += 3.1;
      tagPos.project(camera.cam);
      const inView = tagPos.z < 1 && Math.abs(tagPos.x) < 1.1 && Math.abs(tagPos.y) < 1.1;
      return {
        id: c.id, name: c.name, color: c.color,
        x: (tagPos.x * 0.5 + 0.5) * W, y: (-tagPos.y * 0.5 + 0.5) * H,
        visible: showTags && inView && v.root.visible, stun: c.stun > 0, item: c.item,
      };
    }),
  );
  uiT -= dt;
  if (uiT <= 0 && (phase === 'race' || phase === 'countdown' || phase === 'intro')) {
    uiT = 0.1;
    const ranked = phase === 'race' ? rank() : cars;
    hud.setStandings(ranked.map((c) => ({ id: c.id, name: c.name, color: c.color, place: c.place, lap: lapOf(c), laps: LAPS, item: c.item, time: c.finished })));
    const leader = ranked.find((c) => c.finished == null) ?? ranked[0];
    if (leader) hud.setLap(lapOf(leader), LAPS, raceTime);
    const map = cur.mini.map;
    hud.setMiniDots(cars.map((c) => {
      const [x, y] = map(c.pos.x, c.pos.z);
      return { id: c.id, color: c.color, x, y, lead: c.place === 1 };
    }));
  }
  syncTimer -= dt;
  if (syncTimer <= 0) {
    syncTimer = 0.1;
    syncAll();
  }
  renderer.render(scene, camera.cam);
}

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  acc += dt * speedMul;
  let n = 0;
  if (paused) acc = 0;
  while (acc >= STEP && n++ < 400) {
    step(STEP);
    acc -= STEP;
  }
  if (acc > STEP) acc = 0;
  render(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Test kancası (yalnız doğrudan açılışta): mantığı çizimsiz hızlıca ilerletmek için.
if (sdk.standalone) {
  (window as unknown as { __racer: unknown }).__racer = {
    get phase() { return phase; },
    set paused(v: boolean) { paused = v; },
    get cars() { return cars; },
    get track() { return cur.track; },
    get raceTime() { return raceTime; },
    get results() { return results; },
    stats,
    scene,
    renderer,
    camera,
    startRace,
    goSelect,
    useItem: (id: string) => useItem(carById(id)),
    /** sec saniyelik simülasyonu çizimsiz çalıştırır (kamera/yakalama kuralı her 1/30 sn). */
    simulate(sec: number) {
      const steps = Math.round(sec / STEP);
      for (let i = 0; i < steps; i++) {
        step(STEP);
        if (i % 4 === 0) {
          for (const v of views.values()) v.update(1, STEP * 4, time);
          const subjects = cars.map((c) => ({ car: c, pos: views.get(c.id)!.root.position }));
          camera.update(STEP * 4, time, phase === 'intro' ? 'intro' : cars.length === 1 ? 'solo' : 'group', subjects, INTRO_TIME - phaseT);
          catchUpCheck(STEP * 4);
        }
      }
    },
  };
}
