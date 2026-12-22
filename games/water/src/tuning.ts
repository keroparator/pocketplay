// Su Savaşı'nın bütün ayar sayıları. Birimler: metre, saniye, derece. Hepsi ilk tahmin; telefonla denenecek.

export const TEAMS = [
  { name: 'Kırmızı', color: '#f0432a' },
  { name: 'Mavi', color: '#1f5fe0' },
] as const;

// ---- maç
export const COUNTDOWN = 3;
export const MATCH_TIME = 180;
export const TARGET = 100;
/** Maç bitince sonuç ekranından önce sahnede kalınan süre. */
export const END_HOLD = 1.8;
/** Kadro bu sayıyı geçmiyorsa küçük arena. */
export const SMALL_MAX = 4;

// ---- hareket
export const RADIUS = 0.5;
export const SPEED = 5;
export const ACCEL = 60;
/** Bakış yönünün dönme hızı (derece/sn). */
export const TURN = 900;
/** Ateş basılıyken yürüme hızı çarpanı. */
export const FIRE_SLOW = 0.8;

// ---- yuvarlanma (sürerken su değmez)
export const ROLL_TIME = 0.3;
export const ROLL_SPEED = 12;
export const ROLL_COOLDOWN = 1.6;

// ---- su tabancası
export const FIRE_EVERY = 0.35;
export const SHOT_SPEED = 15;
export const SHOT_RANGE = 7.5;
export const SHOT_RADIUS = 0.2;
/** Nişan yardımı: bakışın bu kadar yanındaki rakibe çevrilir. */
export const AIM_CONE = 20;

// ---- depo (atış sayısı)
export const TANK = 12;
/** Bu kadar süre ateş etmeyince dolmaya başlar. */
export const REFILL_DELAY = 1.2;
export const REFILL_RATE = 1.5;
export const TAP_RATE = 10;
export const TAP_RADIUS = 1.4;

// ---- ıslanma (0-100, dolunca elenir) ve dönüş
export const SHOT_WET = 34;
export const DRY_DELAY = 3;
export const DRY_RATE = 20;
export const RESPAWN = 3;
/** Dönüşte dokunulmazlık; ateş edince biter. */
export const SAFE_TIME = 1.5;

// ---- bölge
export const ZONE_TIME = 45;
/** Yeni yer bu kadar önceden gösterilir. */
export const ZONE_WARN = 5;
/** Tek başına tutan takımın 1 puan alma süresi. */
export const POINT_EVERY = 1;

// ---- bot
export const BOT = {
  sight: 8.5,
  /** Rakibi görünce ateşe başlama gecikmesi. */
  react: [0.35, 0.8],
  /** Nişan hatası (derece, standart sapma). */
  aimError: 15,
  /** Art arda atış sayısı ve arasındaki bekleme. */
  burst: [2, 5],
  pause: [0.6, 1.3],
  /** Bu kadar ıslanınca siper arama olasılığı ve orada kalma süresi. */
  coverWet: 60,
  coverChance: 0.65,
  coverTime: [1.6, 3],
  /** İsabet alınca yuvarlanma olasılığı. */
  rollChance: 0.3,
  /** Joystick'i tam itmez: insandan biraz yavaş. */
  speed: 0.92,
} as const;

// ---- görünüm
/** Sayımda A'ya basınca zıplama süresi. */
export const HOP_TIME = 0.45;
