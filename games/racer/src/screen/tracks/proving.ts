// Deneme pisti (yalnız deneme modunda, `?test=1`): süssüz, düz zemin. Bütün virajlar drift çemberinin
// (DRIFT_RADIUS) dilimi: 90°, 180°, 240° (kendini kesmeden en uzunu), arka arkaya iki 90° ve S. Zemin ve
// renkler şehirden; kestirme ve tuzak yok.
import type { TrackDef } from '../track';
import { DRIFT_RADIUS } from '../tuning';
import { CITY } from '../env/biomes';

/** Başlangıçtan itibaren parçalar: düz (m) ya da yay [açı (derece; + sağa, - sola)]. */
const PATH: (number | [deg: number])[] = [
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

/** Parçaları yürüyüp ~3 m arayla [x, z, y] kontrol noktaları üretir; son nokta başlangıca döner. */
function points() {
  const out: [number, number, number][] = [[0, 0, 0]];
  let x = 0, z = 0, th = 0;
  for (const part of PATH) {
    const dth = typeof part === 'number' ? 0 : (part[0] * Math.PI) / 180;
    const len = typeof part === 'number' ? part : DRIFT_RADIUS * Math.abs(dth);
    const n = Math.max(1, Math.round(len / 3));
    for (let i = 0; i < n; i++) {
      // Adımın kirişi: yayda orta açıya doğru.
      const a = dth / n;
      const chord = a ? 2 * DRIFT_RADIUS * Math.sin(Math.abs(a) / 2) : len / n;
      x += chord * Math.cos(th + a / 2);
      z += chord * Math.sin(th + a / 2);
      th += a;
      out.push([x, z, 0]);
    }
  }
  out.pop();
  return out;
}

export const proving: TrackDef = {
  info: { id: 'test', title: 'Deneme Pisti', sub: 'Drift denemesi' },
  halfWidth: 8,
  points: points(),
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
