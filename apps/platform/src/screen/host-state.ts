// Ana ekranın durumu ve ağ mantığı. Arayüzden bağımsız; bileşenler hooks.ts ile abone olur.
// Akış: lobi → herkes hazır → menü → oyun (iframe), bağlantı testi ya da ayarlar.
// Ana ekran otoriterdir: oyuncu rengi (her renk tek kişide) ve ayarlar burada çözülür.
import QRCode from 'qrcode';
import { HostNet, type RoomInfo } from '@pocketplay/net';
import {
  DEFAULT_SETTINGS,
  MAX_PLAYERS,
  NAME_MAX,
  PLAYER_COLORS,
  nameKey,
  normalizeSettings,
  pickColor,
  type CtrlMsg,
  type DeviceInfo,
  type GameEntry,
  type GamePlayer,
  type HandView,
  type HostMsg,
  type NavKey,
  type PadLayout,
  type Phase,
  type PlayerInfo,
  type Settings,
} from '@pocketplay/protocol';
import { GAMES } from '../catalog';
import { watchVersion } from '../version';
import { GameFrame } from './game-frame';

export interface Player extends PlayerInfo {
  joinedAt: number;
}

/** Test modunda bir dokunuş (0..1 normalize). */
export interface Tap {
  id: number;
  x: number;
  y: number;
}

/** Sık değişen oyuncu verisi; yalnız ilgili bileşen yeniden çizilir. */
export interface Live {
  samples: number[];
  dev: DeviceInfo | null;
  taps: Tap[];
}

const START_DELAY_MS = 1500;
const LEAVE_GRACE_MS = 60_000;
const SAMPLE_COUNT = 40;
const TAP_MS = 700;
const PING_TEST_MS = 250;
const PING_NORMAL_MS = 1000;
const TOAST_MS = 2600;
const STORE_KEY = 'pp.host';
const SETTINGS_KEY = 'pp.settings';

/** Ayarlar ekranının satırları (sıra ekrandaki sıra). Her ayarın iki değeri var: sol / sağ. */
export const SETTING_ROWS = ['quality', 'sound', 'vibration'] as const;
export type SettingKey = (typeof SETTING_ROWS)[number];

/** Menü üst barındaki sistem öğeleri (soldan sağa odak sırası). */
export const TOP_ITEMS = ['players', 'qr', 'test', 'settings'] as const;
export type TopItem = (typeof TOP_ITEMS)[number];
export type MenuZone = 'shelf' | 'topbar';
export type MenuOverlay = 'qr' | 'players' | null;
/** Satırın [sol, sağ] değerleri. */
export const SETTING_VALUES: { [K in SettingKey]: readonly [Settings[K], Settings[K]] } = {
  quality: ['high', 'low'],
  sound: [true, false],
  vibration: [true, false],
};

