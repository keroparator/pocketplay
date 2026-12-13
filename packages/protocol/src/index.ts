// Platform protokolü: ana ekran (host) ile kumanda (controller) arasındaki mesajlar.
// Oyunlar bu mesajları doğrudan görmez; SDK üzerinden konuşur.

export const MAX_PLAYERS = 8;

export const PLAYER_COLORS = [
  // Vurgu rengiyle (mercan #ff5a36) karışmayacak şekilde seçildi.
  '#4cc9f0', '#ffd23f', '#3ddc97', '#b388ff',
  '#f25c78', '#5b8cff', '#ff9ecd', '#9be15d',
];

export type Phase = 'lobby' | 'menu' | 'game' | 'test';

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
  screenUrl?: string;
}

export type NavKey = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back';

// ------------------------------------------------------------ ortak kumanda (pad)

/** Ortak kumandanın tuşları. Sıra kablo biçimindeki bit sırasıdır; değiştirme. */
export const PAD_KEYS = ['up', 'down', 'left', 'right', 'a', 'b'] as const;
export type PadKey = (typeof PAD_KEYS)[number];
export type PadState = Record<PadKey, boolean>;

/** A/B tuşunda gösterilebilen düz, tek renk ikonlar (platform çizer). */
export type PadIcon = 'rocket' | 'shield' | 'turbo' | 'brake';

export interface PadFace {
  icon?: PadIcon;
  /** Kısa etiket (ikon yoksa harfin yerine). */
  label?: string;
}

/**
 * Oyunun bir oyuncunun kumandası için bildirdiği görünüm. Düzen değişmez; oyun yalnız hangi
 * tuşların açık olduğunu ve A/B yüzünü söyler. Her çağrı öncekinin yerine geçer.
 */
export interface PadConfig {
  /** Verilmeyen tuş açıktır. false = sönük, basışı oyuna gitmez. */
  enabled?: Partial<PadState>;
  a?: PadFace;
  b?: PadFace;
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
      menu?: { selected: number; games: Pick<GameEntry, 'id' | 'title' | 'available' | 'kind'>[] };
      game?: { id: string; title: string };
      /** Oyun yönetici tarafından duraklatıldı (sistem menüsü açık). */
      paused?: boolean;
      /** Oyunun bu kumanda için bildirdiği görünüm (yoksa her tuş açık, harfler). */
      pad?: PadConfig;
      starting?: boolean;
    }
  | { t: 'notice'; text: string }
  | { t: 'pi'; ts: number }
  /** Test modu: bu kumandanın ana ekranda ölçülen gecikmesi. */
  | { t: 'rtt'; ms: number; link: LinkKind }
  /** Titreşim deseni (ms listesi, navigator.vibrate biçimi). */
  | { t: 'buzz'; p: number[] };

/** Kumanda → host */
export type CtrlMsg =
  | { t: 'ready'; v: boolean }
  | { t: 'nav'; k: NavKey }
  /**
   * Pad durumu (hızlı kanal, kayıp olabilir): s = basılı tuşlar (PAD_KEYS bitleri),
   * n = tuş başına basış sayacı (mod 256). Sayaç, iki paket arasında basılıp bırakılan
   * kısa basışların kaybolmamasını sağlar. e = sayfa açılışına özgü rastgele sayı (sayfa
   * yenilenip sayaç sıfırlanınca sahte basış sayılmasın). Değişince ve oyunda düzenli gönderilir.
   */
  | { t: 'pad'; s: number; n: number[]; e: number }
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
}

export type BridgeToScreenGame =
  | { pp: 'init'; players: GamePlayer[] }
  | { pp: 'players'; players: GamePlayer[] }
  /** Bir oyuncunun pad paketi (CtrlMsg 'pad' ile aynı alanlar). */
  | { pp: 'pad'; pid: string; s: number; n: number[]; e: number }
  /** Yönetici sistem menüsünü açtı/kapattı. */
  | { pp: 'pause'; on: boolean };

export type BridgeFromScreenGame =
  | { pp: 'ready' }
  | { pp: 'setpad'; to: string; cfg: PadConfig }
  | { pp: 'buzz'; to: string; p: number | number[] }
  | { pp: 'end'; results?: unknown };
