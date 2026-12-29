// Roket Ralli — ana ekran (3B). Oyunun tüm durumu burada hesaplanır (otoriter host).
// Akış: select → intro (açılış turu, yönetici atlayabilir) → countdown → race → results (kürsü) → select.
// Kupa: her yarıştan sonra standings (ara tablo) → sıradaki pistin intro'su …; son yarıştan sonra
// ara tablo → results (kupa kürsüsü). Kurallar cup.ts'te.
// Sunum anları (sayım, BAŞLA, SON TUR, bitiş, kürsü) events.ts yayıncısından da duyurulur (ses kancası).
import * as THREE from 'three';
import { connectScreen, type GamePlayer } from '@pocketplay/sdk';
import { PLAYER_COLORS } from '@pocketplay/protocol';
import type { ItemKind, ScreenMsg } from '../protocol';
import { Track, type TrackDef } from './track';
import { city } from './tracks/city';
import { forest } from './tracks/forest';
import { snow } from './tracks/snow';
import { proving } from './tracks/proving';
import { buildWorld, type World } from './world';
import * as TUNING from './tuning';
import { STEER_PRESETS } from './tuning';
import {
  BOOST_SPEED, collideCars, createCar, giveBoost, LAPS, MAX_SPEED, mech, placeCar, resetMech, RESPAWN_V, SHIELD_TIME, springLaunch, steering, STEP, stepCar, stepDraft, STUN_TIME, unsafeAt,
  type Car, type PhysEvent,
} from './physics';
import { ItemBoxes, itemBand, pickItem, Rockets, rollItem } from './items';
import { Springs, type Spring } from './trap';
import { botThink } from './bots';
import { CarView, fleet } from './car';
import { INTRO_TIME, introShotAt, RaceCamera, type CamMode } from './camera';
import { events, type RaceEventName } from './events';
import { Podium } from './podium';
import { applyRace, cupOrder, cupPoints, cupRaceCount, rankCup, type CupRow } from './cup';
import { CupTable } from './standings';
import { MechFx, Particles } from './fx';
import { esc, Hud } from './hud';
import { clamp, lerp, smoothstep } from './util';
import { createPads, KEYBOARD_ID } from './input';
import { createMenu } from './menu';
import { Gfx } from './render';
import { qualityProfile, type Quality } from './quality';
import { createRaceAudio } from './audio';

const params = new URLSearchParams(location.search);
const sdk = connectScreen();
/** Grafik kalitesi: platform ayarı (SDK), doğrudan açılışta ?quality=low. Oyun içinde değişirse uygulanır. */
let Q: Quality = qualityProfile(sdk.settings().quality);
/** Deneme modu (`?test=1`; platform bunu ana ekran adresinden geçirir): deneme pisti ve direksiyon ayarı. */
const TEST = params.get('test') === '1';
/** Yarış pistleri (menü sırası): şehir, orman, karlı (Paket 9). Kupa yalnız bunlardan, yarış sayısı min(3, pist sayısı). */
const RACE_DEFS: TrackDef[] = [city, forest, snow];
const DEFS: TrackDef[] = TEST ? [...RACE_DEFS, proving] : RACE_DEFS;
const COUNTDOWN = 3;
/** İlk bitirenden sonra herkes (botlar dahil) beklenir; bu süre yalnız güvenlik ağı (telefonu bırakan,
 *  takılan oyuncu). Önceden 20 sn ve yalnız insanlar bekleniyordu: tek insan botlarla oynarken o bitirince
 *  yarış botlar çizgiye varmadan kapanıyordu (Kerem, 15 Aralık 2026). */
const FINISH_GRACE = 60;
/** Yarış bitince kürsüye geçmeden önce kısa bekleme (son bitiren kendi bitişini görsün). */
const END_HOLD = 1.5;
const RESULTS_TIME = 25;
/** Kupa ara tablosu bu kadar açık kalır (yönetici A ile geçer). */
const STANDINGS_TIME = 9;
/** Açılış turu başında yanlışlıkla atlamayı önleyen kısa süre (gerçek zaman, sn). */
const INTRO_SKIP_GUARD = 0.4;
/** Lider bu kadar öndeyse ve araç kadraj dışındaysa gruba geri getirilir. */
const CATCHUP_GAP = 195;
/** Kadraj dışındaki araç ancak bu kadar gerideyse ve bu kadar süre dışarıda kaldıysa geri getirilir.
 *  (Önceki 55 m / 2 sn çok sıktı: çöl yarışında 3 dakikada ~20 bildirim.) */
const CATCHUP_OFFSCREEN_GAP = 92;
const CATCHUP_DELAY = 3;
/** Öndeki geri getirilecek araç en çok bu kadar sn beklenir (kadraj sınırında gidip gelen biri kilitlemesin). */
const CATCHUP_WAIT = 5;
/** Geri konan araç, sıralamada hemen önündeki aracın bu kadar (m) gerisine konur. */
const CATCHUP_BEHIND = 6;
/** Geri getirilen araç bu kadar sn yeniden geri getirilmez (art arda geri getirme olmasın). */
const CATCHUP_COOLDOWN = 8;