function loadSettings(): Settings {
  try {
    return normalizeSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null'));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

// ------------------------------------------------------------------ abonelik

function channel() {
  const subs = new Set<() => void>();
  return {
    on(fn: () => void) {
      subs.add(fn);
      return () => {
        subs.delete(fn);
      };
    },
    emit() {
      for (const fn of subs) fn();
    },
  };
}

/** Yapısal değişiklik (faz, oyuncu listesi, seçim, bağlantı durumu). */
export const structure = channel();
/** Bildirim (toast). */
export const toastChannel = channel();
const liveChannels = new Map<string, ReturnType<typeof channel>>();

export function onLive(pid: string, fn: () => void) {
  let ch = liveChannels.get(pid);
  if (!ch) liveChannels.set(pid, (ch = channel()));
  return ch.on(fn);
}
const emitLive = (pid: string) => liveChannels.get(pid)?.emit();

// ------------------------------------------------------------------ durum

export const host = {
  phase: 'lobby' as Phase,
  code: '',
  /** Telefondan elle girilecek adresin host kısmı (ör. pocketplay.app). */
  joinHost: '',
  qrSvg: '',
  players: new Map<string, Player>(),
  selected: 0,
  /** Menü odak bölgesi: oyun rafı ya da yüzen üst bar. */
  menuZone: 'shelf' as MenuZone,
  /** Üst barda seçili öğe (varsayılan: Ayarlar). */
  topIndex: 3,
  /** Menü üstünde açılan yardımcı kart (büyük QR veya oyuncu listesi). */
  overlay: null as MenuOverlay,
  frame: null as GameFrame | null,
  starting: false,
  /** Yönetici sistem tuşuyla oyunu duraklattı. */
  paused: false,
  reconnecting: false,
  toast: null as { id: number; text: string } | null,
  /** Platform ayarları (bu tarayıcıda saklanır). */
  settings: loadSettings(),
  /** Ayarlar ekranında seçili satır (SETTING_ROWS sırası). */
  settingsRow: 0,
  /** Ana ekranda kullanıcı etkileşimi oldu mu (tarayıcı ancak sonra ses çalar; screen/sound.ts). */
  audioUnlocked: false,
};

const live = new Map<string, Live>();
export function liveOf(pid: string): Live {
  let l = live.get(pid);
  if (!l) live.set(pid, (l = { samples: [], dev: null, taps: [] }));
  return l;
}

let net: HostNet;
let current: GameEntry | null = null;
let startTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let toastId = 0;
let tapId = 0;
let versionCheck: (() => void) | undefined;
const leaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Oyunun seçtiği kumanda düzeni (herkese aynı). Menüye dönünce silinir. */
let padLayout: PadLayout | undefined;

// ------------------------------------------------------------------ eller (kart oyunları)
// GÜVENLİK: el yalnız sahibine gider; yayınlanan duruma (stateFor) asla girmez.

/** Oyuncunun son eli; `at`: hamle süresinin (left) ölçüldüğü an. */
const hands = new Map<string, { view: HandView; at: number }>();

/** Kalan süre geçen zamandan düşülmüş el. Duraklatmada süre işlemez. */
function handNow(pid: string): HandView | null {
  const h = hands.get(pid);
  if (!h) return null;
  const { view, at } = h;
  if (view.left === undefined || host.paused) return view;
  return { ...view, left: Math.max(0, view.left - (performance.now() - at)) };
}

function sendHand(pid: string) {
  if (host.players.get(pid)?.connected) net.send(pid, { t: 'hand', hand: handNow(pid) });
}

function setHand(pid: string, view: HandView | null) {
  if (!host.players.has(pid)) return;
  if (view) hands.set(pid, { view, at: performance.now() });
  else hands.delete(pid);
  sendHand(pid);
}

/** Duraklatma/devam: o ana kadarki süre düşülür, sayaç yeniden başlar. */
function freezeHands(on: boolean) {
  for (const h of hands.values()) {
    const now = performance.now();
    if (on && h.view.left !== undefined) h.view = { ...h.view, left: Math.max(0, h.view.left - (now - h.at)) };
    h.at = now;
  }
}

function clearHands() {
  const had = [...hands.keys()];
  hands.clear();
  had.forEach(sendHand);
}

export const ordered = () => [...host.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
export const connected = () => ordered().filter((p) => p.connected);
/** Oyuna giden liste. Kopup dönmesi beklenen oyuncu (LEAVE_GRACE_MS) `away` ile listede kalır, oyundaki yeri silinmez. */
const gamePlayers = (): GamePlayer[] =>
  ordered().map(({ id, name, color, admin, connected: on }) => ({ id, name, color, admin, ...(on ? {} : { away: true }) }));

function assignAdmin() {
  const first = connected()[0];
  for (const p of host.players.values()) p.admin = p === first;
}

/** Odadaki (kopup geri dönmesi beklenenler dahil) renkler; `except` hariç. */
const usedColors = (except?: string) => [...host.players.values()].filter((p) => p.id !== except).map((p) => p.color);

export function toast(text: string) {
  host.toast = { id: ++toastId, text };
  toastChannel.emit();
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    host.toast = null;
    toastChannel.emit();
  }, TOAST_MS);
}

// Değişiklikleri mikro görevde toplar: tek çizim + (gerekirse) tek durum yayını.
let queued = false;
let needBroadcast = false;
function changed(broadcast = true) {
  needBroadcast ||= broadcast;
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    structure.emit();
    if (needBroadcast) broadcastState();
    needBroadcast = false;
  });
}

