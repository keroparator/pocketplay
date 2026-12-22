// Platform protokolü: ana ekran (host) ile kumanda (controller) arasındaki mesajlar.
// Oyunlar bu mesajları doğrudan görmez; SDK üzerinden konuşur.

export const MAX_PLAYERS = 8;

export const PLAYER_COLORS = [
  // Vurgu rengiyle (mercan #ff5a36) karışmayacak şekilde seçildi.
  '#4cc9f0', '#ffd23f', '#3ddc97', '#b388ff',
  '#f25c78', '#5b8cff', '#ff9ecd', '#9be15d',
];

/** Renk uzaklığı ("redmean" yaklaşımı: düz RGB'den göze daha yakın, ucuz). */
function colorDist(a: string, b: string): number {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const r = (p(a, 0) + p(b, 0)) / 2;
  const dr = p(a, 0) - p(b, 0);
  const dg = p(a, 1) - p(b, 1);
  const db = p(a, 2) - p(b, 2);
  return Math.sqrt((2 + r / 256) * dr * dr + 4 * dg * dg + (2 + (255 - r) / 256) * db * db);
}

/**
 * Boştaki renklerden `pref`e en yakını (pref boşsa kendisi). pref palet dışıysa/verilmediyse
 * palet sırasındaki ilk boş renk. Hepsi doluysa undefined.
 */
export function pickColor(used: Iterable<string>, pref?: string | null): string | undefined {
  const taken = new Set(used);
  const free = PLAYER_COLORS.filter((c) => !taken.has(c));
  if (!free.length) return undefined;
  if (!pref || !PLAYER_COLORS.includes(pref)) return free[0];
  // Eşit uzaklıkta palet sırası (filter sırayı korur, sort kararlı).
  return [...free].sort((x, y) => colorDist(pref, x) - colorDist(pref, y))[0];
}

// ------------------------------------------------------------ ayarlar

/** Grafik kalitesi; otomatik geçiş yok, yalnız ayarlardan elle. */
export type GraphicsQuality = 'high' | 'low';