// ------------------------------------------------------------------ çizim kurulumu
const canvas = document.getElementById('c') as HTMLCanvasElement;
const gfx = new Gfx(canvas, Q, params.get('debug') === '1');
const renderer = gfx.renderer;
const scene = new THREE.Scene();
fleet.attach(scene);
fleet.setQuality(Q);
const camera = new RaceCamera(innerWidth / innerHeight);
const particles = new Particles(1);
particles.rate = Q.particles;
gfx.onResize.push((_w, h) => particles.setViewport(h));
scene.add(particles.points);
const mechFx = new MechFx(particles);
scene.add(mechFx.wind);
const hud = new Hud(document.getElementById('hud')!);
const podium = new Podium(document.getElementById('hud')!);
const cupTable = new CupTable(document.getElementById('hud')!);

function resize() {
  gfx.resize();
  camera.cam.aspect = innerWidth / innerHeight;
  camera.cam.updateProjectionMatrix();
  podium.resize(innerWidth / innerHeight);
}
addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ pistler
interface Loaded {
  track: Track;
  world: World;
  boxes: ItemBoxes;
  rockets: Rockets;
  springs: Springs;
  card: string;
  mini: ReturnType<Track['outline']>;
}
const loaded = new Map<number, Loaded>();
let cur: Loaded;

function loadTrack(i: number) {
  let L = loaded.get(i);
  // Kalite değiştiyse önbellekteki (görünmeyen) pist yeni arazi ızgarasıyla yeniden kurulur.
  if (L && L !== cur && L.world.cell !== Q.terrainCell) L = undefined;
  if (!L) {
    const track = new Track(DEFS[i]);
    const world = buildWorld(track, Q);
    const boxes = new ItemBoxes(track);
    const rockets = new Rockets(track);
    const springs = new Springs(track);
    world.root.add(boxes.mesh, rockets.group, springs.group);
    L = { track, world, boxes, rockets, springs, card: track.outline(260, 200, 14).d, mini: track.outline(260, 200, 14) };
    loaded.set(i, L);
  }
  if (cur === L) return;
  if (cur) scene.remove(cur.world.root);
  cur = L;
  L.world.setQuality(Q);
  scene.add(L.world.root);
  const env = L.track.def.env;
  scene.fog = new THREE.Fog(env.fog, env.fogNear, env.fogFar);
  scene.background = new THREE.Color(env.fog);
  camera.setWorld(L.world);
  hud.setMinimap(L.mini.d);
}

// ------------------------------------------------------------------ durum
type Phase = 'select' | 'intro' | 'countdown' | 'race' | 'standings' | 'results';
let phase: Phase = 'select';
let phaseT = 0;
let sel = Math.max(0, DEFS.findIndex((d) => d.info.id === params.get('track')));
/** Oyun modu (menüde seçilir; doğrudan açılışta ?mode=cup). */
let mode: 'single' | 'cup' = params.get('mode') === 'cup' ? 'cup' : 'single';
/**
 * Süren kupa: pist sırası, kaçıncı yarış (0'dan), puan tablosu. Ayrılan oyuncunun satırı ve puanı
 * kalır (sonraki yarışlarda puan almaz); kupa sırasında katılan sonraki yarışa 0 puanla girer.
 */
let cup: { order: number[]; race: number; rows: CupRow[] } | null = null;
let players: GamePlayer[] = [];
let cars: Car[] = [];
const views = new Map<string, CarView>();
let raceTime = 0;
let firstFinish: number | null = null;
let finishCount = 0;
let lastLapShown = false;
let lastCount = 0;
let introIdx = -1;
let introAt = 0;
let endAt: number | null = null;
let results: { id: string; name: string; color: string; place: number; time: number | null }[] = [];
/** Test ve hata ayıklama için son sunum olayları. */
const eventLog: { type: RaceEventName; t: number; data: unknown }[] = [];
events.onAny((type, data) => {
  eventLog.push({ type, t: Math.round(raceTime * 100) / 100, data });
  // 3 yarışlık 8 araçlı kupa ~300 olay üretir; kupa başı olayı düşmesin diye geniş tutulur.
  if (eventLog.length > 1000) eventLog.shift();
});
const carById = (id: string) => cars.find((c) => c.id === id);
const adminId = () => (players.find((p) => p.admin) ?? players[0])?.id;
const adminName = () => (players.find((p) => p.id === adminId())?.name ?? 'Yönetici');

/** Test kancası: araç girdisini zorla (`__racer.drive`); alan yoksa bot/kumanda girdisi kalır. */
const forced = new Map<string, { s?: number; b?: boolean }>();
/** Test için olay sayaçları. */
const stats = { falls: 0, catchups: 0, hits: 0, springs: 0, blocks: 0, lands: 0, items: 0, uses: 0 };

const GRID = 8;
/** Platformda boş yerleri botlarla 8 araca tamamla (yönetici kumandadan açar/kapatır). */
let fillBots = true;

/** Kopan oyuncunun aracında hız çarpanı (bot aralığının içinde: bırakılan araç yarışı kazanmasın). */
const AWAY_SKILL = 0.95;

/** Oyuncunun bağlantısı koptu / geri geldi: araç yerinde kalır, bu sırada bot sürer. */
function setAway(c: Car, on: boolean) {
  if (c.away === on) return;
  c.away = on;
  c.skill = on ? AWAY_SKILL : 1;
  if (phase === 'race' && c.finished == null) hud.notice({ kind: on ? 'off' : 'back', name: c.name, color: c.color, text: on ? 'koptu, bot sürüyor' : 'geri döndü' });
}

