// Oyun iframe köprüsü: platform ↔ ana ekran oyunu (postMessage).
import {
  PAD_LAYOUTS,
  settingsToQuery,
  type BridgeFromScreenGame,
  type BridgeToScreenGame,
  type GamePlayer,
  type HandView,
  type PadLayout,
  type Settings,
} from '@pocketplay/protocol';

export interface GameFrameHandlers {
  players(): GamePlayer[];
  settings(): Settings;
  /** Oyun kumanda düzenini seçti (bilinmeyen değer buraya gelmez). */
  setPad(layout: PadLayout): void;
  buzz(to: string, p: number | number[]): void;
  /** Oyun bir oyuncunun elini verdi (null: kapat). Yalnız o oyuncuya gidebilir. */
  hand(to: string, hand: HandView | null): void;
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
    else if (m.pp === 'setpad' && PAD_LAYOUTS.includes(m.layout)) this.h.setPad(m.layout);
    else if (m.pp === 'buzz' && typeof m.to === 'string') this.h.buzz(m.to, m.p);
    else if (m.pp === 'hand' && typeof m.to === 'string' && (m.hand === null || Array.isArray(m.hand?.cards))) this.h.hand(m.to, m.hand);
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
    // Geliştirme parametresi: ana ekran `?test=1` ile açıldıysa oyuna da geçer (oyun yok sayabilir).
    const test = new URLSearchParams(location.search).get('test') === '1' ? '&test=1' : '';
    this.el.src = `${url}${url.includes('?') ? '&' : '?'}${settingsToQuery(settings)}${test}`;
    this.el.allow = 'autoplay; fullscreen';
    window.addEventListener('message', this.onMsg);
  }

  private post(m: BridgeToScreenGame) {
    this.el.contentWindow?.postMessage(m, '*');
  }
  pad(pid: string, s: number, n: number[], e: number, d: number) {
    this.post({ pp: 'pad', pid, s, n, e, d });
  }
  play(pid: string, card: number) {
    this.post({ pp: 'play', pid, card });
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
