// Ortak kumandanın çıkışı: oyunda pad paketleri (hızlı kanal), platform menüsünde gezinme (nav).
import { PAD_KEYS, type CtrlMsg, type NavKey, type PadKey } from '@pocketplay/protocol';

/** Oyun sırasında durum değişmese de bu aralıkla yeniden gönderilir (kayıp paket telafisi). */
const REFRESH_MS = 200;
/** Değişiklikten sonra bir kez daha gönder: hızlı kanal kayıplı, ilk paket düşebilir. */
const ECHO_MS = 60;

/** Sayfa açılışına özgü kimlik: sayaçlar sıfırdan başlayınca ekran sahte basış saymasın. */
const EPOCH = (Math.random() * 65536) | 0;
/** Tuş başına basış sayaçları (mod 256). Sayfa boyunca yaşar; bileşen yeniden kurulsa da sürer. */
const counts = PAD_KEYS.map(() => 0);

export type Send = (m: CtrlMsg, fast?: boolean) => void;

/** Oyun fazı: pad durumunu ekrana taşır. */
export class PadWire {
  private bits = 0;
  private stick = 0;
  private refresh: ReturnType<typeof setInterval>;
  private echo: ReturnType<typeof setTimeout> | null = null;

  constructor(private send: Send) {
    this.refresh = setInterval(() => this.flush(), REFRESH_MS);
    this.flush();
  }

  /** bits: şu an basılı tuşlar; down: bu olayda yeni basılanlar; stick: joystick kodu (0 merkez). */
  set(bits: number, down: number, stick = 0) {
    for (let i = 0; i < PAD_KEYS.length; i++) if (down & (1 << i)) counts[i] = (counts[i] + 1) % 256;
    this.bits = bits;
    this.stick = stick;
    this.flush();
    if (this.echo) clearTimeout(this.echo);
    this.echo = setTimeout(() => {
      this.echo = null;
      this.flush();
    }, ECHO_MS);
  }

  private flush() {
    this.send({ t: 'pad', s: this.bits, n: [...counts], e: EPOCH, d: this.stick }, true);
  }

  stop() {
    clearInterval(this.refresh);
    if (this.echo) clearTimeout(this.echo);
    if (this.bits || this.stick) {
      this.bits = 0;
      this.stick = 0;
      this.flush();
    }
  }
}

const NAV: Record<PadKey, NavKey> = { up: 'up', down: 'down', left: 'left', right: 'right', a: 'ok', b: 'back' };
const REPEAT_DELAY_MS = 420;
const REPEAT_MS = 150;

/** Platform menüsü: yön = gezinme (basılı tutunca tekrar), A = seç, B = geri. Güvenilir kanal. */
export class MenuNav {
  private held: PadKey | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private send: Send) {}

  set(bits: number, down: number) {
    PAD_KEYS.forEach((k, i) => {
      if (down & (1 << i)) this.send({ t: 'nav', k: NAV[k] });
    });
    // Tekrar: en son basılan yön, bırakılana kadar.
    const dirs = PAD_KEYS.slice(0, 4).filter((_, i) => bits & (1 << i));
    const newest = PAD_KEYS.slice(0, 4).find((_, i) => down & (1 << i));
    const next = newest ?? (this.held && dirs.includes(this.held) ? this.held : null);
    if (next === this.held && !newest) return;
    this.clear();
    this.held = next;
    if (next) this.timer = setTimeout(() => this.repeat(), REPEAT_DELAY_MS);
  }

  private repeat() {
    if (!this.held) return;
    this.send({ t: 'nav', k: NAV[this.held] });
    this.timer = setTimeout(() => this.repeat(), REPEAT_MS);
  }

  private clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.held = null;
  }

  stop() {
    this.clear();
  }
}
