// Oyun SDK'sı. Oyunlar platforma gömülmez: ana ekranda iframe içinde çalışır ve platformla
// yalnız bu SDK (postMessage) üzerinden konuşur. Telefondaki kumandayı platform çizer; oyun hangi
// parçaları istediğini bildirir (yön parçası, A/B düğmelerinin simgesi, yazısı, boyu) ve pad durumunu okur.

import {
  DEFAULT_SETTINGS,
  PAD_KEYS,
  PAD_NONE,
  normalizeSettings,
  padFromBits,
  settingsFromQuery,
  stickFromCode,
  type BridgeFromScreenGame,
  type BridgeToScreenGame,
  type GamePlayer,
  type PadButton,
  type PadConfig,
  type PadKey,
  type PadLayout,
  type PadState,
  type Stick,
  type GraphicsQuality,
  type Settings,
} from '@pocketplay/protocol';
import { onFirstGesture } from './audio';

export type { GamePlayer, GraphicsQuality, PadButton, PadConfig, PadKey, PadLayout, PadState, Settings, Stick };
export { DEFAULT_SETTINGS, PAD_KEYS, PAD_NONE };

/** Bu kadar süre paket gelmeyen pad bırakılmış sayılır (telefon koptu, sekme arka planda). */
const PAD_STALE_MS = 1000;
/** Düğme doluluğu bu kadar basamakla ve en sık bu aralıkla gider (aktarım kotası). */
const FILL_STEPS = 20;
const FILL_MS = 200;

export interface ScreenGame {
  /** Platform dışında (doğrudan açılmış) çalışıyor mu? Test/klavye modu için. */
  readonly standalone: boolean;
  onStart(fn: (players: GamePlayer[]) => void): void;
  /**
   * Oyuncu listesi değişti (katılan, ayrılan, yönetici değişimi, `away`). Bağlantısı kopan oyuncu
   * listeden hemen düşmez: bir süre `away: true` ile kalır, dönmezse listeden çıkar.
   */
  onPlayers(fn: (players: GamePlayer[]) => void): void;
  /**
   * Bir oyuncunun pad durumu değişti. `pressed`: bu güncellemede basılan tuşlar; iki paket
   * arasında basılıp bırakılan kısa basışlar da burada gelir (o anda `state` içinde false olabilir).
   * Yalnız değişiklikte çağrılır; sürekli durum için `pad(pid)` okunur.
   */
  onPad(fn: (pid: string, state: Readonly<PadState>, pressed: readonly PadKey[]) => void): void;
  /** Oyuncunun şu anki pad durumu (bilinmiyorsa hepsi false). */
  pad(pid: string): Readonly<PadState>;
  /**
   * Oyuncunun joystick'i: uzunluğu 0-1 olan yön (x sağ, y aşağı). Her karede okunur, olay üretmez.
   * Joystick kullanılmıyorsa yön tuşlarından (klavye, 8 yön) hesaplanır. Parmak kalkınca, bağlantı
   * kopunca ya da 1 sn paket gelmeyince sıfırdır.
   */
  stick(pid: string): Readonly<Stick>;
  /**
   * Kumandayı seç. `dpad`: `'8way'` (varsayılan) 8 yönlü D-pad, `'lr'` yalnız büyük ← / →,
   * `'stick'` analog joystick. `a` / `b`: düğmenin simgesi (`PAD_ICONS`), yazısı ve boyu; verilmezse
   * harfi yazar. Kural: düğmenin yazısı ve simgesi maç içinde değişmez; oyun düğme söndürmez,
   * kullanmadığı basışı yok sayar. '*' herkese (sonradan katılanlar dahil). Aynı ayar tekrar
   * gönderilmez; her karede çağırmak serbest. Oyundan menüye dönünce platform düzenine döner.
   */
  setPad(pid: string | '*', cfg: PadConfig): void;
  /**
   * Düğmenin çevresinde doluluk göster (0-1, ör. kalan su). Kademelendirilir ve en fazla 5 Hz
   * gider; her karede çağırmak serbest.
   */
  setFill(pid: string, key: 'a' | 'b', value: number): void;
  /** Telefonu titret (navigator.vibrate biçimi). Platform titreşim ayarına uyar. */
  vibrate(pid: string | '*', p: number | number[]): void;
  /** Yönetici sistem tuşuyla oyunu duraklattı / devam ettirdi. */
  onPause(fn: (paused: boolean) => void): void;
  /**
   * Platform ayarları (grafik kalitesi, ses, titreşim). İlk satırdan doğrudur: platform oyunu
   * ayar parametreleriyle açar. Doğrudan açılışta adresten verilir: `?quality=low&sound=0&vibration=0`
   * (verilmeyen varsayılan: yüksek, açık, açık). Grafik kalitesine otomatik geçiş yapılmaz.
   */
  settings(): Readonly<Settings>;
  /**
   * Ayar değişti (şimdilik ayarlar platform menüsünde değişir; ileride oyun sırasında da
   * değişebilir). Yalnız gerçek değişiklikte çağrılır. Titreşim ayarını platform zaten uygular.
   */
  onSettings(fn: (s: Readonly<Settings>, prev: Readonly<Settings>) => void): void;
  /**
   * Ses başlatılabilir mi. Tarayıcı ana ekranda ilk kullanıcı etkileşimine (tıklama/tuş) kadar
   * ses çalmaz; platformda etkileşim ana ekranda bir kez olur, platform oyuna bildirir. Doğrudan
   * açılışta oyun sayfasındaki ilk tıklama/tuş. Ses ayarı ayrıca `settings().sound`.
   */
  audioUnlocked(): boolean;
  /** Ses başlatılabilir olunca bir kez çağrılır (zaten öyleyse hemen, mikro görevde). */
  onAudioUnlock(fn: () => void): void;
  /** Oyunu bitirir, platform menüye döner. */
  end(results?: unknown): void;
  /**
   * Klavyeyi bir oyuncunun padine bağla (yalnız doğrudan açılışta: geliştirme ve test).
   * Oklar/WASD yön, Boşluk/Enter/K = A, J/X/Shift = B.
   */
  bindKeyboard(pid: string): void;
}

