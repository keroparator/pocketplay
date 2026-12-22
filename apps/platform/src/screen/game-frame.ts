// Oyun iframe köprüsü: platform ↔ ana ekran oyunu (postMessage).
import {
  settingsToQuery,
  type BridgeFromScreenGame,
  type BridgeToScreenGame,
  type GamePlayer,
  type PadConfig,
  type Settings,
} from '@pocketplay/protocol';

export interface GameFrameHandlers {
  players(): GamePlayer[];
  settings(): Settings;
  /** Oyun bir oyuncunun (ya da '*' herkesin) kumanda görünümünü bildirdi. */
  setPad(to: string, cfg: PadConfig): void;
  /** Oyun bir düğmenin doluluğunu bildirdi (0-1). */
  fill(to: string, k: 'a' | 'b', v: number): void;
  buzz(to: string, p: number | number[]): void;
  end(results: unknown): void;
  /** Ana ekranda kullanıcı etkileşimi oldu mu (ses başlatılabilir mi). */
  audio(): boolean;
  /** Oyun çerçevesinde ilk etkileşim (tıklama iframe'e düştü). */
  gesture(): void;
}

export class GameFrame {
  readonly el: HTMLIFrameElement;
  private onMsg = (e: MessageEvent) => {
    if (e.source !== this.el.contentWindow) return;
    const m = e.data as BridgeFromScreenGame;
    if (!m || typeof m !== 'object') return;
    if (m.pp === 'ready') this.post({ pp: 'init', players: this.h.players(), settings: this.h.settings(), audio: this.h.audio() });
    else if (m.pp === 'setpad' && typeof m.to === 'string' && m.cfg && typeof m.cfg === 'object') this.h.setPad(m.to, m.cfg);
    else if (m.pp === 'fill' && typeof m.to === 'string' && (m.k === 'a' || m.k === 'b') && Number.isFinite(m.v)) this.h.fill(m.to, m.k, m.v);
    else if (m.pp === 'buzz' && typeof m.to === 'string') this.h.buzz(m.to, m.p);
    else if (m.pp === 'end') this.h.end(m.results);
    else if (m.pp === 'gesture') this.h.gesture();
  };

  /** settings: açılıştaki ayarlar adres parametresi olarak da gider (oyun ilk satırından okur). */
  constructor(
    url: string,
    settings: Settings,
    private h: GameFrameHandlers,
  ) {
    this.el = document.createElement('iframe');
    this.el.src = `${url}${url.includes('?') ? '&' : '?'}${settingsToQuery(settings)}`;
    this.el.allow = 'autoplay; fullscreen';
    window.addEventListener('message', this.onMsg);
  }

  private post(m: BridgeToScreenGame) {
    this.el.contentWindow?.postMessage(m, '*');
  }
  pad(pid: string, s: number, n: number[], e: number, d: number) {
    this.post({ pp: 'pad', pid, s, n, e, d });
  }
  pause(on: boolean) {
    this.post({ pp: 'pause', on });
  }
  settings(s: Settings) {
    this.post({ pp: 'settings', settings: s });
  }
  /** Ana ekranda ilk etkileşim oldu: oyun sesini başlatabilir. */
  audio() {
    this.post({ pp: 'audio' });
  }
  players(list: GamePlayer[]) {
    this.post({ pp: 'players', players: list });
  }
  destroy() {
    window.removeEventListener('message', this.onMsg);
    this.el.remove();
  }
}
