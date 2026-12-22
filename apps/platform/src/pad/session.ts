// Kumanda oturumu: katılma akışı + ControllerNet. Bileşenlerden bağımsız küçük bir mağaza.
import { useEffect, useState } from 'preact/hooks';
import { ControllerNet, checkRoom, type ControllerStatus } from '@pocketplay/net';
import { CODE_RE, PLAYER_COLORS, type CtrlMsg, type HostMsg, type LinkKind, type PadFill, type Phase } from '@pocketplay/protocol';
import { watchVersion } from '../version';

export type RoomState = Extract<HostMsg, { t: 'state' }>;
export type Stage = 'pin' | 'name' | 'live';

export interface Snap {
  stage: Stage;
  code: string;
  name: string;
  pid: string;
  /** PIN ekranındaki hata; pinTry her başarısız denemede artar (sallanma için). */
  pinError: string;
  pinTry: number;
  nameError: string;
  checking: boolean;
  status: ControllerStatus;
  link: LinkKind;
  room: RoomState | null;
  notice: { id: number; text: string } | null;
  rtt: { ms: number; link: LinkKind } | null;
}

const NAME_MAX = 14;
const MSG_NO_ROOM = 'Oda bulunamadı';
const MSG_ROOM_GONE = 'Oda bulunamadı / kapanmış';
const MSG_NAME_TAKEN = 'Bu isim kullanılıyor, başka isim seç';

// ------------------------------------------------------------------ küçük yardımcılar

const local = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* özel pencere */
    }
  },
};

const session = {
  get(k: string) {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string | null) {
    try {
      if (v === null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch {
      /* yoksay */
    }
  },
};

/** Kısa titreşimler bazı motorlarda (ör. Samsung) hissedilmiyor; en az bu süre. */
const MIN_PULSE_MS = 30;

export interface BuzzResult {
  /** navigator.vibrate dönüşü: false = tarayıcı reddetti (dokunma yok, izin yok, destek yok). */
  ok: boolean;
  /** Sayfaya daha önce dokunuldu mu (Chrome titreşim için bunu ister). */
  activated: boolean | null;
  at: number;
}
let lastBuzz: BuzzResult | null = null;
const buzzFns = new Set<(r: BuzzResult) => void>();
export const onBuzz = (f: (r: BuzzResult) => void) => {
  buzzFns.add(f);
  return () => void buzzFns.delete(f);
};
export const getLastBuzz = () => lastBuzz;

/** Titreşim ayarı. Bütün titreşimler buzz()'dan geçer; kapalıyken yutulur (ana ekran ayarı, state ile gelir). */
let vibration = true;
export function setVibration(on: boolean) {
  vibration = on;
}

export function buzz(p: number | number[] = MIN_PULSE_MS): boolean {
  if (!vibration) return false;
  const pattern = typeof p === 'number' ? Math.max(p, MIN_PULSE_MS) : p;
  let ok = false;
  try {
    ok = !!navigator.vibrate?.(pattern);
  } catch {
    /* desteklenmiyor */
  }
  const ua = (navigator as any).userActivation;
  lastBuzz = { ok, activated: ua ? !!ua.hasBeenActive : null, at: Date.now() };
  buzzFns.forEach((f) => f(lastBuzz!));
  return ok;
}

export const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;

function setUrlCode(code: string) {
  const url = code ? `${location.pathname}?r=${code}` : location.pathname;
  try {
    history.replaceState(null, '', url);
  } catch {
    /* yoksay */
  }
}

// Tam ekran kullanıcı hareketi ister; arka plandan dönünce bir sonraki dokunuşta denenir.
let wantFullscreen = false;
let retryFullscreen = false;
function requestFullscreen() {
  if (document.fullscreenElement) return;
  void document.documentElement.requestFullscreen?.().catch(() => {});
}
function requestWakeLock() {
  void (navigator as any).wakeLock?.request?.('screen').catch(() => {});
}

// ------------------------------------------------------------------ mağaza

let pid = local.get('pp.pid');
if (!pid) {
  pid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  local.set('pp.pid', pid);
}

let snap: Snap = {
  stage: 'pin',
  code: '',
  name: local.get('pp.name') ?? '',
  pid,
  pinError: '',
  pinTry: 0,
  nameError: '',
  checking: false,
  status: 'connecting',
  link: 'connecting',
  room: null,
  notice: null,
  rtt: null,
};

const subs = new Set<() => void>();
function set(patch: Partial<Snap>) {
  snap = { ...snap, ...patch };
  subs.forEach((f) => f());
}

// Düğme doluluğu saniyede birkaç kez gelir; ayrı kanal, yalnız halkayı çizen bileşen yenilenir.
let fill: PadFill = {};
const fillSubs = new Set<() => void>();
export function setFill(patch: PadFill | undefined) {
  fill = patch ? { ...fill, ...patch } : {};
  fillSubs.forEach((f) => f());
}
export function useFill(key: 'a' | 'b'): number | undefined {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    fillSubs.add(f);
    return () => void fillSubs.delete(f);
  }, []);
  return fill[key];
}