const KEYBOARD: Record<string, PadKey> = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'a',
  Enter: 'a',
  KeyK: 'a',
  KeyJ: 'b',
  KeyX: 'b',
  ShiftLeft: 'b',
  ShiftRight: 'b',
};

interface PadSlot {
  bits: number;
  n: number[] | null;
  /** Kumanda sayfasının açılış kimliği; değişirse sayaçlar yeni başlangıç sayılır. */
  e: number;
  /** Joystick kodu (stickCode; 0 merkez). */
  d: number;
  state: PadState;
  at: number;
}

export function connectScreen(): ScreenGame {
  const standalone = window.parent === window;
  const startFns: ((p: GamePlayer[]) => void)[] = [];
  const playersFns: ((p: GamePlayer[]) => void)[] = [];
  const padFns: ((pid: string, s: Readonly<PadState>, pressed: readonly PadKey[]) => void)[] = [];
  const pauseFns: ((on: boolean) => void)[] = [];
  const settingsFns: ((s: Readonly<Settings>, prev: Readonly<Settings>) => void)[] = [];
  // Platform iframe'i ayar parametreleriyle açar; doğrudan açılışta elle verilir.
  let settings: Readonly<Settings> = Object.freeze(settingsFromQuery(new URLSearchParams(location.search), DEFAULT_SETTINGS));
  const setSettings = (v: unknown) => {
    const next = Object.freeze(normalizeSettings(v, settings));
    if (JSON.stringify(next) === JSON.stringify(settings)) return;
    const prev = settings;
    settings = next;
    for (const f of settingsFns) f(next, prev);
  };
  let audioOk = false;
  const audioFns: (() => void)[] = [];
  const unlockAudio = () => {
    if (audioOk) return;
    audioOk = true;
    for (const f of audioFns.splice(0)) f();
  };
  // Oyun çerçevesindeki ilk etkileşim (platformda üst sayfaya da haber verilir: o da sesini açar).
  onFirstGesture(() => {
    post({ pp: 'gesture' });
    unlockAudio();
  });
  const pads = new Map<string, PadSlot>();
  const sentCfg = new Map<string, string>();
  /** `pid|tuş` → doluluk basamağı: istenen, gönderilen ve son gönderim zamanı. */
  const fills = new Map<string, { want: number; sent: number; at: number }>();
  const post = (m: BridgeFromScreenGame) => {
    if (!standalone) window.parent.postMessage(m, '*');
  };

  /** Bir pad paketi işle: durum değiştiyse ya da sayaç arttıysa olay üret. */
  function feed(pid: string, bits: number, n: number[] | null, e = 0, d = 0) {
    const prev = pads.get(pid);
    const now = performance.now();
    const pressed: PadKey[] = [];
    const base = n && prev?.n && prev.e === e ? prev.n : null;
    for (let i = 0; i < PAD_KEYS.length; i++) {
      const was = prev ? (prev.bits >> i) & 1 : 0;
      const on = (bits >> i) & 1;
      const counted = !!(base && ((n![i] ?? 0) - (base[i] ?? 0) + 256) % 256 > 0);
      if (counted || (!was && on)) pressed.push(PAD_KEYS[i]);
    }
    if (prev && prev.bits === bits && !pressed.length) {
      prev.at = now;
      prev.d = d;
      if (n) {
        prev.n = n;
        prev.e = e;
      }
      return;
    }
    const slot: PadSlot = {
      bits,
      n: n ?? prev?.n ?? null,
      e: n ? e : (prev?.e ?? 0),
      d,
      state: padFromBits(bits),
      at: now,
    };
    pads.set(pid, slot);
    for (const f of padFns) f(pid, slot.state, pressed);
  }

  // Paketi kesilen pad bırakılmış sayılır (takılı kalan direksiyon/fren olmasın).
  setInterval(() => {
    const now = performance.now();
    for (const [pid, p] of pads) if ((p.bits || p.d) && now - p.at > PAD_STALE_MS) feed(pid, 0, p.n, p.e);
  }, 250);

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || standalone) return;
    const m = e.data as BridgeToScreenGame;
    if (!m || typeof m !== 'object' || !('pp' in m)) return;
    if (m.pp === 'init') {
      if (m.settings) setSettings(m.settings);
      if (m.audio) unlockAudio();
      startFns.forEach((f) => f(m.players));
    } else if (m.pp === 'settings') setSettings(m.settings);
    else if (m.pp === 'players') {
      // Ayrılanın ve bağlantısı kopanın padi bırakılır.
      for (const pid of pads.keys()) if (!m.players.some((p) => p.id === pid && !p.away)) feed(pid, 0, null);
      playersFns.forEach((f) => f(m.players));
    } else if (m.pp === 'pad') feed(m.pid, m.s | 0, Array.isArray(m.n) ? m.n : null, m.e | 0, m.d | 0);
    else if (m.pp === 'pause') pauseFns.forEach((f) => f(!!m.on));
    else if (m.pp === 'audio') unlockAudio();
  });

  if (!standalone) queueMicrotask(() => post({ pp: 'ready' }));

  const api: ScreenGame = {
    standalone,
    onStart: (f) => startFns.push(f),
    onPlayers: (f) => playersFns.push(f),
    onPad: (f) => padFns.push(f),
    pad: (pid) => pads.get(pid)?.state ?? PAD_NONE,
    stick(pid) {
      const p = pads.get(pid);
      if (!p) return stickFromCode(0);
      if (p.d) return stickFromCode(p.d);
      const x = (p.state.right ? 1 : 0) - (p.state.left ? 1 : 0);
      const y = (p.state.down ? 1 : 0) - (p.state.up ? 1 : 0);
      const l = Math.hypot(x, y) || 1;
      return { x: x / l, y: y / l };
    },
    setFill(pid, key, value) {
      const id = `${pid}|${key}`;
      // Yukarı yuvarlanmaz: 0 gerçekten boş, 1 gerçekten dolu.
      const want = Math.floor(Math.min(1, Math.max(0, value)) * FILL_STEPS + 1e-6);
      let f = fills.get(id);
      if (!f) fills.set(id, (f = { want, sent: -1, at: -Infinity }));
      f.want = want;
      const now = performance.now();
      if (f.want === f.sent || now - f.at < FILL_MS) return;
      f.sent = f.want;
      f.at = now;
      post({ pp: 'fill', to: pid, k: key, v: f.sent / FILL_STEPS });
    },
    setPad(pid, cfg) {
      const json = JSON.stringify(cfg);
      if (pid === '*') {
        if (sentCfg.get('*') === json && sentCfg.size === 1) return;
        sentCfg.clear();
      } else if (sentCfg.get(pid) === json) return;
      sentCfg.set(pid, json);
      post({ pp: 'setpad', to: pid, cfg });
    },
    vibrate(pid, p) {
      if (standalone) {
        if (!settings.vibration) return;
        try {
          navigator.vibrate?.(p);
        } catch {
          /* desteklenmiyor */
        }
        return;
      }
      post({ pp: 'buzz', to: pid, p });
    },
    onPause: (f) => pauseFns.push(f),
    settings: () => settings,
    onSettings: (f) => settingsFns.push(f),
    audioUnlocked: () => audioOk,
    onAudioUnlock(f) {
      if (audioOk) queueMicrotask(f);
      else audioFns.push(f);
    },
    end: (results) => post({ pp: 'end', results }),
    bindKeyboard(pid) {
      if (!standalone) return;
      let bits = 0;
      const n = PAD_KEYS.map(() => 0);
      const set = (code: string, on: boolean) => {
        const k = KEYBOARD[code];
        if (!k) return false;
        const i = PAD_KEYS.indexOf(k);
        const next = on ? bits | (1 << i) : bits & ~(1 << i);
        if (on && !(bits & (1 << i))) n[i] = (n[i] + 1) % 256;
        if (next !== bits) {
          bits = next;
          feed(pid, bits, [...n]);
        }
        return true;
      };
      addEventListener('keydown', (e) => {
        if (!e.repeat && set(e.code, true)) e.preventDefault();
      });
      addEventListener('keyup', (e) => set(e.code, false));
      addEventListener('blur', () => {
        bits = 0;
        feed(pid, 0, [...n]);
      });
      // Klavyede tuş tutulurken paket gelmez; bayat sayılmasın.
      setInterval(() => {
        const p = pads.get(pid);
        if (p) p.at = performance.now();
      }, 250);
    },
  };
  // Test kancası (uçtan uca testler oyunun SDK'dan ne okuduğuna bakar). Oyun kodu kullanmaz.
  (window as unknown as { __ppSdk?: ScreenGame }).__ppSdk = api;
  return api;
}