/** Yarışa girecek botlar: oyuncuların kullanmadığı ad ve renklerle. */
function botList(): GamePlayer[] {
  const n = sdk.standalone ? clamp(Number(params.get('bots') ?? 3), 0, GRID - players.length) : fillBots ? Math.max(0, GRID - players.length) : 0;
  const colors = new Set(players.map((p) => p.color.toLowerCase()));
  const freeColors = [...PLAYER_COLORS, '#ff5a36', '#7ff3ff', '#f4f4f5', '#ffa34d'].filter((c) => !colors.has(c.toLowerCase()));
  return Array.from({ length: n }, (_, i) => ({
    id: `bot${i}`,
    // Botlar karaktersiz; birden çoksa ayırt etmek için numaralı.
    name: n === 1 ? 'BOT' : `BOT ${i + 1}`,
    color: freeColors[i % freeColors.length],
  }));
}

function send(c: Car | string, m: ScreenMsg) {
  const id = typeof c === 'string' ? c : c.id;
  if (typeof c !== 'string' && c.bot) return;
  pads.event(id, m);
}

// ------------------------------------------------------------------ akış
/** Kumanda düzeni yalnız faza bağlı: açılış turu, sayım ve yarışta ← / →; menü ve tablolarda (↑↓ ister) D-pad. */
function setPhase(p: Phase) {
  phase = p;
  sdk.setPad(p === 'intro' || p === 'countdown' || p === 'race' ? 'lr' : 'dpad');
}

function goSelect() {
  setPhase('select');
  menu.reset();
  loadTrack(sel);
  clearCars();
  podium.hide();
  cupTable.hide();
  cup = null;
  hud.setRaceVisible(false);
  hud.clearEvents();
  refreshSelect();
  camera.snap();
}

function refreshSelect() {
  if (phase !== 'select') return;
  // Kupada deneme pisti kartı gösterilmez.
  const shown = mode === 'cup' ? RACE_DEFS : DEFS;
  hud.showSelect(
    shown.map((d, i) => ({ info: d.info, path: cardPath(i) })),
    Math.min(sel, shown.length - 1),
    adminName(),
    players,
    sdk.standalone,
    sdk.standalone ? null : { on: fillBots, n: botList().length },
    menu.row,
    { on: mode === 'cup', races: cupRaceCount(RACE_DEFS.length) },
    TEST ? STEER_PRESETS[steering.preset].label : null,
  );
}

const cardPaths: string[] = [];
function cardPath(i: number) {
  return (cardPaths[i] ??= loaded.get(i)?.card ?? new Track(DEFS[i]).outline(260, 200, 14).d);
}

function clearCars() {
  for (const v of views.values()) {
    v.root.removeFromParent();
    v.shadow.removeFromParent();
  }
  views.clear();
  cars = [];
  cur?.rockets.clear();
  cur?.springs.clear();
}

function startRace() {
  if (mode === 'cup' && !cup) {
    // Yeni kupa: her pist bir kez, rastgele sıra; yarış sayısı pist listesine bağlı (min(3, pist)).
    cup = { order: cupOrder(RACE_DEFS.length), race: 0, rows: [] };
    events.emit('cupStart', { races: cup.order.length, order: cup.order.map((i) => DEFS[i].info.id) });
  }
  if (cup) sel = cup.order[cup.race];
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
    if (!c.bot) setAway(c, !!p.away);
    cars.push(c);
    const v = new CarView(c, track);
    views.set(c.id, v);
    scene.add(v.root, v.shadow);
  });
  cur.boxes.reset();
  cur.rockets.clear();
  cur.springs.clear();
  forced.clear();
  resetMech();
  raceTime = 0;
  firstFinish = null;
  finishCount = 0;
  lastLapShown = false;
  lastCount = 0;
  introIdx = -1;
  introAt = performance.now();
  endAt = null;
  setPhase('intro');
  phaseT = INTRO_TIME;
  hud.hideSelect();
  podium.hide();
  cupTable.hide();
  hud.clearEvents();
  hud.setRaceVisible(true);
  hud.setPanelsVisible(false);
  hud.intro({
    title: cur.track.def.info.title,
    laps: LAPS,
    skipKey: sdk.standalone ? 'Enter' : 'A',
    cup: cup ? `Kupa · Yarış ${cup.race + 1}/${cup.order.length}` : undefined,
  });
  camera.snap();
  events.emit('intro', { track: cur.track.def.info.id });
  if (params.get('intro') === '0') skipIntro(true);
}

/** Açılış turunu bitir: doğrudan geri sayıma (kamera yarış pozuna atlar). */
function skipIntro(force = false) {
  if (phase !== 'intro' || (!force && performance.now() - introAt < INTRO_SKIP_GUARD * 1000)) return;
  events.emit('introSkip', {});
  camera.snap();
  startCountdown();
}

function startCountdown() {
  setPhase('countdown');
  phaseT = COUNTDOWN;
  lastCount = 0;
  hud.intro(null);
  hud.setTagsBig(false);
  hud.setPanelsVisible(true);
  setFogScale(1);
}

