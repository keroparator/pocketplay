// Roket Ralli — ana ekran (screen) ile telefon kumandası (controller) arasındaki sözleşme.
// İki taraf da yalnız bu tipleri kullanır. Değişiklik iki tarafı birlikte etkiler.

/** Eşya kutusundan çıkabilecekler. */
export type ItemKind = 'rocket' | 'shield' | 'turbo';

export interface TrackInfo {
  id: string;
  title: string;
  /** Kısa tanım, ör. "Çam ormanı · tepeler ve dere atlaması" */
  sub: string;
}

export type RacePhase = 'select' | 'countdown' | 'race' | 'results';

// ------------------------------------------------------------ kumanda → ekran

/** Hızlı girdi (sdk.input, kaybolabilir; değişince ve 200 ms'de bir yeniden gönderilir). */
export interface PadInput {
  /** Direksiyon: -1 sol, 0 düz, 1 sağ. */
  s: -1 | 0 | 1;
  /** Fren / geri. */
  b: boolean;
}

/** Güvenilir mesajlar (sdk.send). */
export type PadMsg =
  /** Elindeki eşyayı kullan. */
  | { use: 1 }
  /** Pist seçimi (yalnız yönetici, select fazında): önceki/sonraki. */
  | { nav: -1 | 1 }
  /** Seçili pistle yarışı başlat (yalnız yönetici, select fazında). */
  | { go: 1 }
  /** Boş yerleri botlarla doldur (8 araca tamamla) aç/kapat (yalnız yönetici, select fazında). */
  | { bots: boolean }
  /** Sonuç ekranında: tekrar yarış (yönetici). */
  | { again: 1 }
  /** Sonuç ekranında: menüye dön (yönetici). */
  | { quit: 1 };

// ------------------------------------------------------------ ekran → kumanda

/** Kumandanın göstereceği durum. Değişince ve en az 2 Hz gönderilir. */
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

/** Ekran → kumanda mesajı. `st` durum, diğerleri tek seferlik olaylar (titreşim/efekt). */
export interface ScreenMsg {
  st?: PadState;
  /** Roket isabet etti. */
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
