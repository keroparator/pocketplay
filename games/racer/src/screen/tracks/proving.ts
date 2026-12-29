// Deneme pisti (yalnız deneme modunda, `?test=1`): süssüz, drift ve direksiyon ayarını denemek için. Sırayla
// 45 m U dönüşü, S, 26 m U dönüşü (sola), arka arkaya iki 90° köşe (20 m), 18 m 90° köşe, 30 m köşe. Zemin ve
// renkler şehirden; kestirme ve tuzak yok.
import type { TrackDef } from '../track';
import { CITY } from '../env/biomes';

/** Başlangıçtan itibaren parçalar: düz (m) ya da yay [yarıçap, açı (derece; + sağa, - sola)]. */
const PATH: (number | [r: number, deg: number])[] = [
  40,
  [45, 180], // 45 m U dönüşü
  60,
  [30, -45], // S
  [30, 45],
  30,
  [26, -180], // 26 m U dönüşü
  70,
  [20, 90], // arka arkaya iki köşe
  14,
  [20, 90],
  106,
  [18, 90], // 18 m köşe
  165.6,
  [30, 90], // başlangıç düzlüğüne dönüş
  116.4,
];

/** Parçaları yürüyüp ~6 m arayla [x, z, y] kontrol noktaları üretir; son nokta başlangıca döner. */
function points() {
  const out: [number, number, number][] = [[0, 0, 0]];
  let x = 0, z = 0, th = 0;
  for (const part of PATH) {
    const [r, deg] = typeof part === 'number' ? [0, 0] : part;
    const len = typeof part === 'number' ? part : (r * Math.abs(deg) * Math.PI) / 180;
    const dth = (deg * Math.PI) / 180;
    const n = Math.max(1, Math.round(len / 6));
    for (let i = 0; i < n; i++) {
      // Adımın kirişi: yayda orta açıya doğru.
      const a = dth / n;
      const chord = r ? 2 * r * Math.sin(Math.abs(a) / 2) : len / n;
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
  info: { id: 'test', title: 'Deneme Pisti', sub: 'Drift ve direksiyon denemesi' },
  halfWidth: 7.75,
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
