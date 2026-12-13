// Oyun iframe köprüsü: platform ↔ ana ekran oyunu (postMessage).
import type { BridgeFromScreenGame, BridgeToScreenGame, GamePlayer, PadConfig } from '@pocketplay/protocol';

export interface GameFrameHandlers {
  players(): GamePlayer[];
  /** Oyun bir oyuncunun (ya da '*' herkesin) kumanda görünümünü bildirdi. */
  setPad(to: string, cfg: PadConfig): void;
  buzz(to: string, p: number | number[]): void;
  end(results: unknown): void;
}

export class GameFrame {
  readonly el: HTMLIFrameElement;
  private onMsg = (e: MessageEvent) => {
    if (e.source !== this.el.contentWindow) return;
    const m = e.data as BridgeFromScreenGame;
    if (!m || typeof m !== 'object') return;
    if (m.pp === 'ready') this.post({ pp: 'init', players: this.h.players() });
    else if (m.pp === 'setpad' && typeof m.to === 'string' && m.cfg && typeof m.cfg === 'object') this.h.setPad(m.to, m.cfg);
    else if (m.pp === 'buzz' && typeof m.to === 'string') this.h.buzz(m.to, m.p);
    else if (m.pp === 'end') this.h.end(m.results);
  };

  constructor(
    url: string,
    private h: GameFrameHandlers,
  ) {
    this.el = document.createElement('iframe');
    this.el.src = url;
    this.el.allow = 'autoplay; fullscreen';
    window.addEventListener('message', this.onMsg);
  }

  private post(m: BridgeToScreenGame) {
    this.el.contentWindow?.postMessage(m, '*');
  }
  pad(pid: string, s: number, n: number[], e: number) {
    this.post({ pp: 'pad', pid, s, n, e });
  }
  pause(on: boolean) {
    this.post({ pp: 'pause', on });
  }
  players(list: GamePlayer[]) {
    this.post({ pp: 'players', players: list });
  }
  destroy() {
    window.removeEventListener('message', this.onMsg);
    this.el.remove();
  }
}