function setFogScale(k: number) {
  const f = scene.fog as THREE.Fog | null;
  if (!f || !cur) return;
  const env = cur.track.def.env;
  f.near = env.fogNear * k;
  f.far = env.fogFar * k;
}

function resultsFoot() {
  const left = Math.max(0, Math.ceil(phaseT));
  return sdk.standalone
    ? `<b>Enter</b> pist seçimi · ${left} sn`
    : `<b>${esc(adminName())}</b> A ya da B ile geçer · pist seçimi ${left} sn`;
}

function standingsFoot() {
  const left = Math.max(0, Math.ceil(phaseT));
  const last = !cup || cup.race + 1 >= cup.order.length;
  const what = last ? 'Sırada kupa kürsüsü' : `Sıradaki: ${esc(DEFS[cup!.order[cup!.race + 1]].info.title)}`;
  return sdk.standalone
    ? `${what} · <b>Enter</b> devam · ${left} sn`
    : `${what} · <b>${esc(adminName())}</b> A ile geçer · ${left} sn`;
}

function endRace() {
  const ranked = rank();
  results = ranked.map((c) => ({ id: c.id, name: c.name, color: c.color, place: c.place, time: c.finished }));
  hud.setRaceVisible(false);
  hud.clearEvents();
  events.emit('raceEnd', { results });
  if (cup) return showStandings(ranked);
  setPhase('results');
  phaseT = RESULTS_TIME;
  podium.show(results, { title: cur.track.def.info.title, env: cur.track.def.env, foot: resultsFoot() });
}

/** Kupa: yarış puanlarını işle, ara tabloyu aç (bitiremeyenler kalan sıralarına göre puan alır). */
function showStandings(ranked: Car[]) {
  const c = cup!;
  c.rows = applyRace(c.rows, c.race, ranked.map((x) => ({ id: x.id, name: x.name, color: x.color, place: x.place, bot: x.bot })));
  setPhase('standings');
  phaseT = STANDINGS_TIME;
  const rows = c.rows.map(({ id, name, color, bot, pts, gained, rank, prevRank }) => ({ id, name, color, bot, pts, gained, rank, prevRank }));
  const races = c.order.length;
  const last = c.race + 1 >= races;
  cupTable.show(rows, {
    kicker: last ? `Kupa · son yarış ${races}/${races}` : `Kupa · Yarış ${c.race + 1}/${races}`,
    title: cur.track.def.info.title,
    foot: standingsFoot(),
  });
  events.emit('cupStanding', { race: c.race + 1, races, rows, next: last ? null : DEFS[c.order[c.race + 1]].info.id });
}

/** Ara tablodan sonra: sıradaki yarış ya da kupa kürsüsü (yönetici A ya da süre). */
function cupNext() {
  if (phase !== 'standings' || !cup) return;
  cupTable.hide();
  if (cup.race + 1 < cup.order.length) {
    cup.race++;
    startRace();
  } else cupFinish();
}

function cupFinish() {
  const c = cup!;
  setPhase('results');
  phaseT = RESULTS_TIME;
  const entries = rankCup(c.rows).map((r) => ({ id: r.id, name: r.name, color: r.color, place: r.rank, time: null, value: `${r.pts} puan` }));
  results = entries.map(({ id, name, color, place }) => ({ id, name, color, place, time: null }));
  events.emit('cupEnd', { entries });
  podium.show(entries, { title: 'Kupa', env: cur.track.def.env, foot: resultsFoot() });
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
  else if (kind === 'spring') cur.springs.drop(c);
  else if (kind === 'shield') {
    c.shield = SHIELD_TIME;
    c.activeMax = SHIELD_TIME;
  } else giveBoost(c, 'turbo');
  events.emit('item', { id: c.id, kind, action: 'use' });
}

function giveItem(c: Car) {
  const kind: ItemKind = pickItem(c, cars, raceTime);
  stats.items++;
  c.item = kind;
  c.itemT = 0.6 + Math.random() * 1.6;
  particles.burst(c.pos.clone().setY(c.pos.y + 1.5), 0xffc933, 10, 6, 0.6, 0.5, 1);
  send(c, { got: kind });
  events.emit('item', { id: c.id, kind, action: 'got' });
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
    hud.notice({ kind: 'fall', name: c.name, color: c.color, text: 'düştü!' });
  } else if (e.type === 'scrape') {
    particles.sparkBurst(c.pos.clone().setY(c.pos.y + 0.6), 0xffc04a, 8, 9, 0.7);
  }
}

function onRocketHit(t: Car, r: { owner: Car; pos: THREE.Vector3 }) {
  if (t.shield > 0) {
    t.shield = 0;
    particles.burst(r.pos, 0x66e0ff, 20, 10, 0.9, 0.6, 1);
    stats.blocks++;
    events.emit('rocket', { id: t.id, action: 'block' });
    return;
  }
  stats.hits++;
  events.emit('rocket', { id: t.id, action: 'hit' });
  t.stun = STUN_TIME;
  t.spinK = 1;
  t.v *= 0.3;
  t.vy = 6;
  t.air = true;
  t.airT = 0;
  particles.explosion(r.pos);
  camera.shake(0.45);
  hud.notice({ kind: 'rocket', name: t.name, color: t.color, text: 'roketlendi!' });
  send(t, { hit: 1 });
}

