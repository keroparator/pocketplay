// Yer hesabı: koltuğun masadaki noktaları. Koltuk 0 güney (kameraya yakın), sonra doğu, kuzey, batı.
import { LAYOUT as L } from './tuning';

export type Place = 0 | 1 | 2 | 3;
export interface Spot {
  x: number;
  z: number;
}

/** Oyuncunun dönüklüğü: kartın üst kenarı masanın ortasına bakar. */
export const placeYaw = (p: Place) => (p * Math.PI) / 2;

/** Çuha kenarından `inset` içeride (eksi: dışarıda), oyuncunun `right` kadar sağında bir nokta. */
export function seatSpot(p: Place, right: number, inset: number): Spot {
  const half = (p % 2 ? L.feltW : L.feltD) / 2 - inset;
  switch (p) {
    case 0:
      return { x: right, z: half };
    case 1:
      return { x: half, z: -right };
    case 2:
      return { x: -right, z: -half };
    default:
      return { x: -half, z: right };
  }
}