/** Platform ayarları (ana ekran tarayıcısında saklanır, oyunlara SDK ile gider). */
export interface Settings {
  quality: GraphicsQuality;
  sound: boolean;
  /** Kapalıyken platform titreşimi yutar (oyunun bilmesi gerekmez). */
  vibration: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({ quality: 'high', sound: true, vibration: true });

/** Gelen değeri doğrular; eksik/bozuk alan varsayılana (ya da `base`e) düşer. */
export function normalizeSettings(v: unknown, base: Readonly<Settings> = DEFAULT_SETTINGS): Settings {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof Settings, unknown>>;
  return {
    quality: o.quality === 'low' || o.quality === 'high' ? o.quality : base.quality,
    sound: typeof o.sound === 'boolean' ? o.sound : base.sound,
    vibration: typeof o.vibration === 'boolean' ? o.vibration : base.vibration,
  };
}

/**
 * Adres parametreleri: `quality=low|high`, `sound=0|1`, `vibration=0|1`. Platform oyun iframe'ini
 * bunlarla açar (oyun ilk satırından doğru ayarı görür); doğrudan açılışta elle verilebilir.
 */
export function settingsFromQuery(q: URLSearchParams, base: Readonly<Settings> = DEFAULT_SETTINGS): Settings {
  const bool = (k: string, d: boolean) => {
    const v = q.get(k);
    return v === '0' || v === 'false' || v === 'off' ? false : v === '1' || v === 'true' || v === 'on' ? true : d;
  };
  const ql = q.get('quality');
  return {
    quality: ql === 'low' || ql === 'high' ? ql : base.quality,
    sound: bool('sound', base.sound),
    vibration: bool('vibration', base.vibration),
  };
}

export function settingsToQuery(s: Readonly<Settings>): string {
  return `quality=${s.quality}&sound=${s.sound ? 1 : 0}&vibration=${s.vibration ? 1 : 0}`;
}

export type Phase = 'lobby' | 'menu' | 'game' | 'test' | 'settings';

/** Oda kodu: 4 haneli rakam (PIN). */
export const CODE_RE = /^\d{4}$/;

/** Bağlantıyı canlı tutma: ham metin, sunucu otomatik 'pong' döner (DO uyanmaz). */
export const KEEPALIVE_PING = 'ping';
export const KEEPALIVE_PONG = 'pong';
export const KEEPALIVE_MS = 25_000;

/** İsim karşılaştırması (aynı isim kontrolü). */
export const nameKey = (s: string) => s.trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ');

/** Bağlantının o an kullandığı yol. */
export type LinkKind = 'connecting' | 'p2p' | 'relay';

export interface PlayerInfo {
  id: string;
  name: string;
  color: string;
  ready: boolean;
  admin: boolean;
  connected: boolean;
  link: LinkKind;
  rtt: number | null;
}

export interface GameEntry {
  id: string;
  title: string;
  tagline: string;
  accent: string;
  available: boolean;
  /** 'tool' platformun kendi aracıdır (ör. bağlantı testi), iframe açmaz. */
  kind?: 'game' | 'tool';
  /** Ör. "2–8 oyuncu" */
  players?: string;
  /** Kısa özellik etiketleri (ör. ["Kupa Modu"]). */
  badges?: string[];
  /** 16:9 kapak görseli yolu (ör. "/covers/racer.webp"). */
  cover?: string;
  screenUrl?: string;
}

export type NavKey = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back';

// ------------------------------------------------------------ ortak kumanda (pad)

/** Ortak kumandanın tuşları. Sıra kablo biçimindeki bit sırasıdır; değiştirme. */
export const PAD_KEYS = ['up', 'down', 'left', 'right', 'a', 'b'] as const;
export type PadKey = (typeof PAD_KEYS)[number];
export type PadState = Record<PadKey, boolean>;

/**
 * Kumandanın sol tarafı (yön parçası).
 * - `'8way'`: 8 yönlü D-pad (varsayılan; platform menüsü ve ayarlar hep bu).
 * - `'lr'`: yalnız iki büyük düğme, sol ← / sağ →; ↑ ↓ bitleri gelmez. İkisine birden basılabilir.
 * - `'stick'`: analog joystick (yön + şiddet, `stickCode`); parmağın bastığı yer merkez olur.
 */
export const PAD_LAYOUTS = ['8way', 'lr', 'stick'] as const;
export type PadLayout = (typeof PAD_LAYOUTS)[number];

/** Platformun çizdiği hazır düğme simgeleri (oyun kod/HTML göndermez, adını söyler). */
export const PAD_ICONS = ['drop', 'roll'] as const;
export type PadIcon = (typeof PAD_ICONS)[number];
export const PAD_SIZES = ['sm', 'md', 'lg'] as const;
export type PadSize = (typeof PAD_SIZES)[number];
/** Düğme yazısı en fazla bu kadar harf (telefonda 14px altına inmeden sığar). */
export const PAD_LABEL_MAX = 9;

/** Bir düğmenin görünüşü; hiçbiri verilmezse harfi (A / B) yazar. Maç içinde değiştirilmez. */
export interface PadButton {
  icon?: PadIcon;
  label?: string;
  /** Varsayılan `'md'`. */
  size?: PadSize;
}

/** Düğmelerde gösterilen doluluk (0-1; ör. kalan su). */
export type PadFill = Partial<Record<'a' | 'b', number>>;

/** Oyunun bir oyuncunun kumandası için bildirdiği düzen. Her çağrı öncekinin yerine geçer. */
export interface PadConfig {
  /** Yön parçası (verilmezse `'8way'`). */
  dpad?: PadLayout;
  a?: PadButton;
  b?: PadButton;
}

function normalizeButton(v: unknown): PadButton | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const b: PadButton = {};
  if (PAD_ICONS.includes(o.icon as PadIcon)) b.icon = o.icon as PadIcon;
  if (typeof o.label === 'string' && o.label.trim()) b.label = o.label.trim().slice(0, PAD_LABEL_MAX);
  if (PAD_SIZES.includes(o.size as PadSize)) b.size = o.size as PadSize;
  return Object.keys(b).length ? b : undefined;
}

