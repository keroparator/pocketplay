// Pişti'nin bütün ayar sayıları. Süreler milisaniye.

// ---- puanlar
export const POINTS = {
  pisti: 10,
  /** Vale üstüne vale. */
  vale: 20,
  ace: 1,
  jack: 1,
  /** Sinek 2'li. */
  club2: 2,
  /** Karo 10'lu. */
  diamond10: 3,
  /** En çok kart toplayan (eşitlikte kimse). */
  most: 3,
} as const;

// ---- akış
/** Oyuncunun hamle süresi. */
export const TURN_MS = 15000;
/** Botun düşünme süresi (en az, en çok). */
export const BOT_THINK_MS: [number, number] = [700, 1300];
/** Bağlantısı kopan oyuncu yerine oynamadan önceki bekleme. */
export const AWAY_THINK_MS = 1200;
