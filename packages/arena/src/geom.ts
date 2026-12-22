// Düzlem geometrisi: x sağ, z aşağı (kameraya doğru). Engeller eksene paralel kutu ya da daire.

export interface Vec {
  x: number;
  z: number;
}

/** Kutu engel: merkez + yarı boylar. */
export interface Box extends Vec {
  hw: number;
  hd: number;
}
/** Daire engel. */
export interface Disc extends Vec {
  r: number;
}
export type Wall = Box | Disc;

/** Merkezi (0,0) olan dikdörtgen saha: yarı en, yarı derinlik. */
export interface Bounds {
  hw: number;
  hd: number;
}

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);
/** İki açı arasındaki en kısa fark (b - a), [-π, π]. */
export const angDiff = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** Daireyi (p, r) engelden ve saha sınırından dışarı iter; değdiyse true. */
export function pushOut(p: Vec, r: number, walls: readonly Wall[], b: Bounds): boolean {
  let hit = false;
  for (const w of walls) {
    if ('r' in w) {
      const dx = p.x - w.x;
      const dz = p.z - w.z;
      const d = Math.hypot(dx, dz);
      const min = r + w.r;
      if (d >= min) continue;
      hit = true;
      if (d < 1e-6) p.x = w.x + min;
      else {
        p.x = w.x + (dx / d) * min;
        p.z = w.z + (dz / d) * min;
      }
      continue;
    }
    const qx = clamp(p.x, w.x - w.hw, w.x + w.hw);
    const qz = clamp(p.z, w.z - w.hd, w.z + w.hd);
    const dx = p.x - qx;
    const dz = p.z - qz;
    const d = Math.hypot(dx, dz);
    if (d >= r) continue;
    hit = true;
    if (d > 1e-6) {
      p.x = qx + (dx / d) * r;
      p.z = qz + (dz / d) * r;
    } else {
      // Merkez kutunun içinde: en yakın kenardan çıkar.
      const ox = w.hw + r - Math.abs(p.x - w.x);
      const oz = w.hd + r - Math.abs(p.z - w.z);
      if (ox < oz) p.x += p.x < w.x ? -ox : ox;
      else p.z += p.z < w.z ? -oz : oz;
    }
  }
  const x = clamp(p.x, -b.hw + r, b.hw - r);
  const z = clamp(p.z, -b.hd + r, b.hd - r);
  if (x !== p.x || z !== p.z) hit = true;
  p.x = x;
  p.z = z;
  return hit;
}

/** a→b doğru parçası, `pad` kadar şişirilmiş engele değiyor mu. */
export function segHits(a: Vec, b: Vec, w: Wall, pad = 0): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if ('r' in w) {
    const l2 = dx * dx + dz * dz || 1e-9;
    const t = clamp(((w.x - a.x) * dx + (w.z - a.z) * dz) / l2, 0, 1);
    return Math.hypot(a.x + dx * t - w.x, a.z + dz * t - w.z) < w.r + pad;
  }
  let t0 = 0;
  let t1 = 1;
  for (const [o, d, c, h] of [
    [a.x, dx, w.x, w.hw + pad],
    [a.z, dz, w.z, w.hd + pad],
  ]) {
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(o - c) >= h) return false;
      continue;
    }
    const u = (c - h - o) / d;
    const v = (c + h - o) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 >= t1) return false;
  }
  return true;
}

/** a'dan b'ye arada engel yok mu. */
export const clearLine = (a: Vec, b: Vec, walls: readonly Wall[], pad = 0) => !walls.some((w) => segHits(a, b, w, pad));
