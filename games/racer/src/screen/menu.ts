// Roket Ralli — ana ekrandaki oyun menüsü (mod/pist seçimi, kupa ara tablosu ve sonuç). Yönetici
// ortak kumandayla gezer. Üstte pist kartları (yalnız tek yarışta; kupada pistler rastgele), altta
// yatay şerit: Mod (Tek yarış / Kupa), Botlar (platformda), Direksiyon (deneme modunda), BAŞLA.
// Kartlarda: ←→ pist, ↓ şeridin başı (Mod), A başlat. Şeritte: ←→ gez (uçta durur), A değiştir/başlat, ↑ kartlar.
import type { PadKey } from '@pocketplay/sdk';

export type MenuRow = 'mode' | 'track' | 'bots' | 'steer' | 'start';

export interface MenuCtx {
  phase(): string;
  /** Bot kutusu gösterilsin mi (platformda evet; doğrudan açılışta bot sayısı adresten). */
  hasBots: boolean;
  /** Direksiyon ayarı kutusu gösterilsin mi (yalnız deneme modu). */
  hasSteer: boolean;
  /** Kupa modu seçili mi (pist kartları seçilmez). */
  cup(): boolean;
  toggleMode(): void;
  track(dir: -1 | 1): void;
  toggleBots(): void;
  /** Sıradaki direksiyon ayarı. */
  nextSteer(): void;
  start(): void;
  /** Sonuç ekranından pist/mod seçimine. */
  select(): void;
  /** Kupa ara tablosundan sıradaki yarışa. */
  next(): void;
  /** Odak değişti, seçim ekranını yeniden çiz. */
  redraw(): void;
}

export function createMenu(ctx: MenuCtx) {
  /** Alt şeridin öğeleri, soldan sağa. */
  const bar = (): MenuRow[] => ['mode', ...(ctx.hasBots ? (['bots'] as const) : []), ...(ctx.hasSteer ? (['steer'] as const) : []), 'start'];
  // Odak adıyla tutulur (kupada kartlar seçilmez olunca kaymasın).
  let focus: MenuRow = 'track';
  const current = (): MenuRow => (focus === 'track' && ctx.cup() ? 'mode' : focus);
  const move = (to: MenuRow) => {
    if (to === current()) return;
    focus = to;
    ctx.redraw();
  };

  return {
    /** Odaktaki öğe. */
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
      if (phase === 'results') {
        if (pressed.includes('a') || pressed.includes('b')) ctx.select();
        return;
      }
      if (phase === 'standings') {
        if (pressed.includes('a')) ctx.next();
        return;
      }
      if (phase !== 'select') return;
      for (const k of pressed) {
        const row = current();
        if (row === 'track') {
          if (k === 'left' || k === 'right') ctx.track(k === 'left' ? -1 : 1);
          else if (k === 'down') move(bar()[0]);
          else if (k === 'a') return ctx.start();
        } else if (k === 'left' || k === 'right') {
          const list = bar();
          const i = list.indexOf(row) + (k === 'left' ? -1 : 1);
          move(list[Math.max(0, Math.min(list.length - 1, i))]);
        } else if (k === 'up') {
          if (!ctx.cup()) move('track');
        } else if (k === 'a') {
          if (row === 'mode') ctx.toggleMode();
          else if (row === 'bots') ctx.toggleBots();
          else if (row === 'steer') ctx.nextSteer();
          else return ctx.start();
        }
      }
    },
  };
}

export type Menu = ReturnType<typeof createMenu>;
