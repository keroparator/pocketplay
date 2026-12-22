// Okul bahçesi, iki boy. Yalnız sağ yarı yazılır, sol yarı aynadır: iki takıma da aynı uzaklıklar.
import type { Bounds, Vec, Wall } from '@pocketplay/arena';

/** Engelin görünüşü (basit şekil): yükseklik ve renk. */
export type Prop = Wall & { kind: 'canteen' | 'bench' | 'planter' };

export interface ArenaMap {
  size: 'small' | 'large';
  bounds: Bounds;
  walls: Prop[];
  taps: Vec[];
  spawns: Vec[];
  /** Bölgenin gezdiği yerler: ortası, sonra ayna çiftleri. */
  zones: { r: number; center: Vec; pairs: Vec[] };
}

const both = <T extends Vec>(list: T[]): T[] => list.flatMap((p) => (p.x === 0 ? [p] : [p, { ...p, x: -p.x }]));

export const LARGE: ArenaMap = {
  size: 'large',
  bounds: { hw: 13, hd: 7.2 },
  walls: both<Prop>([
    { kind: 'canteen', x: 0, z: -6.5, hw: 2.4, hd: 0.7 },
    { kind: 'planter', x: 0, z: 5.2, r: 0.9 },
    { kind: 'bench', x: 4.4, z: -2.2, hw: 0.4, hd: 1.2 },
    { kind: 'bench', x: 4.2, z: 3, hw: 1.2, hd: 0.4 },
    { kind: 'planter', x: 8.9, z: 0.3, r: 0.85 },
    { kind: 'bench', x: 7.2, z: -5.5, hw: 1.1, hd: 0.4 },
    { kind: 'bench', x: 9.8, z: 4.6, hw: 0.4, hd: 1.1 },
  ]),
  taps: both([
    { x: 12.1, z: 0 },
    { x: 3.6, z: 6.3 },
  ]),
  spawns: both([-5.4, -1.9, 1.9, 5.4].map((z) => ({ x: 11.8, z }))),
  zones: { r: 2.3, center: { x: 0, z: 0 }, pairs: [{ x: 7, z: -2.6 }, { x: 7, z: 4.3 }] },
};

export const SMALL: ArenaMap = {
  size: 'small',
  bounds: { hw: 9.2, hd: 5.2 },
  walls: both<Prop>([
    { kind: 'canteen', x: 0, z: -4.6, hw: 1.8, hd: 0.6 },
    { kind: 'planter', x: 0, z: 3.7, r: 0.75 },
    { kind: 'bench', x: 3.4, z: -1.5, hw: 0.4, hd: 1 },
    { kind: 'bench', x: 3.2, z: 2.2, hw: 1, hd: 0.4 },
    { kind: 'planter', x: 6.4, z: 0.3, r: 0.75 },
  ]),
  taps: both([{ x: 8.3, z: 0 }]),
  spawns: both([-3.8, -1.4, 1.4, 3.8].map((z) => ({ x: 8.2, z }))),
  zones: { r: 1.9, center: { x: 0, z: 0 }, pairs: [{ x: 5.5, z: -2.8 }, { x: 5.6, z: 3.1 }] },
};
