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
  controllerUrl?: string;
}

export type NavKey = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back';

/** Host → kumanda */
export type HostMsg =
  | {
      t: 'state';
      phase: Phase;
      you: string;
      code: string;
      players: PlayerInfo[];
      menu?: { selected: number; games: Pick<GameEntry, 'id' | 'title' | 'available' | 'kind'>[] };
      game?: { id: string; title: string; controllerUrl: string };
      starting?: boolean;
    }
  | { t: 'notice'; text: string }
  | { t: 'g'; d: unknown }
  | { t: 'pi'; ts: number }
  /** Test modu: bu kumandanın ana ekranda ölçülen gecikmesi. */
  | { t: 'rtt'; ms: number; link: LinkKind }
  /** Titreşim deseni (ms listesi, navigator.vibrate biçimi). */
  | { t: 'buzz'; p: number[] };

/** Kumanda → host */
export type CtrlMsg =
  | { t: 'ready'; v: boolean }
  | { t: 'nav'; k: NavKey }
  | { t: 'g'; d: unknown }
  | { t: 'gi'; d: unknown }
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
  /** Odanın yöneticisi (ör. oyun içi seçimleri o yapar). */
  admin?: boolean;
}

export type BridgeToScreenGame =
  | { pp: 'init'; players: GamePlayer[] }
  | { pp: 'players'; players: GamePlayer[] }
  | { pp: 'input'; pid: string; d: unknown }
  | { pp: 'msg'; pid: string; d: unknown };

export type BridgeFromScreenGame =
  | { pp: 'ready' }
  | { pp: 'send'; to: string; d: unknown }
  | { pp: 'end'; results?: unknown };

export type BridgeToControllerGame =
  | { pp: 'init'; me: GamePlayer }
  | { pp: 'msg'; d: unknown };

export type BridgeFromControllerGame =
  | { pp: 'ready' }
  | { pp: 'input'; d: unknown }
  | { pp: 'send'; d: unknown }
  /** Titreşimi üst sayfa yapsın: Chrome, dokunulmamış iframe'in titreşimini engelliyor. */
  | { pp: 'buzz'; p: number | number[] };