function setPhase(p: Phase) {
  if (host.phase === p) return;
  if (p === 'test') net.setPingInterval(PING_TEST_MS);
  else if (host.phase === 'test') net.setPingInterval(PING_NORMAL_MS);
  host.phase = p;
  changed();
  versionCheck?.();
}

// ------------------------------------------------------------------ kumandaya durum

function stateFor(pid: string): HostMsg {
  return {
    t: 'state',
    phase: host.phase,
    you: pid,
    code: host.code,
    starting: !!startTimer,
    players: ordered().map(({ joinedAt: _j, ...p }) => p),
    menu: {
      selected: host.selected,
      games: GAMES.map(({ id, title, tagline, accent, available, kind }) => ({ id, title, tagline, accent, available, kind })),
    },
    settings: host.settings,
    game: current ? { id: current.id, title: current.title } : undefined,
    paused: host.phase === 'game' && host.paused,
    pad: padLayout,
  };
}

function sendState(pid: string) {
  if (host.players.get(pid)?.connected) net.send(pid, stateFor(pid));
}

function broadcastState() {
  for (const p of host.players.values()) if (p.connected) net.send(p.id, stateFor(p.id));
}

const noticeAll = (text: string) => {
  for (const p of connected()) net.send(p.id, { t: 'notice', text });
};

// ------------------------------------------------------------------ oda ve geri bağlanma

function loadSaved(): RoomInfo | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? 'null');
    if (v && typeof v.code === 'string' && typeof v.key === 'string') return { code: v.code, key: v.key };
  } catch {
    /* bozuk kayıt */
  }
  return null;
}

function joinOrigin(): string {
  // Geliştirmede localhost yerine yerel ağ adresi (telefon ona ulaşabilir).
  return __DEV_LAN_ORIGIN__ && /^(localhost|127\.)/.test(location.hostname) ? __DEV_LAN_ORIGIN__ : location.origin;
}

function makeQr(code: string) {
  const origin = joinOrigin();
  host.joinHost = new URL(origin).host;
  const css = getComputedStyle(document.documentElement);
  const dark = css.getPropertyValue('--qr-ink').trim() || '#000000';
  const light = css.getPropertyValue('--qr-paper').trim() || '#ffffff';
  QRCode.toString(`${origin}/play.html?r=${code}`, {
    type: 'svg',
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark, light },
  })
    .then((svg) => {
      if (host.code !== code) return;
      host.qrSvg = svg;
      changed(false);
    })
    .catch(() => toast('QR üretilemedi'));
}

export function startHost() {
  versionCheck = watchVersion(() => host.phase === 'lobby' && host.players.size === 0) ?? undefined;
  net = new HostNet(
    {
      room(code, key) {
        try {
          sessionStorage.setItem(STORE_KEY, JSON.stringify({ code, key }));
        } catch {
          /* depolama kapalı */
        }
        if (code !== host.code) {
          host.code = code;
          host.qrSvg = '';
          makeQr(code);
        }
        changed();
      },
      join: onJoin,
      leave: onLeave,
      msg: onCtrl,
      link(pid, k) {
        const p = host.players.get(pid);
        if (!p) return;
        p.link = k;
        changed();
      },
      rtt(pid, ms, raw) {
        const p = host.players.get(pid);
        if (!p) return;
        p.rtt = ms;
        const l = liveOf(pid);
        l.samples.push(raw);
        if (l.samples.length > SAMPLE_COUNT) l.samples.shift();
        if (host.phase === 'test') net.send(pid, { t: 'rtt', ms, link: p.link }, true);
        emitLive(pid);
      },
      status(s) {
        const r = s === 'reconnecting';
        if (r === host.reconnecting) return;
        host.reconnecting = r;
        changed(false);
      },
      lost() {
        try {
          sessionStorage.removeItem(STORE_KEY);
        } catch {
          /* yok say */
        }
        location.reload();
      },
    },
    loadSaved(),
  );
}

