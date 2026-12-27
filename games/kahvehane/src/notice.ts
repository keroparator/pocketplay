// Pişti duyurusu, çizgi roman tarzı (Roket Ralli duyurularıyla aynı dil): patlama içinde simge,
// eğik kalın yazı, isim oyuncu renginde. Tek duyuru; yenisi eskisinin yerine geçer. Stil hud.css'te.
import { esc } from './hud';

const SHOW = 2.2;
const EXIT = 0.25;

/** Patlama şekli (100×100 kutuda 14 uçlu). */
const BURST = Array.from({ length: 28 }, (_, i) => {
  const a = (Math.PI * i) / 14;
  const r = i % 2 ? 34 : 48 * (i % 4 ? 0.9 : 1);
  return `${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');

/** İki kâğıt. */
const ICON =
  '<g stroke="#17171a" stroke-width="1.6" stroke-linejoin="round"><rect x="3" y="4" width="11" height="16" rx="2" fill="#ff5a36" transform="rotate(-12 8.5 12)"/><rect x="10" y="4" width="11" height="16" rx="2" fill="#ffc933" transform="rotate(10 15.5 12)"/></g>';

export class Notice {
  private el = document.createElement('div');
  private age = 0;

  constructor(parent: HTMLElement) {
    this.el.className = 'notices';
    parent.append(this.el);
  }

  show(kind: 'pisti' | 'vale', name: string, color: string) {
    this.age = 0;
    this.el.innerHTML = `<div class="ntc"><div class="nb"><svg viewBox="0 0 100 100"><polygon points="${BURST}"/></svg><svg class="ni" viewBox="0 0 24 24">${ICON}</svg></div><div class="nt"><span class="who" style="color:${color}">${esc(name)}</span><span>${kind === 'vale' ? 'VALE PİŞTİSİ!' : 'PİŞTİ!'}</span></div></div>`;
  }

  tick(dt: number) {
    // Duraklatmada CSS animasyonları da durur.
    this.el.classList.toggle('paused', dt <= 0);
    const e = this.el.firstElementChild;
    if (!e) return;
    this.age += dt;
    if (this.age >= SHOW) e.remove();
    else e.classList.toggle('out', this.age >= SHOW - EXIT);
  }

  clear() {
    this.el.replaceChildren();
  }
}
