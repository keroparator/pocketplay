// Pist seçimi (oyun menüsü): üç pist kartı, altta Mod / Botlar / BAŞLA şeridi, oyuncular.
// DOM bir kez kurulur, sonraki çizimler yalnız sınıf ve metin günceller (CSS geçişleri sürsün).
// Kart görüntüleri `node scripts/track-cards.mjs` ile gerçek oyundan üretilir.
import './select.css';
import type { TrackInfo } from '../protocol';
import city from './cards/city.jpg';
import cityBg from './cards/city-bg.jpg';
import forest from './cards/forest.jpg';
import forestBg from './cards/forest-bg.jpg';
import snow from './cards/snow.jpg';
import snowBg from './cards/snow-bg.jpg';

const IMAGES: Record<string, { card: string; bg: string }> = {
  city: { card: city, bg: cityBg },
  forest: { card: forest, bg: forestBg },
  snow: { card: snow, bg: snowBg },
};

// Menü açılmadan ön yükleme: seçim değişince boş kare görünmesin.
const preload = Object.values(IMAGES).flatMap(({ card, bg }) =>
  [card, bg].map((src) => {
    const img = new Image();
    img.src = src;
    return img;
  }),
);
const ready = Promise.allSettled(preload.map((i) => i.decode()));

/** Kart yerleşimi (birim: --u; 1920x1080'de 20px). Kartlar seçili boyda (32x27) çizilip ölçeklenir. */
const CARD_W = 32;
const GAP = 1.6;
const SMALL = 0.75;
/** Kupada üç kart eşit boyda. */
const CUP = 0.86;

export interface SelectState {
  tracks: { info: TrackInfo; path: string }[];
  sel: number;
  adminName: string;
  players: { name: string; color: string }[];
  standalone: boolean;
  /** null: bot kutusu yok (doğrudan açılış). */
  bots: { on: boolean; n: number } | null;
  /** Odaktaki öğe: 'mode' | 'track' | 'bots' | 'drift' | 'start'. */
  focus: string;
  cup: { on: boolean; races: number };
  /** null: kutu yok (deneme modu dışında). DRIFT_FREN_SECIMI */
  driftBrake: boolean | null;
}

const el = <T extends Element>(root: Element, sel: string) => root.querySelector(sel) as T;

export class SelectScreen {
  private cards: HTMLElement[] = [];
  private bgs: HTMLElement[] = [];
  private playersKey = '';

  constructor(private root: HTMLElement) {
    root.classList.add('wait');
    void ready.then(() => root.classList.remove('wait'));
  }

  private build(tracks: SelectState['tracks'], drift: boolean) {
    // Görseli olmayan pist (deneme) düz zeminli kartla görünür (src'siz img çerçeve çizer; arka planda sıra
    // bozulmasın diye boş öğe).
    const img = (url: string | undefined, none = '') => (url ? `<img alt="" src="${url}">` : none);
    // DOM yeniden kuruluyor: oyuncu adları da yeniden yazılsın.
    this.playersKey = '';
    this.root.innerHTML = `<div class="bg">${tracks.map((t) => `${img(IMAGES[t.info.id]?.bg, '<i></i>')}`).join('')}</div>
      <div class="sh"></div>
      <div class="stage">
        <h1>Roket <span>Ralli</span></h1>
        <div class="cards">${tracks
          .map(
            (t) => `<div class="card"><div class="in">${img(IMAGES[t.info.id]?.card)}<div class="dim"></div><div class="shade"></div>
              <svg class="m" viewBox="0 0 260 200"><path d="${t.path}" fill="none" stroke="#f4f4f5" stroke-width="12" stroke-linejoin="round"/></svg>
              <div class="tx"><h2></h2><p></p></div></div><div class="fr"></div></div>`,
          )
          .join('')}</div>
        <div class="bar">
          <div class="o mode"><span class="k">Mod</span><span class="v"></span></div>
          <div class="o bots"><span class="k">Botlar</span><span class="v"></span></div>
          ${drift ? '<div class="o drift"><span class="k">Driftte fren</span><span class="v"></span></div>' : ''}
          <div class="go">BAŞLA</div>
        </div>
        <div class="pls"></div>
        <div class="who"></div>
      </div>`;
    this.cards = [...this.root.querySelectorAll<HTMLElement>('.card')];
    this.bgs = [...this.root.querySelectorAll<HTMLElement>('.bg > *')];
    tracks.forEach((t, i) => {
      el(this.cards[i], 'h2').textContent = t.info.title;
      el(this.cards[i], 'p').textContent = t.info.sub;
    });
  }

  show(s: SelectState) {
    if (this.cards.length !== s.tracks.length) this.build(s.tracks, s.driftBrake != null);
    this.root.classList.remove('hidden');

    const cup = s.cup.on;
    const scales = s.tracks.map((_, i) => (cup ? CUP : i === s.sel ? 1 : SMALL));
    const total = scales.reduce((a, k) => a + k * CARD_W, 0) + GAP * (scales.length - 1);
    // Dördüncü kart (deneme pisti) sahneye sığsın diye hepsi birlikte küçülür.
    const fit = Math.min(1, 92 / total);
    let left = -total / 2;
    this.cards.forEach((c, i) => {
      const w = scales[i] * CARD_W;
      c.style.transform = `translateX(calc(var(--u) * ${((left + w / 2) * fit).toFixed(3)})) scale(${scales[i] * fit})`;
      left += w + GAP;
      c.classList.toggle('on', !cup && i === s.sel);
      this.bgs[i].classList.toggle('on', i === s.sel);
    });
    const row = el<HTMLElement>(this.root, '.cards');
    row.classList.toggle('kupa', cup);
    row.classList.toggle('focus', s.focus === 'track');

    const mode = el(this.root, '.o.mode');
    el(mode, '.v').textContent = cup ? `Kupa · ${s.cup.races} pist, rastgele sıra` : 'Tek yarış';
    mode.classList.toggle('focus', s.focus === 'mode');
    const bots = el(this.root, '.o.bots');
    bots.classList.toggle('hidden', !s.bots);
    bots.classList.toggle('focus', s.focus === 'bots');
    if (s.bots) el(bots, '.v').textContent = !s.bots.on ? 'Kapalı' : s.bots.n ? `Açık · ${s.bots.n} bot` : 'Yer yok';
    if (s.driftBrake != null) {
      const drift = el(this.root, '.o.drift');
      el(drift, '.v').textContent = s.driftBrake ? 'Açık' : 'Kapalı';
      drift.classList.toggle('focus', s.focus === 'drift');
    }
    el(this.root, '.go').classList.toggle('focus', s.focus === 'start');

    const key = JSON.stringify(s.players.map((p) => [p.name, p.color]));
    if (key !== this.playersKey) {
      this.playersKey = key;
      const pls = el<HTMLElement>(this.root, '.pls');
      // Kalabalıkta iki sıra: uzun isimler yan yana sığmaz.
      pls.classList.toggle('many', s.players.length > 5);
      pls.replaceChildren(
        ...s.players.map((p) => {
          const span = document.createElement('span');
          const box = document.createElement('i');
          box.style.background = p.color;
          span.append(box, p.name);
          return span;
        }),
      );
    }

    const who = el(this.root, '.who');
    const bold = document.createElement('b');
    bold.textContent = s.standalone ? 'Oklar' : s.adminName;
    who.replaceChildren(bold, ...(s.standalone ? [' gez · ', Object.assign(document.createElement('b'), { textContent: 'Enter' }), ' seç'] : [' seçiyor']));
  }

  hide() {
    this.root.classList.add('hidden');
  }
}
