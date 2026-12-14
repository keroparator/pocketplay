// Roket Ralli — oyuncu başına kumanda görünümünün kaynağı. Telefondaki kumandayı platform
// çizer (ortak kumanda); ekran bu durumdan pad düzenini (sürüşte ← / →, menüde 8 yön) ve
// titreşimi üretir (screen/input.ts). Girdi: ←→ direksiyon, B fren, A eşya; menüde yön + A.

/** Eşya kutusundan çıkabilecekler (`spring`: zıplatan kutu, arkaya bırakılır; 15 Aralık 2026). */
export type ItemKind = 'rocket' | 'shield' | 'turbo' | 'spring';

export interface TrackInfo {
  id: string;
  title: string;
  /** Kısa tanım, ör. "Çam ormanı · tepeler ve dere atlaması" */
  sub: string;
}

export type RacePhase = 'select' | 'countdown' | 'race' | 'results';

// ------------------------------------------------------------ oyuncu durumu

/** Bir oyuncunun kumandaya yansıyan durumu (screen/input.ts pad ayarına çevirir). */
export interface PadState {
  phase: RacePhase;
  admin: boolean;
  /** select: pistler ve seçili olan. */
  tracks?: TrackInfo[];
  sel?: number;
  /** select: boş yerler botlarla dolacak mı. */
  bots?: boolean;
  /** select: yarışa girecek bot sayısı. */
  botN?: number;
  /** countdown: kalan saniye (3,2,1). */
  count?: number;
  /** Açılış turu sürüyor (geri sayımdan önce; yönetici A ile atlar). */
  intro?: boolean;
  place: number;
  n: number;
  lap: number;
  laps: number;
  /** Elindeki eşya (yoksa null). */
  item: ItemKind | null;
  /** Kalkan/turbo etkin mi (düğmede gösterim için). */
  active?: ItemKind | null;
  /** Etkin eşyanın kalan oranı (1 → 0), dolum çubuğu için. */
  activeT?: number;
  /** Bitirdiyse sıra. */
  fin?: number;
  /** Pistten düştü / yeniden konuluyor. */
  respawn?: boolean;
}

/** Oyuncuya özel tek seferlik olaylar (telefonda titreşime dönüşür); `st` kullanılmıyor. */
export interface ScreenMsg {
  st?: PadState;
  /** Roket ya da zıplatan kutu isabet etti. */
  hit?: 1;
  /** Eşya kutusu alındı. */
  got?: ItemKind;
  /** Sert iniş (büyük atlama sonrası). */
  land?: 1;
  /** Son tur başladı. */
  last?: 1;
  /** Bitirdi (sıra). */
  fin?: number;
}