/** Zıplatan kutu isabeti: kalkan varsa kalkan tükenir (roketteki gibi), yoksa araç havaya fırlar. */
function onSpringHit(t: Car, sp: Spring) {
  const at = sp.pos.clone().setY(sp.pos.y + 0.8);
  if (t.shield > 0) {
    t.shield = 0;
    particles.burst(at, 0x66e0ff, 20, 10, 0.9, 0.6, 1);
    stats.blocks++;
    mech.springs.block++;
    events.emit('spring', { id: t.id, action: 'block' });
    return;
  }
  stats.springs++;
  mech.springs.hit++;
  springLaunch(t);
  particles.burst(at, 0xffc933, 16, 8, 0.9, 0.6, 1.2);
  if (t.finished == null) camera.shake(0.25);
  events.emit('spring', { id: t.id, action: 'hit' });
  send(t, { hit: 1 });
}

// ------------------------------------------------------------------ simülasyon adımı
function step(dt: number) {
  if (phase === 'select') return;
  const track = cur.track;
  const now = performance.now();
  pads.apply(cars, now);
  if (phase === 'intro') {
    phaseT -= dt;
    const { index, shot } = introShotAt(INTRO_TIME - phaseT);
    if (index !== introIdx) {
      introIdx = index;
      hud.setTagsBig(shot === 'cars');
      hud.introTitle(index < 2);
      // Genel çekimde pistin tamamı görünsün: sis geçici olarak uzağa.
      setFogScale(shot === 'overview' ? 2.2 : 1);
      events.emit('introShot', { shot, index });
    }
    if (phaseT <= 0) startCountdown();
  } else if (phase === 'countdown') {
    phaseT -= dt;
    const n = Math.ceil(phaseT);
    if (n !== lastCount && n > 0) {
      lastCount = n;
      hud.countdown(n);
      events.emit('countdown', { n });
    }
    if (phaseT <= 0) {
      setPhase('race');
      hud.countdown(0);
      events.emit('go', {});
    }
  } else if (phase === 'race') raceTime += dt;
  else if (phase === 'results') {
    // Kürsü: araçlar artık görünmüyor, simülasyon durur; yalnız süre işler.
    phaseT -= dt;
    if (Math.ceil(phaseT) !== Math.ceil(phaseT + dt)) podium.setFoot(resultsFoot());
    if (phaseT <= 0) goSelect();
    return;
  } else if (phase === 'standings') {
    // Kupa ara tablosu: simülasyon durur, arkada pist yörünge kamerasıyla döner.
    phaseT -= dt;
    if (Math.ceil(phaseT) !== Math.ceil(phaseT + dt)) cupTable.setFoot(standingsFoot());
    if (phaseT <= 0) cupNext();
    return;
  }

  const racing = phase === 'race';
  for (const c of cars) {
    if (!c.bot && now - c.inAt > 1200) {
      c.inS = 0;
      c.inB = false;
    }
    if ((c.bot || c.away || c.finished != null) && racing) botThink(track, c, cars, cur.rockets, cur.springs.list, dt, useItem);
    const f = forced.get(c.id);
    if (f) {
      if (f.s != null) c.inS = f.s;
      if (f.b != null) c.inB = f.b;
    }
    if (c.respawnDist != null && !c.falling && c.respawn > 0 && c.respawn <= dt) catchUpPlace(c);
    if (c.finished != null && !c.bot) c.item = null;
    stepCar(track, c, dt, { racing, emit: onPhys });
  }
  collideCars(track, cars);
  stepDraft(track, cars, dt, phase === 'race');
  if (phase === 'race') {
    cur.boxes.step(dt, cars, giveItem);
  } else cur.boxes.step(dt, [], giveItem);
  cur.rockets.step(dt, cars, onRocketHit, (r) => particles.burst(r.pos, 0xffa34d, 8, 5, 0.7));
  cur.springs.step(dt, cars, onSpringHit);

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
      // Yalnız kazanan duyurulur; diğerlerinin süresi sıralamada yazar.
      if (finishCount === 1) hud.notice({ kind: 'win', name: c.name, color: c.color, text: 'kazandı!' });
      events.emit('finish', { id: c.id, name: c.name, place: c.place, time: raceTime, bot: c.bot });
      particles.burst(c.pos.clone().setY(c.pos.y + 2), 0xffc933, 30, 12, 1, 1, 1.2);
      continue;
    }
    const lap = lapOf(c);
    if (lap === LAPS && !c.lastLap) {
      c.lastLap = true;
      send(c, { last: 1 });
      if (!lastLapShown) {
        // Tek duyuru: lider son tura girince (ilk giren her zaman lider).
        lastLapShown = true;
        hud.notice({ kind: 'lastLap', text: 'son tur!' });
        events.emit('lastLap', { id: c.id, name: c.name });
      }
    }
  }
  rank();
  if (endAt == null && (cars.every((c) => c.finished != null) || (firstFinish != null && raceTime - firstFinish > FINISH_GRACE))) endAt = raceTime + END_HOLD;
  if (endAt != null && raceTime >= endAt) endRace();
}