// ------------------------------------------------------------------ oyuncular

function onJoin(pid: string, rawName: string, pref?: string) {
  const name = rawName.slice(0, NAME_MAX);
  const t = leaveTimers.get(pid);
  if (t) clearTimeout(t);
  leaveTimers.delete(pid);
  const existing = host.players.get(pid);
  if (existing) {
    existing.connected = true;
    existing.name = name;
    existing.link = 'connecting';
  } else {
    // Aynı isimle bekleyen (kopmuş) kayıt varsa: kişi yeni cihazla dönmüş sayılır.
    const key = nameKey(name);
    const ghost = [...host.players.values()].find((p) => !p.connected && nameKey(p.name) === key);
    if (ghost) dropPlayer(ghost.id);
    if (host.players.size >= MAX_PLAYERS) {
      net.kick(pid, true);
      return;
    }
    host.players.set(pid, {
      id: pid,
      name,
      // Kayıtlı renk boşsa o, alınmışsa ona en yakın boş renk.
      color: pickColor(usedColors(), pref ?? ghost?.color) ?? PLAYER_COLORS[0],
      ready: false,
      admin: false,
      connected: true,
      link: 'connecting',
      rtt: null,
      joinedAt: ghost?.joinedAt ?? performance.now(),
    });
    toast(ghost ? `${name} geri döndü` : `${name} katıldı`);
  }
  rosterChanged();
  // Geri dönen telefon eski eli göstermesin: güncel el (yoksa null) yeniden gider.
  if (host.phase === 'game') sendHand(pid);
}

function onLeave(pid: string) {
  const p = host.players.get(pid);
  if (!p) return;
  if (host.phase === 'lobby') {
    dropPlayer(pid);
  } else {
    p.connected = false;
    leaveTimers.set(
      pid,
      setTimeout(() => {
        dropPlayer(pid);
        rosterChanged();
      }, LEAVE_GRACE_MS),
    );
  }
  rosterChanged();
}

/** Kaydı tamamen siler (bildirim/yeniden atama çağıranda). */
function dropPlayer(pid: string) {
  const t = leaveTimers.get(pid);
  if (t) clearTimeout(t);
  leaveTimers.delete(pid);
  host.players.delete(pid);
  live.delete(pid);
  hands.delete(pid);
}

function rosterChanged() {
  assignAdmin();
  host.frame?.players(gamePlayers());
  checkStart();
  changed();
}

function kick(pid: string) {
  const p = host.players.get(pid);
  if (!p) return;
  net.kick(pid);
  dropPlayer(pid);
  rosterChanged();
  toast(`${p.name} odadan çıkarıldı`);
}

// ------------------------------------------------------------------ kumanda mesajları

const clamp01 = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5);

