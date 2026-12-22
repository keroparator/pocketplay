// Bot yol bulma: ızgarada hedeften yayılan uzaklık alanı (BFS). Aynı hedefe giden botlar alanı paylaşır.
import { clearLine, pushOut, type Bounds, type Vec, type Wall } from './geom';

const CELL = 0.5;
const CACHE = 48;
const FAR = 0xffff;

export class Nav {
  private cols: number;
  private rows: number;
  private free: Uint8Array;
  private fields = new Map<number, Uint16Array>();

  constructor(
    private walls: readonly Wall[],
    private bounds: Bounds,
    private r: number,
  ) {
    this.cols = Math.ceil((bounds.hw * 2) / CELL);
    this.rows = Math.ceil((bounds.hd * 2) / CELL);
    this.free = new Uint8Array(this.cols * this.rows);
    for (let i = 0; i < this.free.length; i++) this.free[i] = pushOut(this.center(i), r * 0.95, walls, bounds) ? 0 : 1;
  }

  private center(i: number): Vec {
    return { x: ((i % this.cols) + 0.5) * CELL - this.bounds.hw, z: (Math.floor(i / this.cols) + 0.5) * CELL - this.bounds.hd };
  }

  /** p'ye en yakın yürünebilir hücre. */
  private cell(p: Vec): number {
    const cx = Math.min(this.cols - 1, Math.max(0, Math.floor((p.x + this.bounds.hw) / CELL)));
    const cz = Math.min(this.rows - 1, Math.max(0, Math.floor((p.z + this.bounds.hd) / CELL)));
    let best = cz * this.cols + cx;
    if (this.free[best]) return best;
    let bd = Infinity;
    for (let z = Math.max(0, cz - 4); z <= Math.min(this.rows - 1, cz + 4); z++)
      for (let x = Math.max(0, cx - 4); x <= Math.min(this.cols - 1, cx + 4); x++) {
        const i = z * this.cols + x;
        const d = (x - cx) ** 2 + (z - cz) ** 2;
        if (this.free[i] && d < bd) {
          bd = d;
          best = i;
        }
      }
    return best;
  }

  private field(goal: number): Uint16Array {
    let f = this.fields.get(goal);
    if (f) return f;
    if (this.fields.size >= CACHE) this.fields.delete(this.fields.keys().next().value!);
    f = new Uint16Array(this.free.length).fill(FAR);
    f[goal] = 0;
    const queue = [goal];
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q];
      const x = i % this.cols;
      for (const n of [x > 0 ? i - 1 : -1, x < this.cols - 1 ? i + 1 : -1, i - this.cols, i + this.cols]) {
        if (n < 0 || n >= f.length || !this.free[n] || f[n] !== FAR) continue;
        f[n] = f[i] + 1;
        queue.push(n);
      }
    }
    this.fields.set(goal, f);
    return f;
  }

  /** `from`dan `to`ya gitmek için şu an yürünecek yön (birim); vardıysa sıfır. */
  dir(from: Vec, to: Vec): Vec {
    let aim = to;
    if (!clearLine(from, to, this.walls, this.r)) {
      // Alanı izle, doğrudan görülen en uzak hücreye yönel (ızgara köşelerinde zikzak olmasın).
      const f = this.field(this.cell(to));
      let i = this.cell(from);
      aim = this.center(i);
      for (let step = 0; step < 14 && f[i] > 0; step++) {
        const x = i % this.cols;
        let next = i;
        for (const n of [x > 0 ? i - 1 : -1, x < this.cols - 1 ? i + 1 : -1, i - this.cols, i + this.cols])
          if (n >= 0 && n < f.length && f[n] < f[next]) next = n;
        if (next === i) break;
        i = next;
        const c = this.center(i);
        if (step > 0 && !clearLine(from, c, this.walls, this.r * 0.9)) break;
        aim = c;
      }
    }
    const dx = aim.x - from.x;
    const dz = aim.z - from.z;
    const d = Math.hypot(dx, dz);
    return d < 0.12 ? { x: 0, z: 0 } : { x: dx / d, z: dz / d };
  }
}