/** Micro Machines kuralı: kadraj dışında kalan ve çok geride olan araç, gruba geri getirilir. Geri getirme
 *  sıra kazandırmaz (bilerek frenleyip ışınlanma hilesi): araç, karar anında önünde olanların en gerisindekinin
 *  arkasına konur ve boost almaz. Burada yalnız karar verilir; yer, araç görünmez kaldığı 0,7 sn'nin sonunda
 *  `catchUpPlace` ile öndekinin o anki konumuna göre seçilir. */
function catchUpCheck(dt: number) {
  if (phase !== 'race') return;
  const running = cars.filter((c) => c.finished == null);
  const active = running.filter((c) => c.respawn <= 0);
  if (!active.length || running.length < 2) return;
  const lead = Math.max(...active.map((c) => c.dist));
  /** Geri getirilecek kadar geride mi. */
  const far = (c: Car) => {
    const behind = lead - c.dist;
    return behind > CATCHUP_GAP || (behind > CATCHUP_OFFSCREEN_GAP && !c.air && camera.offscreen(views.get(c.id)!.root.position));
  };
  for (const c of active) {
    c.catchCd = Math.max(0, c.catchCd - dt);
    if (c.ghost > 0 || c.catchCd > 0) c.offT = 0;
    else if (far(c)) c.offT += dt;
    else c.offT = Math.max(0, Math.min(c.offT, CATCHUP_DELAY) - dt * 2);
    if (c.offT <= CATCHUP_DELAY) continue;
    const ahead = running.filter((o) => o.dist > c.dist);
    if (!ahead.length) continue;
    // Hemen öndeki de geri getirilecekse ya da o an yeniden konuyorsa önce o. Bekleme hep öndekine doğru
    // olduğundan döngü olmaz; bekleme süresindeki (catchCd) araç beklenmez, bekleme CATCHUP_WAIT ile sınırlı.
    const next = ahead.reduce((a, b) => (b.dist < a.dist ? b : a));
    const wait = next.respawn > 0 || (next.ghost <= 0 && next.catchCd <= 0 && far(next));
    if (wait && c.offT <= CATCHUP_DELAY + CATCHUP_WAIT) continue;
    c.offT = 0;
    c.respawn = 0.7;
    c.falling = false;
    c.catchAhead = ahead.map((o) => o.id);
    // Yedek hedef: olduğu yer; asıl yer catchUpPlace'te.
    c.respawnDist = c.dist;
    c.respawnS = cur.track.wrap(c.dist);
    c.respawnV = RESPAWN_V;
    c.catchCd = CATCHUP_COOLDOWN;
    stats.catchups++;
  }
}

/** Gruba geri getirilen aracın yeri ve hızı, konmadan hemen önce: karar anında önünde olanlardan en
 *  gerideki aracın CATCHUP_BEHIND m gerisi, onun hızıyla. Rampa/boşluk/çamura denk gelirse geriye kayılır
 *  (kendi ilerlemesinin gerisine inmeden); hiçbir durumda öndeki araca yetişecek yere konmaz. */
function catchUpPlace(c: Car) {
  const track = cur.track;
  const ahead = cars.filter((o) => o !== c && o.finished == null && o.dist > c.dist);
  // Karar anından sonra geçenler sayılmaz; saklananların hiçbiri kalmadıysa o anki öndekiler.
  const saved = ahead.filter((o) => c.catchAhead?.includes(o.id));
  const pool = saved.length ? saved : ahead;
  const next = pool.length ? pool.reduce((a, b) => (b.dist < a.dist ? b : a)) : null;
  const limit = next ? next.dist : c.dist;
  const start = Math.max(c.dist, limit - CATCHUP_BEHIND);
  const unsafe = (x: number) => unsafeAt(track, track.wrap(x));
  const bad = (x: number) => unsafe(x) || track.zoneAt(track.wrap(x), 0)?.kind === 'mud';
  let target = start;
  while (target > c.dist && bad(target)) target = Math.max(c.dist, target - 4);
  // Kendi yerine kadar güvenli nokta yok: önce öndekinin gerisinde kalan ileri noktalar, o da yoksa
  // (rampa/boşluk dibi) rampadan önceye; ikisi de sıra kazandırmaz.
  if (bad(target)) {
    let x = start + 2;
    while (x < limit - 0.5 && bad(x)) x += 2;
    if (x < limit - 0.5) target = x;
    else for (let i = 0; i < 30 && unsafe(target); i++) target -= 4;
  }
  c.respawnS = track.wrap(target);
  c.respawnDist = target;
  c.respawnV = next ? clamp(Math.abs(next.v), RESPAWN_V, MAX_SPEED) : RESPAWN_V;
}