export function useSession(): Snap {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    subs.add(f);
    return () => void subs.delete(f);
  }, []);
  return snap;
}

let net: ControllerNet | null = null;
let netGen = 0;
let checkSeq = 0;
let prevPhase: Phase | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let noticeId = 0;

// ------------------------------------------------------------------ renk
// Renk tercihi isimle birlikte bu telefonda saklanır. Yalnız elle seçilen renk (ya da hiç kayıt
// yokken ilk verilen) kaydedilir: kayıtlı renk alınmış olduğu için en yakın boş renk verildiyse
// tercih bozulmaz, sonraki girişte yine istenir. Çakışmayı ana ekran çözer.
const COLOR_KEY = 'pp.color';
let wantColor: string | null = null;

function savedColor(): string {
  const c = local.get(COLOR_KEY) ?? '';
  return PLAYER_COLORS.includes(c) ? c : '';
}

function rememberColor(c: string) {
  local.set(COLOR_KEY, c);
  if (net) net.color = c;
}

/** Lobide/menüde renk seç. Ana ekran alınmış rengi reddeder (eski renk kalır). */
export function chooseColor(c: string) {
  if (!PLAYER_COLORS.includes(c)) return;
  wantColor = c;
  send({ t: 'color', c });
}

const poke = watchVersion(() => snap.room?.phase !== 'game');

export function send(m: CtrlMsg, fast = false) {
  net?.send(m, fast);
}

function showNotice(text: string) {
  set({ notice: { id: ++noticeId, text } });
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => set({ notice: null }), 2600);
}

function stopNet() {
  netGen++;
  net?.close();
  net = null;
  prevPhase = null;
}

function onRoomState(m: RoomState) {
  if (m.settings) setVibration(m.settings.vibration);
  setFill(m.fill);
  const me = m.players.find((p) => p.id === snap.pid);
  if (me) {
    if (wantColor === me.color) {
      wantColor = null;
      rememberColor(me.color);
    } else if (!savedColor()) rememberColor(me.color);
  }
  if (m.phase !== prevPhase) {
    if (m.phase === 'test') {
      send({
        t: 'dev',
        info: {
          w: screen.width,
          h: screen.height,
          dpr: devicePixelRatio,
          ua: navigator.userAgent,
          vibrate: 'vibrate' in navigator,
          touch: 'ontouchstart' in window,
        },
      });
    }
    prevPhase = m.phase;
    set({ room: m, rtt: m.phase === 'test' ? snap.rtt : null });
    poke?.();
    return;
  }
  set({ room: m });
}

