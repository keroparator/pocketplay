// Oyun SDK'sı. Oyunlar platforma gömülmez: iframe içinde çalışır ve platformla
// yalnız bu SDK (postMessage) üzerinden konuşur.

import type {
  BridgeFromControllerGame,
  BridgeFromScreenGame,
  BridgeToControllerGame,
  BridgeToScreenGame,
  GamePlayer,
} from '@pocketplay/protocol';

export type { GamePlayer };

const inFrame = () => window.parent !== window;

// ------------------------------------------------------------ Ana ekran tarafı

export interface ScreenGame {
  /** Platform dışında (doğrudan açılmış) çalışıyor mu? Test/klavye modu için. */
  readonly standalone: boolean;
  onStart(fn: (players: GamePlayer[]) => void): void;
  onPlayers(fn: (players: GamePlayer[]) => void): void;
  /** Kumandadan gelen hızlı, kayıp olabilir girdi (en yenisi geçerli). */
  onInput(fn: (pid: string, d: any) => void): void;
  /** Kumandadan gelen güvenilir mesaj. */
  onMessage(fn: (pid: string, d: any) => void): void;
  send(pid: string, d: unknown): void;
  broadcast(d: unknown): void;
  /** Oyunu bitirir, platform menüye döner. */
  end(results?: unknown): void;
}

export function connectScreen(): ScreenGame {
  const start: ((p: GamePlayer[]) => void)[] = [];
  const playersFns: ((p: GamePlayer[]) => void)[] = [];
  const inputFns: ((pid: string, d: any) => void)[] = [];
  const msgFns: ((pid: string, d: any) => void)[] = [];
  const post = (m: BridgeFromScreenGame) => window.parent.postMessage(m, '*');

  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const m = e.data as BridgeToScreenGame;
    if (!m || typeof m !== 'object' || !('pp' in m)) return;
    if (m.pp === 'init') start.forEach((f) => f(m.players));
    else if (m.pp === 'players') playersFns.forEach((f) => f(m.players));
    else if (m.pp === 'input') inputFns.forEach((f) => f(m.pid, m.d));
    else if (m.pp === 'msg') msgFns.forEach((f) => f(m.pid, m.d));
  });

  const standalone = !inFrame();
  if (!standalone) queueMicrotask(() => post({ pp: 'ready' }));

  return {
    standalone,
    onStart: (f) => start.push(f),
    onPlayers: (f) => playersFns.push(f),
    onInput: (f) => inputFns.push(f),
    onMessage: (f) => msgFns.push(f),
    send: (pid, d) => !standalone && post({ pp: 'send', to: pid, d }),
    broadcast: (d) => !standalone && post({ pp: 'send', to: '*', d }),
    end: (results) => !standalone && post({ pp: 'end', results }),
  };
}

// ------------------------------------------------------------ Kumanda tarafı

export interface ControllerGame {
  readonly standalone: boolean;
  onStart(fn: (me: GamePlayer) => void): void;
  onMessage(fn: (d: any) => void): void;
  /** Hızlı girdi (sürekli durum). Kaybolabilir; değişince ve periyodik gönder. */
  input(d: unknown): void;
  /** Güvenilir mesaj (tek seferlik basışlar). */
  send(d: unknown): void;
  /**
   * Telefonu titret (navigator.vibrate biçimi). Platform içinde üst sayfa titretir; Chrome,
   * kullanıcının henüz dokunmadığı iframe'in titreşimini engellediği için doğrudan çağırma.
   */
  vibrate(p: number | number[]): void;
}

export function connectController(): ControllerGame {
  const start: ((me: GamePlayer) => void)[] = [];
  const msgFns: ((d: any) => void)[] = [];
  const post = (m: BridgeFromControllerGame) => window.parent.postMessage(m, '*');
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent) return;
    const m = e.data as BridgeToControllerGame;
    if (!m || typeof m !== 'object' || !('pp' in m)) return;
    if (m.pp === 'init') start.forEach((f) => f(m.me));
    else if (m.pp === 'msg') msgFns.forEach((f) => f(m.d));
  });
  const standalone = !inFrame();
  if (!standalone) queueMicrotask(() => post({ pp: 'ready' }));
  return {
    standalone,
    onStart: (f) => start.push(f),
    onMessage: (f) => msgFns.push(f),
    input: (d) => !standalone && post({ pp: 'input', d }),
    send: (d) => !standalone && post({ pp: 'send', d }),
    vibrate: (p) => {
      if (!standalone) return post({ pp: 'buzz', p });
      try {
        navigator.vibrate?.(p);
      } catch {
        /* desteklenmiyor */
      }
    },
  };
}
