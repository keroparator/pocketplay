// Roket Ralli — ortak kumanda adaptörü (ince katman, fizik/eşya mantığı yok).
// Girdi: ←→ direksiyon (steer -1/0/1), B fren (drift = B + yön, fizik tarafında), A eşya
// (eşya yoksa basış boşa gider). Menü fazlarında (seçim, kupa ara tablosu, sonuç) yöneticinin
// basışları oyun menüsüne gider; açılış turunda yöneticinin A'sı (B de) turu atlar.
// Çıkış: kumanda düzeni (sürüşte yalnız büyük ← / →, menülerde 8 yön; A/B hep aynı görünür,
// oyun söndürmez) ve oyuncu olaylarından titreşim.
import type { PadConfig, ScreenGame } from '@pocketplay/sdk';
import type { PadState, ScreenMsg } from '../protocol';
import type { Car } from './physics';
import type { Menu } from './menu';

/** Doğrudan açılışta klavyenin bağlandığı oyuncu (insan aracı varsa onun kimliği). */
export const KEYBOARD_ID = 'k1';

export interface PadsCtx {
  car(id: string): Car | undefined;
  /** Oyunun iç fazı (select, intro, countdown, race, standings, results, done). */
  phase(): string;
  isAdmin(pid: string): boolean;
  useItem(c: Car | undefined): void;
  menu: Menu;
  pause(on: boolean): void;
  /** Açılış turunu atla (yalnız yönetici). */
  skipIntro(): void;
}

const DRIVE: PadConfig = { dpad: 'lr' };
const MENU: PadConfig = { dpad: '8way' };

/**
 * Oyuncu durumu → kumanda düzeni. Pist/mod seçimi ↑↓ ister: 8 yön. Açılış turu, geri sayım ve
 * yarış (izleyen ve bitiren dahil, düzen yarış boyunca oynamasın) sol / sağ.
 */
export function padConfig(st: PadState): PadConfig {
  return st.phase === 'select' || st.phase === 'results' ? MENU : DRIVE;
}

/** Oyuncu olayı → titreşim deseni (önceki kumandadakiyle aynı). */
function buzzFor(m: ScreenMsg): number | number[] | null {
  if (m.hit) return [60, 40, 120];
  if (m.fin) return [40, 40, 40, 40, 200];
  if (m.last) return [30, 60, 30];
  if (m.got) return 40;
  if (m.land) return 35;
  return null;
}

export function createPads(sdk: ScreenGame, ctx: PadsCtx) {
  sdk.onPad((pid, _state, pressed) => {
    if (!pressed.length) return;
    const phase = ctx.phase();
    if (phase === 'select' || phase === 'results' || phase === 'standings') {
      if (ctx.isAdmin(pid)) ctx.menu.press(pressed);
    } else if (phase === 'intro') {
      if (ctx.isAdmin(pid) && (pressed.includes('a') || pressed.includes('b'))) ctx.skipIntro();
    } else if (pressed.includes('a')) ctx.useItem(ctx.car(pid));
  });
  sdk.onPause(ctx.pause);
  if (sdk.standalone) sdk.bindKeyboard(KEYBOARD_ID);

  return {
    /** Her simülasyon adımının başında: insan araçlarının girdisi pad durumundan. */
    apply(cars: Car[], now: number) {
      for (const c of cars) {
        if (c.bot || c.away) continue;
        const p = sdk.pad(c.id);
        c.inS = (p.right ? 1 : 0) - (p.left ? 1 : 0);
        c.inB = p.b;
        c.inAt = now; // bayat pad SDK'da bırakılır
      }
    },
    /** Oyuncu durumunu kumandaya yansıt (SDK aynı ayarı tekrar göndermez). */
    show(id: string, st: PadState) {
      sdk.setPad(id, padConfig(st));
    },
    /** Oyuncu olayı (isabet, kutu, iniş, son tur, bitiş). */
    event(id: string, m: ScreenMsg) {
      const p = buzzFor(m);
      if (p) sdk.vibrate(id, p);
    },
  };
}