function startNet(name: string) {
  stopNet();
  const gen = netGen;
  const code = snap.code;
  local.set('pp.name', name);
  session.set('pp.room', code);
  requestWakeLock();
  set({ stage: 'live', name, nameError: '', checking: false, status: 'connecting', link: 'connecting', room: null, rtt: null });
  wantColor = null;
  net = new ControllerNet(code, snap.pid, name, {
    msg(m) {
      if (gen !== netGen) return;
      if (m.t === 'state') onRoomState(m);
      else if (m.t === 'notice') showNotice(m.text);
      else if (m.t === 'rtt') set({ rtt: { ms: m.ms, link: m.link } });
      else if (m.t === 'fill') setFill({ [m.k]: m.v });
      else if (m.t === 'buzz') buzz(m.p);
    },
    link(k) {
      if (gen === netGen) set({ link: k });
    },
    status(s) {
      if (gen !== netGen) return;
      if (s === 'nametaken') {
        stopNet();
        session.set('pp.room', null);
        set({ stage: 'name', nameError: MSG_NAME_TAKEN, room: null });
      } else if (s === 'noroom') {
        goPin(MSG_ROOM_GONE);
      } else if (s === 'kicked' || s === 'full') {
        stopNet();
        session.set('pp.room', null);
        set({ status: s, room: null });
      } else if (s === 'closed') {
        // Sunucu kapattıysa son; uzun süre bağlanamadıysa ControllerNet görünürlükte yeniden dener.
        prevPhase = null;
        set({ status: s, room: null });
      } else {
        set({ status: s });
      }
    },
  }, savedColor());
}

// ------------------------------------------------------------------ eylemler

/** PIN ekranına dön (isteğe bağlı hata ile); URL'deki ?r temizlenir. */
export function goPin(error = '') {
  stopNet();
  checkSeq++;
  session.set('pp.room', null);
  setUrlCode('');
  set({ stage: 'pin', code: '', pinError: error, pinTry: snap.pinTry + (error ? 1 : 0), checking: false, room: null });
}

/** PIN değişti: hatayı ve süren kontrolü bırak. */
export function clearPinError() {
  if (!snap.pinError && !snap.checking) return;
  checkSeq++;
  set({ pinError: '', checking: false });
}

export async function submitPin(code: string) {
  if (!CODE_RE.test(code)) return;
  const seq = ++checkSeq;
  set({ checking: true, pinError: '' });
  const res = await checkRoom(code);
  if (seq !== checkSeq) return;
  if (!res.ok) {
    set({ checking: false, pinError: MSG_NO_ROOM, pinTry: snap.pinTry + 1 });
    return;
  }
  setUrlCode(code);
  set({ checking: false, stage: 'name', code, nameError: '' });
}

export async function join(rawName: string) {
  const name = rawName.trim().slice(0, NAME_MAX);
  if (!name || snap.checking) return;
  // Kullanıcı hareketi içindeyken (await öncesi) tam ekranı iste.
  wantFullscreen = true;
  requestFullscreen();
  const seq = ++checkSeq;
  set({ checking: true, nameError: '' });
  const res = await checkRoom(snap.code, name, snap.pid);
  if (seq !== checkSeq) return;
  if (!res.ok) return goPin(MSG_ROOM_GONE);
  if (res.nameTaken) {
    set({ checking: false, nameError: MSG_NAME_TAKEN });
    return;
  }
  startNet(name);
}

export function clearNameError() {
  if (snap.nameError) set({ nameError: '' });
}

/** Atıldıktan / kapandıktan sonra aynı kod ve isimle yeniden bağlan. */
export function rejoin() {
  if (snap.code && snap.name) startNet(snap.name);
  else goPin();
}

export const NAME_MAXLEN = NAME_MAX;

// ------------------------------------------------------------------ açılış

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || snap.stage !== 'live') return;
  requestWakeLock();
  if (wantFullscreen && !document.fullscreenElement) retryFullscreen = true;
});
document.addEventListener(
  'pointerdown',
  () => {
    if (!retryFullscreen) return;
    retryFullscreen = false;
    requestFullscreen();
  },
  true,
);

{
  const code = (new URLSearchParams(location.search).get('r') ?? '').replace(/\D/g, '').slice(0, 4);
  if (CODE_RE.test(code)) {
    snap = { ...snap, code, stage: 'name' };
    setUrlCode(code);
    // Aynı odada sayfa yenilendiyse adı sormadan geri bağlan.
    if (session.get('pp.room') === code && snap.name) {
      wantFullscreen = retryFullscreen = true;
      startNet(snap.name);
    }
  } else if (new URLSearchParams(location.search).has('r')) {
    setUrlCode('');
  }
}
