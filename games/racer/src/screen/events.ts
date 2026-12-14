// Roket Ralli sunum olayları: tek yayıncı. Ses (Paket 7) ve kupa akışı (Paket 6) buraya bağlanır;
// oyun mantığı yalnız `events.emit` çağırır, kimin dinlediğini bilmez.
//
//   import { events } from './events';
//   const off = events.on('countdown', ({ n }) => beep(n));   // off() ile bırakılır
//   events.onAny((type, data) => ...);                         // hepsi (test kaydı, hata ayıklama)
import type { ItemKind } from '../protocol';

export type IntroShot = 'overview' | 'feature' | 'cars' | 'grid';

export interface PodiumEntry {
  id: string;
  name: string;
  color: string;
  place: number;
  /** Bitiş süresi (sn); bitiremediyse null. */
  time: number | null;
  /** Süre yerine gösterilecek değer (Paket 6: ör. "24 puan"). */
  value?: string;
}

/** Kupa ara tablosunun bir satırı (sıralı; rank 1 = önde). */
export interface CupStandingRow {
  id: string;
  name: string;
  color: string;
  bot: boolean;
  /** Toplam puan. */
  pts: number;
  /** Bu yarışta kazandığı puan (yarışta yoksa 0). */
  gained: number;
  rank: number;
  /** Bu yarıştan önceki sıra (ilk yarışta ya da yeni katılanda 0). */
  prevRank: number;
}

/** Olay adı → yük. Yeni olay buraya eklenir. */
export interface RaceEvents {
  /** Açılış turu başladı (yarış kuruldu, araçlar gridde). */
  intro: { track: string };
  /** Açılış turunda yeni çekim (kesme anı). */
  introShot: { shot: IntroShot; index: number };
  /** Yönetici açılış turunu atladı (ardından hemen `countdown` 3 gelir). */
  introSkip: Record<string, never>;
  /** Geri sayım rakamı: 3, 2, 1 (her biri ~1 sn). */
  countdown: { n: number };
  /** BAŞLA: yarış başladı. */
  go: Record<string, never>;
  /** Lider son tura girdi (yarışta bir kez). */
  lastLap: { id: string; name: string };
  /** Bir araç bitirdi. place 1 = kazanan. */
  finish: { id: string; name: string; place: number; time: number; bot: boolean };
  /** Yarış bitti; tek yarışta kürsü, kupada ara tablo açılıyor. */
  raceEnd: { results: PodiumEntry[] };
  /** Kürsü ekranı göründü (tek yarış sonu ya da kupa sonu). */
  podium: { title: string; entries: PodiumEntry[] };
  /** Kupa başladı (ilk yarışın açılış turundan hemen önce). order: pist kimlikleri sırayla. */
  cupStart: { races: number; order: string[] };
  /** Kupa ara tablosu açıldı (her yarıştan sonra, son yarıştan sonra da). race 1'den; next: sıradaki pist (son yarışta null). */
  cupStanding: { race: number; races: number; rows: CupStandingRow[]; next: string | null };
  /** Kupa bitti; ardından kupa kürsüsü (`podium` olayı da gelir). */
  cupEnd: { entries: PodiumEntry[] };
  /** Oyun içi kısa anlar (ses için kanca; ekranda zaten görünüyorlar). */
  item: { id: string; kind: ItemKind; action: 'got' | 'use' };
  /** Roket bir araca ulaştı: isabet ya da kalkan durdurdu. Paket 7 ses. */
  rocket: { id: string; action: 'hit' | 'block' };
  /** Bir araç zıplatan kutuya çarptı: zıpladı ya da kalkan korudu (bırakma `item use spring`). */
  spring: { id: string; action: 'hit' | 'block' };
}

export type RaceEventName = keyof RaceEvents;
type Handler<K extends RaceEventName> = (data: RaceEvents[K]) => void;
type AnyHandler = (type: RaceEventName, data: RaceEvents[RaceEventName]) => void;

export function createEmitter() {
  const map = new Map<RaceEventName, Set<(d: never) => void>>();
  const any = new Set<AnyHandler>();
  return {
    on<K extends RaceEventName>(type: K, fn: Handler<K>) {
      let set = map.get(type);
      if (!set) map.set(type, (set = new Set()));
      set.add(fn as (d: never) => void);
      return () => void set!.delete(fn as (d: never) => void);
    },
    onAny(fn: AnyHandler) {
      any.add(fn);
      return () => void any.delete(fn);
    },
    emit<K extends RaceEventName>(type: K, data: RaceEvents[K]) {
      // Dinleyici hatası oyunu durdurmasın (ses yüklenmemiş vb.).
      for (const fn of map.get(type) ?? []) {
        try {
          (fn as Handler<K>)(data);
        } catch (e) {
          console.error(e);
        }
      }
      for (const fn of any) {
        try {
          fn(type, data);
        } catch (e) {
          console.error(e);
        }
      }
    },
  };
}

/** Oyunun tek olay yayıncısı. */
export const events = createEmitter();