function onCtrl(pid: string, m: CtrlMsg) {
  const p = host.players.get(pid);
  if (!p) return;
  switch (m.t) {
    case 'ready':
      if (host.phase === 'lobby') {
        p.ready = !!m.v;
        checkStart();
        changed();
      }
      break;
    case 'color':
      // Oyun sırasında renk değişmez (oyun rengi açılışta aldı); lobide ve menüde serbest.
      if (host.phase === 'game' || typeof m.c !== 'string' || !PLAYER_COLORS.includes(m.c) || m.c === p.color) break;
      if (usedColors(pid).includes(m.c)) {
        // Aynı anda iki kişi istediyse ilk gelen aldı; diğeri eski renginde kalır.
        net.send(pid, { t: 'notice', text: 'Bu renk alınmış' });
        sendState(pid);
        break;
      }
      p.color = m.c;
      host.frame?.players(gamePlayers());
      changed();
      break;
    case 'nav':
      if (p.admin) nav(m.k);
      break;
    case 'pad':
      // Duraklatmada oyuna girdi gitmez (telefon da bırakılmış pad gönderir).
      if (host.phase === 'game' && !host.paused && Array.isArray(m.n)) host.frame?.pad(pid, m.s | 0, m.n, m.e | 0, (m.d ?? 0) | 0);
      break;
    case 'play':
      if (host.phase === 'game' && !host.paused && Number.isInteger(m.card)) host.frame?.play(pid, m.card);
      break;
    case 'sys':
      if (p.admin && host.phase === 'game') {
        if (m.a === 'open') setPaused(true);
        else if (m.a === 'resume') setPaused(false);
        else if (m.a === 'exit') backToMenu();
      }
      break;
    case 'kick':
      if (p.admin && m.pid !== pid) kick(m.pid);
      break;
    case 'tap': {
      if (host.phase !== 'test') break;
      const l = liveOf(pid);
      const tap = { id: ++tapId, x: clamp01(m.x), y: clamp01(m.y) };
      l.taps.push(tap);
      emitLive(pid);
      setTimeout(() => {
        const i = l.taps.indexOf(tap);
        if (i >= 0) l.taps.splice(i, 1);
        emitLive(pid);
      }, TAP_MS);
      break;
    }
    case 'buzzall':
      if (p.admin && host.phase === 'test' && host.settings.vibration) for (const q of connected()) net.send(q.id, { t: 'buzz', p: [80, 60, 80] });
      break;
    case 'dev':
      if (m.info && typeof m.info === 'object') {
        liveOf(pid).dev = m.info;
        emitLive(pid);
      }
      break;
  }
}

// ------------------------------------------------------------------ akış

function checkStart() {
  if (host.phase !== 'lobby') return;
  const list = connected();
  const allReady = list.length > 0 && list.every((p) => p.ready);
  if (allReady && !startTimer) {
    startTimer = setTimeout(() => {
      startTimer = null;
      host.starting = false;
      setPhase('menu');
    }, START_DELAY_MS);
  } else if (!allReady && startTimer) {
    clearTimeout(startTimer);
    startTimer = null;
  }
  host.starting = !!startTimer;
}

/** Ana ekranda (ya da oyun çerçevesinde) ilk tıklama/tuş: ses açılabilir; açık oyuna da bildirilir. */
export function audioGesture() {
  if (host.audioUnlocked) return;
  host.audioUnlocked = true;
  host.frame?.audio();
  changed(false);
}

/** Ayarı değiştirir, saklar; telefonlara (titreşim) ve açık oyuna (SDK onSettings) iletir. */
export function updateSettings(patch: Partial<Settings>) {
  const next = normalizeSettings({ ...host.settings, ...patch });
  if (JSON.stringify(next) === JSON.stringify(host.settings)) return;
  host.settings = next;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    /* depolama kapalı: bu oturumda geçerli */
  }
  host.frame?.settings(next);
  changed();
}

/** Ayarlar ekranı: ↑↓ satır, ← sol değer, → sağ değer, A değiştir, B menüye dön. */
function settingsNav(k: NavKey) {
  const n = SETTING_ROWS.length;
  const key = SETTING_ROWS[host.settingsRow];
  const [left, right] = SETTING_VALUES[key];
  if (k === 'up' || k === 'down') {
    const r = Math.min(n - 1, Math.max(0, host.settingsRow + (k === 'up' ? -1 : 1)));
    if (r === host.settingsRow) return;
    host.settingsRow = r;
    changed(false);
  } else if (k === 'left') updateSettings({ [key]: left });
  else if (k === 'right') updateSettings({ [key]: right });
  else if (k === 'ok') updateSettings({ [key]: host.settings[key] === left ? right : left });
  else if (k === 'back') setPhase('menu');
}

