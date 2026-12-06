// Platform protokolü: ana ekran (host) ile kumanda (controller) arasındaki mesajlar.
// Oyunlar bu mesajları doğrudan görmez; SDK üzerinden konuşur.

export const MAX_PLAYERS = 8;

export const PLAYER_COLORS = [
  '#ff5a5f', '#3fa7ff', '#ffd23f', '#3ddc97',
  '#b388ff', '#ff9f43', '#ff6ec7', '#9be15d',
];

export type Phase = 'lobby' | 'menu' | 'game';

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
      menu?: { selected: number; games: Pick<GameEntry, 'id' | 'title' | 'available'>[] };
      game?: { id: string; title: string; controllerUrl: string };
      starting?: boolean;
    }
  | { t: 'notice'; text: string }
  | { t: 'g'; d: unknown }
  | { t: 'pi'; ts: number };

/** Kumanda → host */
export type CtrlMsg =
  | { t: 'ready'; v: boolean }
  | { t: 'nav'; k: NavKey }
  | { t: 'g'; d: unknown }
  | { t: 'gi'; d: unknown }
  | { t: 'po'; ts: number };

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
  | { pp: 'send'; d: unknown };