/** Oyundan gelen kumanda ayarını süzer: yalnız bilinen parçalar geçer. */
export function normalizePad(v: unknown): PadConfig {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const cfg: PadConfig = {};
  if (o.dpad !== '8way' && PAD_LAYOUTS.includes(o.dpad as PadLayout)) cfg.dpad = o.dpad as PadLayout;
  const a = normalizeButton(o.a);
  const b = normalizeButton(o.b);
  if (a) cfg.a = a;
  if (b) cfg.b = b;
  return cfg;
}

// Joystick kablo biçimi: tek küçük sayı. 0 = merkez; yoksa 1 + yön (0..31, 0 = sağ, saat yönünde)
// + 32 × kademe (0..2). Kademeli olduğu için parmak titremesi yeni paket üretmez.
export const STICK_DIRS = 32;
/** Kademelerin şiddeti (0-1). */
export const STICK_LEVELS = [0.4, 0.7, 1] as const;
const STICK_MAX = STICK_DIRS * STICK_LEVELS.length;

export const stickCode = (dir: number, level: number) => 1 + (((dir % STICK_DIRS) + STICK_DIRS) % STICK_DIRS) + STICK_DIRS * level;

/** Joystick: uzunluğu 0-1 olan yön (x sağ, y aşağı; ekran yönü). */
export interface Stick {
  x: number;
  y: number;
}

export function stickFromCode(code: number): Stick {
  if (!(code >= 1 && code <= STICK_MAX)) return { x: 0, y: 0 };
  const i = Math.floor(code) - 1;
  const a = ((i % STICK_DIRS) / STICK_DIRS) * Math.PI * 2;
  const m = STICK_LEVELS[Math.floor(i / STICK_DIRS)];
  return { x: Math.cos(a) * m, y: Math.sin(a) * m };
}

export const padBits = (s: PadState) => PAD_KEYS.reduce((m, k, i) => (s[k] ? m | (1 << i) : m), 0);
export const padFromBits = (bits: number): PadState =>
  Object.fromEntries(PAD_KEYS.map((k, i) => [k, !!(bits & (1 << i))])) as PadState;
export const PAD_NONE: PadState = padFromBits(0);

/** Host → kumanda */
export type HostMsg =
  | {
      t: 'state';
      phase: Phase;
      you: string;
      code: string;
      players: PlayerInfo[];
      menu?: {
        selected: number;
        games: Pick<GameEntry, 'id' | 'title' | 'tagline' | 'accent' | 'available' | 'kind'>[];
      };
      /** Platform ayarları (telefon titreşimi buna uyar). */
      settings?: Settings;
      game?: { id: string; title: string };
      /** Oyun yönetici tarafından duraklatıldı (sistem menüsü açık). */
      paused?: boolean;
      /** Oyunun bu kumanda için bildirdiği düzen (yoksa 8 yönlü D-pad). */
      pad?: PadConfig;
      /** Düğmelerin son doluluğu (yeniden bağlanan telefon için). */
      fill?: PadFill;
      starting?: boolean;
    }
  | { t: 'notice'; text: string }
  /** Düğme doluluğu değişti (seyrek; bkz. SDK setFill). */
  | { t: 'fill'; k: 'a' | 'b'; v: number }
  | { t: 'pi'; ts: number }
  /** Test modu: bu kumandanın ana ekranda ölçülen gecikmesi. */
  | { t: 'rtt'; ms: number; link: LinkKind }
  /** Titreşim deseni (ms listesi, navigator.vibrate biçimi). */
  | { t: 'buzz'; p: number[] };