// ------------------------------------------------------------------ platform bağlantısı
sdk.onStart((list) => {
  players = list;
  goSelect();
});
sdk.onPlayers((list) => {
  players = list;
  // Kopanın aracını bot sürer, dönünce direksiyon yine onun. Ayrılanın (süresi dolan, atılan) aracını
  // kaldır. Yarış ortasında katılan izler, sonraki yarışa girer.
  for (const c of [...cars]) {
    if (c.bot) continue;
    const p = players.find((x) => x.id === c.id);
    if (p) {
      setAway(c, !!p.away);
      continue;
    }
    const v = views.get(c.id);
    v?.root.removeFromParent();
    v?.shadow.removeFromParent();
    views.delete(c.id);
    cars = cars.filter((x) => x !== c);
  }
  refreshSelect();
});
// Ortak kumanda: pad → araç/eşya/menü (input.ts), oyun menüsü (menu.ts).
const menu = createMenu({
  phase: () => phase,
  hasBots: !sdk.standalone,
  hasSteer: TEST,
  cup: () => mode === 'cup',
  toggleMode() {
    mode = mode === 'cup' ? 'single' : 'cup';
    refreshSelect();
  },
  track(dir) {
    sel = (sel + dir + DEFS.length) % DEFS.length;
    loadTrack(sel);
    refreshSelect();
  },
  toggleBots() {
    fillBots = !fillBots;
    refreshSelect();
  },
  nextSteer() {
    steering.preset = (steering.preset + 1) % STEER_PRESETS.length;
    refreshSelect();
  },
  start: () => startRace(),
  select: () => goSelect(),
  next: () => cupNext(),
  redraw: () => refreshSelect(),
});
const pads = createPads(sdk, {
  car: carById,
  phase: () => phase,
  isAdmin: (pid) => pid === adminId() || (sdk.standalone && pid === KEYBOARD_ID),
  useItem,
  menu,
  pause: (on) => (paused = on),
  skipIntro: () => skipIntro(),
});
// Ses (Paket 7): olaylar events.ts'ten, sürekli sesler her karede oyun durumundan (audio.ts).
const sfx = createRaceAudio(sdk, () => ({ phase, paused, cars, menuKey: `${sel}|${menu.row}|${fillBots}|${steering.preset}` }));

// Grafik kalitesi oyun içindeyken değişirse yeniden yüklemeden uygula (otomatik geçiş yok).
sdk.onSettings((s, prev) => {
  if (s.quality === prev.quality) return;
  Q = qualityProfile(s.quality);
  gfx.setQuality(Q);
  fleet.setQuality(Q);
  particles.rate = Q.particles;
  cur?.world.setQuality(Q);
});

