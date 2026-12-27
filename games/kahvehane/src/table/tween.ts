// Zaman çizelgesi: bütün hareket buradan, frame(dt) ile ilerler (duvar saati yok; dt = 0 her şeyi dondurur).
// Olaylar "şu saniyede şunu yap" diye baştan dizilir; clear() hepsini atar ve bekleyenleri serbest bırakır.

export type Ease = (k: number) => number;
export const ease = {
  linear: (k: number) => k,
  in: (k: number) => k * k * k,
  out: (k: number) => 1 - (1 - k) ** 3,
  inOut: (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
};
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const clamp01 = (k: number) => (k < 0 ? 0 : k > 1 ? 1 : k);

interface Job {
  at: number;
  run: () => void;
  /** clear() sırasında da çağrılsın mı (bekleyen söz çözülür). */
  always: boolean;
}

export class Timeline {
  now = 0;
  private jobs: Job[] = [];

  /** `delay` sn sonra çalıştır. */
  at(delay: number, run: () => void) {
    this.add(delay, run, false);
  }
  /** `delay` sn sonra ya da clear() ile çözülür. */
  wait(delay: number) {
    return new Promise<void>((done) => this.add(delay, done, true));
  }
  private add(delay: number, run: () => void, always: boolean) {
    const at = this.now + delay;
    // Zamana göre sıralı; aynı anda olanlar eklenme sırasında.
    let i = this.jobs.length;
    while (i > 0 && this.jobs[i - 1].at > at) i--;
    this.jobs.splice(i, 0, { at, run, always });
  }
  update(dt: number) {
    const end = this.now + dt;
    while (this.jobs.length && this.jobs[0].at <= end + 1e-6) {
      const j = this.jobs.shift()!;
      this.now = Math.max(this.now, j.at);
      j.run();
    }
    this.now = end;
  }
  clear() {
    const old = this.jobs;
    this.jobs = [];
    for (const j of old) if (j.always) j.run();
  }
}

/** Bir sayıyı hedefe yumuşak götürür; yolda hedef değişirse bulunduğu yerden sürer. */
export class Glide {
  private from: number;
  private to: number;
  private t = 0;
  private dur = 0;
  private curve: Ease = ease.inOut;
  constructor(public value = 0) {
    this.from = this.to = value;
  }
  go(to: number, dur: number, curve: Ease = ease.inOut) {
    this.from = this.value;
    this.to = to;
    this.t = 0;
    this.dur = dur;
    this.curve = curve;
    if (dur <= 0) this.value = to;
  }
  update(dt: number) {
    if (this.t >= this.dur) return;
    this.t = Math.min(this.dur, this.t + dt);
    this.value = lerp(this.from, this.to, this.curve(this.t / this.dur));
  }
}
