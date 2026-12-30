// Pist hattı: düz parçalar ve ARC_R yarıçaplı çember dilimleri.
export const ARC_R = 22;

/** Düz (m) ya da yay [açı (derece; + sağa, - sola)]. */
export type Part = number | [deg: number];

/** Parçaları (0,0)'dan +x yönünde yürüyüp ~3 m arayla [x, z, y] kontrol noktaları üretir; hat başlangıca dönmeli.
 *  start[i]: i. parçanın ilk noktasının indeksi (Feature `at` için). height: s metredeki yükseklik. */
export function layPath(parts: Part[], height?: (s: number, L: number) => number): { points: [number, number, number][]; start: number[]; L: number } {
  const points: [number, number, number][] = [[0, 0, 0]];
  const start: number[] = [];
  const dist = [0]; // her noktaya kadarki metre
  let x = 0, z = 0, th = 0, L = 0;
  for (const part of parts) {
    const dth = typeof part === 'number' ? 0 : (part[0] * Math.PI) / 180;
    const len = typeof part === 'number' ? part : ARC_R * Math.abs(dth);
    const n = Math.max(1, Math.round(len / 3));
    start.push(points.length - 1);
    for (let i = 0; i < n; i++) {
      // Adımın kirişi: yayda orta açıya doğru.
      const a = dth / n;
      const chord = a ? 2 * ARC_R * Math.sin(Math.abs(a) / 2) : len / n;
      x += chord * Math.cos(th + a / 2);
      z += chord * Math.sin(th + a / 2);
      th += a;
      L += len / n;
      points.push([x, z, 0]);
      dist.push(L);
    }
  }
  if (Math.hypot(x, z) > 0.5) throw new Error(`Pist kapanmıyor: uç (${x.toFixed(2)}, ${z.toFixed(2)})`);
  points.pop(); // son nokta başlangıcın kendisi
  if (height) points.forEach((p, i) => (p[2] = height(dist[i], L)));
  return { points, start, L };
}