// Doğrudan açıldığında: klavye (pad olarak, input.ts) + botlar (geliştirme/deneme).
if (sdk.standalone) {
  players = params.get('humans') === '0' ? [] : [{ id: KEYBOARD_ID, name: 'Sen', color: '#ff5a36', admin: true }];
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
// Yarışta araç üstündeki eşya simgesi: 1080p'de en yakın/en uzak boy (px) ve araçtan yükseklik (m).
const ICON_NEAR = 24, ICON_FAR = 20, ICON_LIFT = 2.6;

function render(dt: number) {
  gfx.beginFrame();
  if (!cur) return;
  time += dt;
  sfx.frame(dt);
  if (podium.active) {
    // Kürsü kendi küçük sahnesini çizer; pist sahnesi ve etiketler çizilmez.
    hud.tick(paused ? 0 : dt);
    podium.frame(dt, renderer, innerWidth, innerHeight);
    return;
  }
  const alpha = clamp(acc / STEP, 0, 1);
  for (const v of views.values()) v.update(alpha, dt, time);
  cur.boxes.render(time);
  cur.rockets.render(alpha, time);
  cur.springs.render(time);
  // Toz ve su sıçraması (fx.ts), drift kıvılcımı/rüzgâr/boost.
  const rootOf = (c: Car) => views.get(c.id)!.root;
  // Zemin sesi: çamurdaki/buzdaki araç sayısına göre (iki araç tam düzey).
  let onMud = 0, onIce = 0;
  for (const c of cars) {
    if (c.respawn > 0 || Math.abs(c.v) < 3) continue;
    if (c.ground === 'mud') onMud++;
    else if (c.ground === 'ice') onIce += Math.min(1, 0.4 + Math.abs(c.beta) * 2);
  }
  sfx.surface('mud', onMud / 2);
  sfx.surface('ice', onIce / 2);
  mechFx.surface(dt, cars, rootOf, cur.track.def.env.dust, cur.world.waterAt);
  mechFx.update(dt, cars, rootOf);
  for (const r of cur.rockets.list) particles.emit(r.view.position.x, r.view.position.y, r.view.position.z, 0, 0.5, 0, 0xdedad2, 0.7, 0.6, { grow: 2.5 });
  particles.update(dt);

  const subjects = cars.map((c) => ({ car: c, pos: views.get(c.id)!.root.position }));
  const camMode: CamMode = phase === 'select' || phase === 'standings' ? 'orbit' : phase === 'intro' ? 'intro' : cars.length === 1 ? 'solo' : 'group';
  camera.update(dt, time, camMode, subjects, INTRO_TIME - phaseT);
  cur.world.update(dt, camera.cam);
  catchUpCheck(dt);
  hud.tick(paused ? 0 : dt);
  cupTable.tick(dt);

  // İsim etiketleri her karede; tablo ve harita 10 Hz.
  const W = innerWidth, H = innerHeight;
  // İsimli etiketler yalnız araç tanıtımı ve gridde (kim hangi renk); yarışta araçları kapatmasın
  // diye isim yok, yalnız eşyası olan aracın üstünde küçük simge (kamera uzaklaştıkça biraz küçülür).
  const showTags = phase === 'countdown' || (phase === 'intro' && introIdx >= 2);
  const racing = phase === 'race';
  hud.setTags(
    cars.map((c) => {
      const v = views.get(c.id)!;
      tagPos.copy(v.root.position);
      tagPos.y += racing ? ICON_LIFT : 3.1;
      const size = racing
        ? Math.round(lerp(ICON_NEAR, ICON_FAR, smoothstep(20, 75, camera.cam.position.distanceTo(tagPos))) * Math.max(H, 720) / 1080)
        : undefined;
      tagPos.project(camera.cam);
      const inView = tagPos.z < 1 && Math.abs(tagPos.x) < 1.1 && Math.abs(tagPos.y) < 1.1;
      return {
        id: c.id, name: c.name, color: c.color,
        x: (tagPos.x * 0.5 + 0.5) * W, y: (-tagPos.y * 0.5 + 0.5) * H,
        visible: (showTags || (racing && !!c.item && c.finished == null)) && inView && v.root.visible,
        stun: c.stun > 0, item: c.item, size,
      };
    }),
  );
  uiT -= dt;
  if (uiT <= 0 && (phase === 'race' || phase === 'countdown' || phase === 'intro')) {
    uiT = 0.1;
    const ranked = phase === 'race' ? rank() : cars;
    hud.setStandings(ranked.map((c) => ({ id: c.id, name: c.name, color: c.color, place: c.place, time: c.finished })));
    const leader = ranked.find((c) => c.finished == null) ?? ranked[0];
    if (leader) hud.setLap(lapOf(leader), LAPS, raceTime);
    const map = cur.mini.map;
    hud.setMiniDots(cars.map((c) => {
      const [x, y] = map(c.pos.x, c.pos.z);
      return { id: c.id, color: c.color, x, y, lead: c.place === 1 };
    }));
  }
  gfx.draw(scene, camera.cam);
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

// Test kancası (uçtan uca testler; platformda iframe'den de okunur): mantığı çizimsiz
// hızlıca ilerletmek ve girdiyi doğrulamak için.
{
  (window as unknown as { __racer: unknown }).__racer = {
    get phase() { return phase; },
    get paused() { return paused; },
    set paused(v: boolean) { paused = v; },
    get sel() { return sel; },
    get mode() { return mode; },
    set mode(v: 'single' | 'cup') { mode = v; refreshSelect(); },
    /** Süren kupa (yoksa null): pist sırası, yarış (0'dan), satırlar (sıralı). */
    get cup() { return cup; },
    get cupTable() { return { active: cupTable.active, rows: cupTable.rows }; },
    /** Kupa kuralları (birim testi): puan, yarış sayısı, sıra, eşitlik. */
    cupLib: { cupPoints, cupRaceCount, cupOrder, rankCup, applyRace },
    trackIds: DEFS.map((d) => d.info.id),
    cupNext: () => cupNext(),
    get fillBots() { return fillBots; },
    /** Direksiyon ayarı (STEER_PRESETS sırası: 0 bugünkü, 1 yumuşak, 2 önerilen). */
    get steering() { return steering.preset; },
    set steering(v: number) { steering.preset = v; refreshSelect(); },
    get menuRow() { return menu.row; },
    get cars() { return cars; },
    get track() { return cur.track; },
    get raceTime() { return raceTime; },
    get results() { return results; },
    /** Açılış turunda kalan süre / sayımda kalan saniye. */
    get phaseT() { return phaseT; },
    /** Sayımda gösterilen rakam (3, 2, 1; yarışta 0). */
    get count() { return phase === 'countdown' ? lastCount : phase === 'race' ? 0 : null; },
    get introShot() { return phase === 'intro' ? introShotAt(INTRO_TIME - phaseT).shot : null; },
    get podium() { return { active: podium.active, entries: podium.entries }; },
    /** Son sunum olayları (events.ts), sırayla: { type, t: raceTime, data }. */
    eventLog,
    skipIntro: () => skipIntro(),
    podiumObj: podium,
    /** Test: duyuru göster (notice.ts). */
    notice: hud.notice.bind(hud),
    stats,
    /** Mekanik sayaçları: boost kaynakları, driftler, eşya bantları, zemin bölgeleri, kestirme (tuning.ts). */
    mech,
    /** Sabitler (testte eşik için). */
    tuning: { ...TUNING, MAX_SPEED, BOOST_SPEED, LAPS },
    itemBand,
    rollItem,
    scene,
    renderer,
    gfx,
    get quality() { return Q.level; },
    /** Ölçüm için: pist sahnesini bir kez çiz (post dahil). */
    drawFrame: () => gfx.draw(scene, camera.cam),
    camera,
    startRace,
    goSelect,
    useItem: (id: string) => useItem(carById(id)),
    /** Yerdeki zıplatan kutular. */
    get springs() { return cur.springs.list; },
    /** Test: id'li aracın gidiş yönünde `ahead` m önüne zıplatan kutu koy (sahibi başka araç, yoksa kendisi). */
    springAhead(id: string, ahead: number) {
      const c = carById(id);
      if (!c) return;
      cur.springs.place(cars.find((o) => o !== c) ?? c, c.br, c.s + ahead * Math.cos(c.beta), c.d + ahead * Math.sin(c.beta), 2);
    },
    /** Test: araç girdisini zorla ({ s: direksiyon -1..1, b: B }); alan verilmezse bot/kumanda girdisi; null kaldırır. */
    drive(id: string, inp: { s?: number; b?: boolean } | null) {
      if (inp) forced.set(id, inp);
      else forced.delete(id);
    },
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
