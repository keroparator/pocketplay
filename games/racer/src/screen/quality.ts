// Grafik kalitesi (plan #17): platform ayarından (SDK `settings().quality`), elle; otomatik geçiş yok.
// Doğrudan açılışta `?quality=low` (SDK okur). Oyun içindeyken değişirse `onSettings` ile uygulanır:
// çözünürlük, gölge, post-processing, rüzgâr, dış çizgi, lastik izi ve süs yoğunluğu yeniden
// yüklemeden değişir; arazi ızgarası yalnız pist yeniden kurulunca (önbellekteki diğer pistler atılır).
export type QualityLevel = 'high' | 'low';

export interface Quality {
  level: QualityLevel;
  low: boolean;
  /** Kamerayı izleyen tek güneş gölgesi (kapalıyken yalnız blob gölge). */
  shadows: boolean;
  /** Gölge haritası kenarı (px). */
  shadowSize: number;
  /** Bloom + renk + vinyet (tek birleşik son geçiş) ve MSAA'lı ara hedef. */
  post: boolean;
  /** Ağaç/çim/bayrak rüzgâr salınımı. */
  wind: boolean;
  /** Araç dış çizgisi (ters gövde). */
  outline: boolean;
  /** Drift/fren lastik izleri. */
  skids: boolean;
  /** Süs yoğunluğu çarpanı (çim tutamı, çiçek, uzak ağaç...). `lowKeep` etiketli örnekli süslere uygulanır. */
  decor: number;
  /** Arazi ızgara hücresi (m). */
  terrainCell: number;
  /** Ekran yoğunluğu sınırı (devicePixelRatio en fazla). */
  maxDpr: number;
  /** İç çözünürlük en fazla bu yükseklik (px); 4K ekranda da 1080p çizilir, CSS büyütür. */
  maxHeight: number;
  /** Sınırdan sonra uygulanan ölçek (düşükte iç çözünürlük düşer). */
  scale: number;
  /** Parçacık yayma oranı çarpanı (havuz aynı). */
  particles: number;
}

export function qualityProfile(level: QualityLevel): Quality {
  const low = level === 'low';
  return {
    level,
    low,
    shadows: !low,
    shadowSize: 1024,
    post: !low,
    wind: !low,
    outline: !low,
    skids: !low,
    decor: low ? 0.45 : 1,
    terrainCell: low ? 7 : 4.5,
    maxDpr: low ? 1 : 1.5,
    maxHeight: 1080,
    scale: low ? 0.7 : 1,
    particles: low ? 0.6 : 1,
  };
}
