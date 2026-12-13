// Roket Ralli — ana ekrandaki oyun menüsü (pist seçimi ve sonuç). Yönetici ortak kumandayla
// gezer: ↑↓ satır, ←→ değer, A seç. Satırlar: pist, botlar (platformda), BAŞLA.
// Yeni satır (ör. Paket 6 "Tek yarış / Kupa") ROWS'a eklenir ve hud.showSelect'te çizilir.
import type { PadKey } from '@pocketplay/sdk';

export type MenuRow = 'track' | 'bots' | 'start';

export interface MenuCtx {
  phase(): string;
  /** Bot satırı gösterilsin mi (platformda evet; doğrudan açılışta bot sayısı adresten). */
  hasBots: boolean;
  track(dir: -1 | 1): void;
  toggleBots(): void;
  start(): void;
  again(): void;
  /** Odak değişti, seçim ekranını yeniden çiz. */
  redraw(): void;
}

export function createMenu(ctx: MenuCtx) {
  const rows = (): MenuRow[] => (ctx.hasBots ? ['track', 'bots', 'start'] : ['track', 'start']);
  let focus = 0;

  return {
    /** Odaktaki satır. */
    get row(): MenuRow {
      const list = rows();
      return list[Math.min(focus, list.length - 1)];
    },
    /** Seçim ekranına her dönüşte odak pistte başlar. */
    reset() {
      focus = 0;
    },
    /** Yöneticinin basışları (menü fazlarında). */
    press(pressed: readonly PadKey[]) {
      const phase = ctx.phase();
      if (phase === 'results') {
        if (pressed.includes('a')) ctx.again();
        return;
      }
      if (phase !== 'select') return;
      for (const k of pressed) {
        const list = rows();
        const row = list[Math.min(focus, list.length - 1)];
        if (k === 'up' || k === 'down') {
          const next = Math.max(0, Math.min(list.length - 1, focus + (k === 'down' ? 1 : -1)));
          if (next !== focus) {
            focus = next;
            ctx.redraw();
          }
        } else if (k === 'left' || k === 'right') {
          if (row === 'track') ctx.track(k === 'left' ? -1 : 1);
          else if (row === 'bots') ctx.toggleBots();
        } else if (k === 'a') {
          if (row === 'bots') ctx.toggleBots();
          else return ctx.start();
        }
      }
    },
  };
}

export type Menu = ReturnType<typeof createMenu>;
