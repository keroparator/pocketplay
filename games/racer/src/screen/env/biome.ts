// Biyom (harita teması): bir haritanın bütün görsel parametreleri tek nesnede. Çevre sistemleri
// (gökyüzü/bulut/dağ, su, rüzgâr, çim/çiçek, yol kenarı süsleri, toon palet) yalnız buradan okur;
// yeni harita (Paket 9: orman, şehir, karlı) bir hazır biyomu yayıp (`{ ...FOREST, fog: ... }`)
// ya da yenisini yazıp `TrackDef.env` olarak verir. Şehir binası, kar/buz zemini gibi haritaya özgü
// geometri pistin `decorate`/`terrainColor` işlevindedir; buradaki alanlar onlara palet sağlar.
export interface Biome {
  // ------------------------------------------------ gökyüzü ve ışık
  /** Zenit / orta / ufuk renkleri (üç duraklı geçiş). */
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  /** Güneş yönündeki parlama rengi (gökyüzünde; HDR, bloom'da parlar). */
  sunGlow: number;
  /** Sis rengi ufukla aynı olmalı; başlangıç uzak tutulur ki orta mesafe boğulmasın. */
  fog: number;
  fogNear: number;
  fogFar: number;
  sun: number;
  sunIntensity: number;
  /** Güneş yönü (normalize edilmez; gölge ve gökyüzü parlaması bunu kullanır). */
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;

  // ------------------------------------------------ yol ve zemin
  road: number;
  roadDark: number;
  shoulder: number;
  wall: number;
  wallPost: number;
  /** Bariyer biçimi: tahta çit (orman) ya da alçak beton/kaya duvar. */
  barrier: 'fence' | 'wall';
  /** Toz parçacığı rengi (araç arkası, iniş). */
  dust: number;
  /** Lastik izi rengi (yarı saydam çizilir). */
  skid: number;
  /** Ana pistte kesik orta şerit çizgisi rengi (şehir); yoksa çizilmez. */
  laneLine?: number;
  /** Arazi paleti: pistin terrainColor'ı kullanır. */
  ground: { a: number; b: number; dark: number; edge: number; rock: number; low: number };

  // ------------------------------------------------ uzak manzara
  /** Bulutlar (yoksa null): sayı, beyaz ve gölge tonu. */
  clouds: { count: number; color: number; shade: number } | null;
  /** Uzak dağ halkaları: içten dışa; renkler sise doğru açılır (atmosferik perspektif). */
  mountains: {
    /** Zirve, kaya sütunu ya da uzak şehir silueti (kule kümeleri). */
    kind: 'peak' | 'mesa' | 'city';
    layers: { color: number; count: number; height: number; dist: number }[];
    /** Zirve karı (peak). */
    snow?: number;
    /** Kar çizgisi: zirve yüksekliğinin bu kesrinden yukarısı karlı (peak; varsayılan 0.92 ≈ yalnız tepe). */
    snowLine?: number;
  };

  // ------------------------------------------------ su ve bitki
  water: { deep: number; shallow: number; foam: number } | null;
  /** Yol kenarı çim tutamları (yoksa null). count tam kalitede. */
  grass: { colors: [number, number]; count: number } | null;
  /** Yol kenarı çiçek/aksan renkleri (yoksa null). */
  flowers: { colors: number[]; count: number } | null;
  /** Ağaç tacı renk aralığı (HSL ton, doygunluk, açıklık tabanları). */
  foliage: { h: number; s: number; l: number };
  /** Rüzgâr gücü (0 = durgun). */
  wind: number;

  // ------------------------------------------------ yol kenarı süsleri
  decor: {
    /** Keskin virajın dışında ok tabelası. */
    signs: boolean;
    /** Viraj dışında lastik yığını. */
    tires: boolean;
    /** Düzlüklerde flama direkleri (renkler); boşsa yok. */
    flags: number[];
    /** Saman balyası (orman/kır). */
    bales: boolean;
  };
}
