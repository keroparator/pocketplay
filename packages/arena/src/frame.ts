// Sabit kamera kadrajı: verilen noktaların hepsi ekranın ayrılan dikdörtgenine sığacak en yakın yer.
// Three.js'e bağlı değildir; sonucu oyun kendi kamerasına yazar.

export interface FrameOpts {
  /** Dikey görüş açısı ve kameranın yatayla açısı (derece). */
  fov: number;
  pitch: number;
  aspect: number;
  /** Noktaların kalacağı alan, ekran oranı (0 üst/sol, 1 alt/sağ). */
  top: number;
  bottom: number;
  side: number;
}

export interface FramePose {
  /** Kamera konumu (x hep 0) ve baktığı nokta (y = 0 düzleminde). */
  y: number;
  z: number;
  lookZ: number;
}

export function fitCamera(points: readonly [number, number, number][], o: FrameOpts): FramePose {
  const p = (o.pitch * Math.PI) / 180;
  const tan = Math.tan((o.fov * Math.PI) / 360);
  const top = 1 - 2 * o.top;
  const bottom = 1 - 2 * o.bottom;
  const side = 1 - 2 * o.side;
  /** Uzaklık d ve bakış noktası lookZ iken noktaların ekrandaki uçları (NDC). */
  const extent = (d: number, lookZ: number) => {
    let hi = -Infinity;
    let lo = Infinity;
    let wide = 0;
    for (const [x, y, z] of points) {
      const dz = z - lookZ;
      const depth = d - dz * Math.cos(p) - y * Math.sin(p);
      if (depth <= 0.5) return { hi: Infinity, lo: -Infinity, wide: Infinity }; // kameranın arkasında
      const up = y * Math.cos(p) - dz * Math.sin(p);
      hi = Math.max(hi, up / (depth * tan));
      lo = Math.min(lo, up / (depth * tan));
      wide = Math.max(wide, Math.abs(x) / (depth * tan * o.aspect));
    }
    return { hi, lo, wide };
  };
  /** Bu uzaklıkta dikey ortalayan bakış noktası. */
  const center = (d: number) => {
    let z = 0;
    for (let i = 0; i < 24; i++) {
      const e = extent(d, z);
      if (!Number.isFinite(e.hi)) break;
      z += (((top + bottom) / 2 - (e.hi + e.lo) / 2) * d * tan) / Math.sin(p);
    }
    return z;
  };
  let near = 1;
  let far = 400;
  for (let i = 0; i < 40; i++) {
    const d = (near + far) / 2;
    const e = extent(d, center(d));
    if (e.hi - e.lo <= top - bottom && e.wide <= side && e.hi > e.lo) far = d;
    else near = d;
  }
  const lookZ = center(far);
  return { y: far * Math.sin(p), z: lookZ + far * Math.cos(p), lookZ };
}
