// Oyun iframe köprüsü: platform ↔ ana ekran oyunu (postMessage).
import type { BridgeFromScreenGame, BridgeToScreenGame, GamePlayer } from '@pocketplay/protocol';

export interface GameFrameHandlers {
  players(): GamePlayer[];
  send(to: string, d: unknown): void;
  end(results: unknown): void;
}

export class GameFrame {
  readonly el: HTMLIFrameElement;
  private onMsg = (e: MessageEvent) => {
    if (e.source !== this.el.contentWindow) return;
    const m = e.data as BridgeFromScreenGame;
    if (!m || typeof m !== 'object') return;
    if (m.pp === 'ready') this.post({ pp: 'init', players: this.h.players() });
    else if (m.pp === 'send') this.h.send(m.to, m.d);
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
  input(pid: string, d: unknown) {
    this.post({ pp: 'input', pid, d });
  }
  message(pid: string, d: unknown) {
    this.post({ pp: 'msg', pid, d });
  }
  players(list: GamePlayer[]) {
    this.post({ pp: 'players', players: list });
  }
  destroy() {
    window.removeEventListener('message', this.onMsg);
    this.el.remove();
  }
}
