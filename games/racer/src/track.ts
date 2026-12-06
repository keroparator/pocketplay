// Tek pist: kapalı döngü, kontrol noktalarından Catmull-Rom ile örneklenir.

export const ROAD_HALF = 125;

const CONTROL: [number, number][] = [
  [420, 1350], [520, 650], [950, 320], [1550, 360], [1950, 580], [2350, 520],
  [2900, 380], [3500, 620], [3680, 1220], [3320, 1720], [2750, 1720], [2300, 1980],
  [2080, 2380], [1650, 2620], [1200, 2480], [880, 2060], [520, 1920],
];

export interface Track {
  xs: Float32Array;
  ys: Float32Array;
  n: number;
  path: Path2D;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  trees: { x: number; y: number; r: number }[];
}

function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export function buildTrack(): Track {
  const steps = 24;
  const m = CONTROL.length;
  const pts: [number, number][] = [];
  for (let i = 0; i < m; i++) {
    const p0 = CONTROL[(i - 1 + m) % m];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % m];
    const p3 = CONTROL[(i + 2) % m];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      pts.push([catmull(p0[0], p1[0], p2[0], p3[0], t), catmull(p0[1], p1[1], p2[1], p3[1], t)]);
    }
  }
  const n = pts.length;
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const path = new Path2D();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  pts.forEach(([x, y], i) => {
    xs[i] = x;
    ys[i] = y;
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  });
  path.closePath();

  // Pist dışına sabit tohumlu ağaçlar.
  const trees: Track['trees'] = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let tries = 0; trees.length < 90 && tries < 4000; tries++) {
    const x = minX - 400 + rnd() * (maxX - minX + 800);
    const y = minY - 400 + rnd() * (maxY - minY + 800);
    let d = Infinity;
    for (let i = 0; i < n; i += 2) d = Math.min(d, Math.hypot(xs[i] - x, ys[i] - y));
    if (d > ROAD_HALF + 110) trees.push({ x, y, r: 34 + rnd() * 36 });
  }

  return { xs, ys, n, path, bounds: { minX, minY, maxX, maxY }, trees };
}

/** Noktanın pist orta çizgisine tam izdüşümü (i civarındaki iki parçaya bakar). */
export function project(t: Track, x: number, y: number, i: number) {
  let best = { px: t.xs[i], py: t.ys[i], d: Infinity, ta: 0 };
  for (const [a, b] of [[(i - 1 + t.n) % t.n, i], [i, (i + 1) % t.n]]) {
    const ax = t.xs[a], ay = t.ys[a];
    const dx = t.xs[b] - ax, dy = t.ys[b] - ay;
    const len2 = dx * dx + dy * dy || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
    const px = ax + dx * u, py = ay + dy * u;
    const d = Math.hypot(x - px, y - py);
    if (d < best.d) best = { px, py, d, ta: Math.atan2(dy, dx) };
  }
  return best;
}

/** En yakın örnek indeksi; `hint` verilirse yalnız çevresine bakar. */
export function nearest(t: Track, x: number, y: number, hint = -1): { i: number; d: number } {
  let best = 0;
  let bd = Infinity;
  if (hint < 0) {
    for (let i = 0; i < t.n; i++) {
      const d = (t.xs[i] - x) ** 2 + (t.ys[i] - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
  } else {
    for (let k = -30; k <= 30; k++) {
      const i = (hint + k + t.n) % t.n;
      const d = (t.xs[i] - x) ** 2 + (t.ys[i] - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
  }
  return { i: best, d: Math.sqrt(bd) };
}
