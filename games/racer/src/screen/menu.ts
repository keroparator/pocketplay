// Roket Ralli — ana ekrandaki oyun menüsü (mod/pist seçimi, kupa ara tablosu ve sonuç). Yönetici
// ortak kumandayla gezer: ↑↓ satır, ←→ değer, A seç. Satırlar: mod (Tek yarış / Kupa), pist
// (yalnız tek yarışta; kupada pistler rastgele), botlar (platformda), BAŞLA.
import type { PadKey } from '@pocketplay/sdk';

export type MenuRow = 'mode' | 'track' | 'bots' | 'start';

export interface MenuCtx {
  phase(): string;
  /** Bot satırı gösterilsin mi (platformda evet; doğrudan açılışta bot sayısı adresten). */
  hasBots: boolean;
  /** Kupa modu seçili mi (pist satırı yok olur). */
  cup(): boolean;
  toggleMode(): void;
  track(dir: -1 | 1): void;
  toggleBots(): void;
  start(): void;
  /** Sonuç ekranından rövanş: aynı kadro, aynı mod ve pist. */
  again(): void;
  /** Sonuç ekranından pist/mod seçimine. */
  select(): void;
  /** Kupa ara tablosundan sıradaki yarışa. */
  next(): void;
  /** Odak değişti, seçim ekranını yeniden çiz. */
  redraw(): void;
}

export function createMenu(ctx: MenuCtx) {
  const rows = (): MenuRow[] => {
    const list: MenuRow[] = ['mode'];
    if (!ctx.cup()) list.push('track');
    if (ctx.hasBots) list.push('bots');
    list.push('start');
    return list;
  };
  // Odak satır adıyla tutulur (kupada pist satırı kaybolunca kaymasın).
  let focus: MenuRow = 'track';
  const current = (): MenuRow => (rows().includes(focus) ? focus : 'mode');

  return {
    /** Odaktaki satır. */
    get row(): MenuRow {
      return current();
    },
    /** Seçim ekranına her dönüşte odak pistte (kupada modda) başlar. */
    reset() {
      focus = ctx.cup() ? 'mode' : 'track';
    },
    /** Yöneticinin basışları (menü fazlarında). */
    press(pressed: readonly PadKey[]) {
      const phase = ctx.phase();
      if (phase === 'results' || phase === 'standings') {
        if (pressed.includes('a')) {
          if (phase === 'results') ctx.again();
          else ctx.next();
        } else if (phase === 'results' && pressed.includes('b')) ctx.select();
        return;
      }
      if (phase !== 'select') return;
      for (const k of pressed) {
        const list = rows();
        const row = current();
        if (k === 'up' || k === 'down') {
          const i = list.indexOf(row);
          const next = list[Math.max(0, Math.min(list.length - 1, i + (k === 'down' ? 1 : -1)))];
          if (next !== focus) {
            focus = next;
            ctx.redraw();
          }
        } else if (k === 'left' || k === 'right') {
          if (row === 'mode') ctx.toggleMode();
          else if (row === 'track') ctx.track(k === 'left' ? -1 : 1);
          else if (row === 'bots') ctx.toggleBots();
        } else if (k === 'a') {
          if (row === 'mode') ctx.toggleMode();
          else if (row === 'bots') ctx.toggleBots();
          else return ctx.start();
        }
      }
    },
  };
}

export type Menu = ReturnType<typeof createMenu>;