/** Kumanda → host */
export type CtrlMsg =
  | { t: 'ready'; v: boolean }
  /** Lobide/menüde renk isteği (PLAYER_COLORS'tan). Alınmışsa host reddeder, eski renk kalır. */
  | { t: 'color'; c: string }
  | { t: 'nav'; k: NavKey }
  /**
   * Pad durumu (hızlı kanal, kayıp olabilir): s = basılı tuşlar (PAD_KEYS bitleri),
   * n = tuş başına basış sayacı (mod 256). Sayaç, iki paket arasında basılıp bırakılan
   * kısa basışların kaybolmamasını sağlar. e = sayfa açılışına özgü rastgele sayı (sayfa
   * yenilenip sayaç sıfırlanınca sahte basış sayılmasın). d = joystick (stickCode, 0 merkez).
   * Değişince ve oyunda düzenli gönderilir.
   */
  | { t: 'pad'; s: number; n: number[]; e: number; d?: number }
  /** Sistem tuşu (yalnız yönetici, oyunda): menüyü aç (duraklat), devam, menüye dön. */
  | { t: 'sys'; a: 'open' | 'resume' | 'exit' }
  | { t: 'po'; ts: number }
  /** Yönetici: oyuncuyu odadan çıkar. */
  | { t: 'kick'; pid: string }
  /** Kumanda P2P'yi yeniden kurmak istiyor (arka plandan dönüş vb.). */
  | { t: 'relink' }
  /** Test modu: dokunma (0..1 normalize) — hızlı kanal. */
  | { t: 'tap'; x: number; y: number }
  /** Test modu (yönetici): herkesi titret. */
  | { t: 'buzzall' }
  /** Test modu: cihaz bilgisi. */
  | { t: 'dev'; info: DeviceInfo };

export interface DeviceInfo {
  w: number;
  h: number;
  dpr: number;
  ua: string;
  vibrate: boolean;
  touch: boolean;
}

/** WebRTC eşleştirme verisi (offer/answer/ICE). */
export interface SigData {
  sdp?: RTCSessionDescriptionInit;
  ice?: RTCIceCandidateInit;
}

/** Oyun iframe'i ile platform arasındaki köprü (postMessage). */
export interface GamePlayer {
  id: string;
  name: string;
  color: string;
  /** Odanın yöneticisi (oyun içi menüyü o gezer). */
  admin?: boolean;
  /** Bağlantısı koptu, kısa süre geri dönmesi bekleniyor. Oyun yerini korur (ör. aracını bot sürer). */
  away?: boolean;
}

export type BridgeToScreenGame =
  /** audio: ana ekranda kullanıcı etkileşimi oldu, oyun sesi başlatabilir. */
  | { pp: 'init'; players: GamePlayer[]; settings?: Settings; audio?: boolean }
  /** Ana ekranda ilk kullanıcı etkileşimi (tarayıcı ancak bundan sonra ses çalar). */
  | { pp: 'audio' }
  /** Platform ayarları değişti. */
  | { pp: 'settings'; settings: Settings }
  | { pp: 'players'; players: GamePlayer[] }
  /** Bir oyuncunun pad paketi (CtrlMsg 'pad' ile aynı alanlar). */
  | { pp: 'pad'; pid: string; s: number; n: number[]; e: number; d: number }
  /** Yönetici sistem menüsünü açtı/kapattı. */
  | { pp: 'pause'; on: boolean };

export type BridgeFromScreenGame =
  | { pp: 'ready' }
  | { pp: 'setpad'; to: string; cfg: PadConfig }
  | { pp: 'fill'; to: string; k: 'a' | 'b'; v: number }
  | { pp: 'buzz'; to: string; p: number | number[] }
  | { pp: 'end'; results?: unknown }
  /** Oyun çerçevesinde kullanıcı etkileşimi oldu (platform da sesini açar, göstergeyi kaldırır). */
  | { pp: 'gesture' };
