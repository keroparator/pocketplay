// Koltuk düzeni (saf mantık, DOM yok): katılış sırasıyla oturma, ←→ ile boş koltuğa geçme, hazır olma.
// Boş koltuklar maçta bot olur; koltuktan fazlası "Ayakta" bekler. Testi: test/seats.test.ts.

export interface Person {
  id: string;
  name: string;
  color: string;
  admin?: boolean;
  away?: boolean;
}

export interface Member extends Person {
  ready: boolean;
}

export type Key = 'up' | 'down' | 'left' | 'right' | 'a' | 'b';
export type SeatCount = 2 | 3 | 4;
/** 'start': maçı başlat, 'back': menüye dön. */
export type SeatAction = 'start' | 'back' | null;

/** Koltuk → masadaki yer (0 güney, 1 doğu, 2 kuzey, 3 batı). */
export const PLACES: Record<SeatCount, readonly (0 | 1 | 2 | 3)[]> = {
  2: [0, 2],
  3: [0, 1, 3],
  4: [0, 1, 2, 3],
};

/** Eşlide takım: karşılıklı oturanlar (koltuk 0+2 ve 1+3). */
export const teamOf = (seat: number) => (seat % 2) as 0 | 1;

export class Seats {
  slots: (Member | null)[] = [];
  standing: Member[] = [];
  count: SeatCount = 4;

  /** Koltuk ekranına giriş: eski yerler korunur, ayaktakiler boş yerlere oturur, hazırlar sıfırlanır. */
  open(players: readonly Person[], count: SeatCount) {
    const old = this.slots;
    this.count = count;
    this.slots = Array.from({ length: count }, (_, i) => old[i] ?? null);
    this.standing = [...old.slice(count).filter((m): m is Member => !!m), ...this.standing];
    this.sync(players);
    for (const m of [...this.slots, ...this.standing]) if (m) m.ready = false;
    const order = players.map((p) => p.id);
    this.standing.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    while (this.standing.length && this.slots.includes(null)) this.slots[this.slots.indexOf(null)] = this.standing.shift()!;
  }

  /** Oyuncu listesi değişti: ayrılan kalkar, yeni gelen boş yere oturur (yoksa ayakta kalır). */
  sync(players: readonly Person[]) {
    const byId = new Map(players.map((p) => [p.id, p]));
    const update = (m: Member): Member | null => {
      const p = byId.get(m.id);
      if (!p) return null;
      byId.delete(m.id);
      return { ...p, ready: m.ready };
    };
    this.slots = this.slots.map((m) => m && update(m));
    this.standing = this.standing.map(update).filter((m): m is Member => !!m);
    for (const p of byId.values()) {
      const m = { ...p, ready: false };
      const free = this.slots.indexOf(null);
      if (free >= 0) this.slots[free] = m;
      else this.standing.push(m);
    }
  }

  seatOf(id: string) {
    return this.slots.findIndex((m) => m?.id === id);
  }

  /** Bağlı olan bütün oturanlar hazır mı (en az bir bağlı oturan gerekir). */
  get allReady() {
    const here = this.slots.filter((m): m is Member => !!m && !m.away);
    return here.length > 0 && here.every((m) => m.ready);
  }

  press(id: string, pressed: readonly Key[]): SeatAction {
    let action: SeatAction = null;
    for (const k of pressed) {
      const seat = this.seatOf(id);
      const m = seat >= 0 ? this.slots[seat]! : this.standing.find((s) => s.id === id);
      if (!m) return action;
      if (k === 'left' || k === 'right') this.move(m, seat, k === 'left' ? -1 : 1);
      else if (k === 'a') {
        if (m.admin && this.allReady && (seat < 0 || m.ready)) action = 'start';
        else if (seat < 0) this.move(m, seat, 1);
        else m.ready = true;
      } else if (k === 'b') {
        if (m.ready) m.ready = false;
        else if (m.admin) action = 'back';
      }
    }
    return action;
  }

  /** dir yönündeki ilk boş koltuğa geç (başa sarar). Ayaktaki için sıradaki boş koltuk. */
  private move(m: Member, from: number, dir: 1 | -1) {
    const n = this.count;
    const start = from >= 0 ? from : dir > 0 ? -1 : n;
    for (let i = 1; i <= n; i++) {
      const to = (((start + dir * i) % n) + n) % n;
      if (this.slots[to]) continue;
      if (from >= 0) this.slots[from] = null;
      else this.standing = this.standing.filter((s) => s !== m);
      this.slots[to] = m;
      return;
    }
  }
}