/** Üst bardaki bir öğeyi açar (hem kumanda hem fare tıklaması). */
export function activateTop(item: TopItem) {
  host.topIndex = TOP_ITEMS.indexOf(item);
  host.menuZone = 'topbar';
  if (item === 'qr' || item === 'players') {
    host.overlay = host.overlay === item ? null : item;
    changed(false);
    return;
  }
  host.overlay = null;
  if (item === 'test') setPhase('test');
  else if (item === 'settings') {
    host.settingsRow = 0;
    setPhase('settings');
  }
}

export function closeOverlay() {
  if (!host.overlay) return;
  host.overlay = null;
  changed(false);
}

/** Fare tıklamasıyla oyun seçme / başlatma (laptop kullanımında kolaylık). */
export function pickGame(index: number, run = false) {
  if (index < 0 || index >= GAMES.length) return;
  host.overlay = null;
  host.menuZone = 'shelf';
  host.selected = index;
  changed();
  if (run) launch(GAMES[index]);
}

/** Yönetici kumandası (ortak kumanda: yön, A = ok, B = back) ya da klavye. Menü: raf ↔ üst bar. */
export function nav(k: NavKey) {
  if (host.phase === 'settings') return settingsNav(k);
  if (host.phase === 'menu') {
    if (host.overlay) {
      if (k === 'back' || k === 'ok') closeOverlay();
      return;
    }
    if (host.menuZone === 'topbar') {
      const m = TOP_ITEMS.length;
      if (k === 'left') host.topIndex = (host.topIndex - 1 + m) % m;
      else if (k === 'right') host.topIndex = (host.topIndex + 1) % m;
      else if (k === 'down' || k === 'back') host.menuZone = 'shelf';
      else if (k === 'ok') return activateTop(TOP_ITEMS[host.topIndex]);
      else return;
      changed(false);
      return;
    }
    const n = GAMES.length;
    if (k === 'left') host.selected = (host.selected - 1 + n) % n;
    else if (k === 'right') host.selected = (host.selected + 1) % n;
    else if (k === 'up') {
      host.menuZone = 'topbar';
      changed(false);
      return;
    } else if (k === 'ok') return launch(GAMES[host.selected]);
    else return;
    changed();
  } else if ((host.phase === 'game' || host.phase === 'test') && k === 'back') {
    backToMenu();
  }
}

function launch(g: GameEntry) {
  if (g.kind === 'tool') {
    if (g.id === 'test') setPhase('test');
    else if (g.id === 'settings') {
      host.settingsRow = 0;
      setPhase('settings');
    }
    return;
  }
  if (!g.available || !g.screenUrl) {
    toast(`${g.title} yakında geliyor`);
    noticeAll(`${g.title} yakında geliyor`);
    return;
  }
  current = g;
  host.paused = false;
  host.frame = new GameFrame(g.screenUrl, host.settings, {
    players: gamePlayers,
    settings: () => host.settings,
    setPad(layout) {
      padLayout = layout;
      broadcastState();
    },
    buzz(to, p) {
      // Titreşim kapalıysa platform yutar; oyun bilmez (telefon da ayrıca yutar).
      if (!host.settings.vibration) return;
      const m: HostMsg = { t: 'buzz', p: typeof p === 'number' ? [p] : p };
      if (to === '*') for (const q of connected()) net.send(q.id, m);
      else net.send(to, m);
    },
    hand: setHand,
    end: backToMenu,
    audio: () => host.audioUnlocked,
    gesture: audioGesture,
  });
  setPhase('game');
}

function setPaused(on: boolean) {
  if (host.paused === on) return;
  freezeHands(on);
  host.paused = on;
  host.frame?.pause(on);
  changed();
}

function backToMenu() {
  host.frame?.destroy();
  host.frame = null;
  clearHands();
  current = null;
  host.paused = false;
  padLayout = undefined;
  setPhase('menu');
}
