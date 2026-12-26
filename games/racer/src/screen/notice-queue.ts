// Duyuruların sıra mantığı (DOM'suz, saf): tek büyük duyuru, altında en çok iki küçük satır.
// Görünüm notice.ts'te. Süreler sn; zaman yalnız tick(dt) ile yürür (duraklatmada dt = 0).

export const SHOW = 2.2; // bir duyurunun toplam süresi (giriş ve çıkış dahil)
export const EXIT = 0.25; // çıkış animasyonu
export const MIN_BIG = 0.9; // bekleyen varsa büyük duyuru en az bu kadar görünür
export const MIN_SMALL = 0.7; // bekleyen varsa küçük satır en az bu kadar görünür
export const MAX_WAIT = 1.5; // bu sürede sırası gelmeyen büyük duyuru küçük satıra düşer
export const SMALL_LINES = 2;

export interface Slot<T> {
  id: number;
  item: T;
  age: number;
  /** Çıkışa geçtiyse çıkışta geçen süre, yoksa null. */
  out: number | null;
}

export class NoticeQueue<T> {
  big: Slot<T> | null = null;
  small: Slot<T>[] = [];
  private waiting: { item: T; prio: number; wait: number }[] = [];
  private waitingSmall: T[] = [];
  private nextId = 1;

  /** prio: büyük duyurunun önceliği (büyük olan önce); null = küçük duyuru. */
  push(item: T, prio: number | null) {
    // Sırası süresinde gelmeyeceği baştan belliyse beklemeden küçük satıra.
    if (prio != null && this.eta(prio) <= MAX_WAIT) this.waiting.push({ item, prio, wait: 0 });
    else this.waitingSmall.push(item);
    this.fill();
  }

  /** Bu öncelikte yeni bir büyük duyurunun ekrana gelmesine kalan süre. */
  private eta(prio: number) {
    const b = this.big;
    if (!b) return 0;
    const left = b.out != null ? EXIT - b.out : Math.max(0, MIN_BIG - b.age) + EXIT;
    return left + this.waiting.filter((w) => w.prio >= prio).length * (MIN_BIG + EXIT);
  }

  tick(dt: number) {
    if (dt <= 0) return;
    for (const w of this.waiting) w.wait += dt;
    for (const s of this.small) this.age(s, dt);
    if (this.big) this.age(this.big, dt);
    if (this.big && this.big.out != null && this.big.out >= EXIT) this.big = null;
    this.small = this.small.filter((s) => s.out == null || s.out < EXIT);
    this.waiting = this.waiting.filter((w) => {
      if (w.wait <= MAX_WAIT) return true;
      this.waitingSmall.push(w.item);
      return false;
    });
    this.fill();
    this.leave(dt);
  }

  private age(s: Slot<T>, dt: number) {
    s.age += dt;
    if (s.out != null) s.out += dt;
  }

  private slot(item: T): Slot<T> {
    return { id: this.nextId++, item, age: 0, out: null };
  }

  /** Boş yerlere sıradakini koy. */
  private fill() {
    if (!this.big && this.waiting.length) {
      // En yüksek öncelik; eşitlikte geliş sırası.
      let best = 0;
      for (let i = 1; i < this.waiting.length; i++) if (this.waiting[i].prio > this.waiting[best].prio) best = i;
      this.big = this.slot(this.waiting.splice(best, 1)[0].item);
    }
    while (this.small.length < SMALL_LINES && this.waitingSmall.length) this.small.push(this.slot(this.waitingSmall.shift()!));
  }

  /** Süresi dolan ya da yerini bekleyen olan duyuruyu çıkışa al. */
  private leave(dt: number) {
    const eps = dt / 2;
    const b = this.big;
    if (b && b.out == null && (b.age >= SHOW - EXIT - eps || (this.waiting.length > 0 && b.age >= MIN_BIG - eps))) b.out = 0;
    // Bekleyen küçük sayısı kadar satır (en eskiden) boşaltılır.
    let need = this.waitingSmall.length - this.small.filter((s) => s.out != null).length;
    for (const s of this.small) {
      if (s.out != null) continue;
      if (s.age >= SHOW - EXIT - eps) s.out = 0;
      else if (need > 0 && s.age >= MIN_SMALL - eps) {
        s.out = 0;
        need--;
      }
    }
  }

  clear() {
    this.big = null;
    this.small = [];
    this.waiting = [];
    this.waitingSmall = [];
  }
}
