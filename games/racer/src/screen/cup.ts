// Kupa modu (plan #23): saf kurallar (puan, sıra, pist sırası). Akış main.ts'te, ara tablo
// standings.ts'te. Burada DOM/Three yok; test kancasından birim düzeyinde denenir (__racer.cupLib).

/** Yarıştaki sıraya göre puan: 1. 10, 2. 8, 3. 6, 4. 5 … 8. 1. Sonuncu da puan alır. */
export const CUP_POINTS = [10, 8, 6, 5, 4, 3, 2, 1] as const;
/** Kupadaki en fazla yarış; pist sayısı azsa her pist bir kez. */
export const CUP_MAX_RACES = 3;

/** Sıradaki puan (8'den sonrası olmaz, MAX_PLAYERS 8; yine de herkes en az 1 alır). */
export const cupPoints = (place: number) => CUP_POINTS[place - 1] ?? 1;

/** Kupa yarış sayısı pist listesine bağlı: min(3, pist sayısı). */
export const cupRaceCount = (tracks: number) => Math.min(CUP_MAX_RACES, tracks);

/** Pist sırası: her pist en fazla bir kez, rastgele (Fisher–Yates), ilk cupRaceCount tanesi. */
export function cupOrder(tracks: number, rand: () => number = Math.random): number[] {
  const a = Array.from({ length: tracks }, (_, i) => i);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, cupRaceCount(tracks));
}

export interface CupRow {
  id: string;
  name: string;
  color: string;
  bot: boolean;
  /** Toplam puan. */
  pts: number;
  /** Yarış başına sıra (kupa yarış sırasıyla); o yarışta yoksa null. */
  places: (number | null)[];
  /** Son bitmiş yarışta kazandığı puan (yoksa 0). */
  gained: number;
  /** Son yarıştan önceki kupa sırası (ilk yarışta 0 = yok). */
  prevRank: number;
  /** Güncel kupa sırası (1'den). */
  rank: number;
}

/**
 * Kupa sıralaması: toplam puan çoktan aza; eşitlikte son yarıştaki sıra (önde olan üstte),
 * o da eşitse (ikisi de son yarışta yoksa) bir önceki yarış, … Yarışta olmamak her sıradan kötü.
 * Hepsi eşitse ilk eklenen önde (kararlı). Sıralı yeni dizi döner; rank alanlarını da yazar.
 */
export function rankCup<T extends Pick<CupRow, 'pts' | 'places'> & { rank?: number }>(rows: readonly T[]): T[] {
  const sorted = rows
    .map((r, i) => ({ r, i }))
    .sort((A, B) => {
      const a = A.r, b = B.r;
      if (a.pts !== b.pts) return b.pts - a.pts;
      for (let k = Math.max(a.places.length, b.places.length) - 1; k >= 0; k--) {
        const pa = a.places[k] ?? Infinity, pb = b.places[k] ?? Infinity;
        if (pa !== pb) return pa - pb;
      }
      return A.i - B.i;
    })
    .map((x) => x.r);
  sorted.forEach((r, i) => (r.rank = i + 1));
  return sorted;
}

/** Bir yarışın sonucunu kupaya işler (race: kupa içindeki yarış sırası, 0'dan). */
export function applyRace(
  rows: CupRow[],
  race: number,
  results: readonly { id: string; name: string; color: string; place: number; bot: boolean }[],
) {
  for (const r of rows) {
    r.prevRank = race === 0 ? 0 : r.rank;
    r.gained = 0;
  }
  for (const res of results) {
    let row = rows.find((r) => r.id === res.id);
    if (!row) {
      // Kupa sırasında katılan (ya da yeni bot): 0 puanla başlar.
      row = { id: res.id, name: res.name, color: res.color, bot: res.bot, pts: 0, places: [], gained: 0, prevRank: 0, rank: rows.length + 1 };
      rows.push(row);
    }
    row.name = res.name;
    row.color = res.color;
    row.places[race] = res.place;
    row.gained = cupPoints(res.place);
    row.pts += row.gained;
  }
  for (const r of rows) for (let k = 0; k <= race; k++) r.places[k] ??= null;
  return rankCup(rows);
}
