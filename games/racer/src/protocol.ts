// Roket Ralli — ortak tipler: eşya, pist ve oyuncu olayları.

/** Eşya kutusundan çıkabilecekler (`spring`: zıplatan kutu, arkaya bırakılır; 15 Aralık 2026). */
export type ItemKind = 'rocket' | 'shield' | 'turbo' | 'spring';

export interface TrackInfo {
  id: string;
  title: string;
  /** Kısa tanım, ör. "Çam ormanı · tepeler ve dere atlaması" */
  sub: string;
}

/** Oyuncuya özel tek seferlik olaylar (telefonda titreşime dönüşür, screen/input.ts). */
export interface ScreenMsg {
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
