// Deneme pisti (yalnız deneme modunda, `?test=1`): süssüz, düz zemin. Bütün virajlar ARC_R (path.ts) yarıçaplı
// çember dilimi (drift çemberi bilerek biraz daha geniş): 90°, 180°, 240° (kendini kesmeden en uzunu), arka arkaya iki 90° ve S. Zemin ve
// renkler şehirden; kestirme ve tuzak yok.
import type { TrackDef } from '../track';
import { CITY } from '../env/biomes';
import { layPath, type Part } from './path';

/** Başlangıçtan itibaren parçalar. */
const PATH: Part[] = [
  40,
  [90],
  36,
  [90],
  20,
  [-90], // S
  [90],
  39.11,
  [90], // arka arkaya iki 90°
  14,
  [90],
  20,
  [-180],
  20,
  [240], // en uzun dilim
  [-60],
  25, // başlangıca dönüş
];

export const proving: TrackDef = {
  info: { id: 'test', title: 'Deneme Pisti', sub: 'Drift denemesi' },
  halfWidth: 8,
  points: layPath(PATH).points,
  features: [{ kind: 'items', at: 0, off: 20 }],
  env: CITY,
  terrain(_x, _z, near) {
    return near.baseY - 0.9;
  },
  terrainColor(_x, _z, _h, _slope, near, out) {
    out.set(near.dist < 13 ? CITY.ground.edge : CITY.ground.dark);
  },
  decorate() {},
};
