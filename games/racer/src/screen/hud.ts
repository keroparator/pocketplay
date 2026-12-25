// Ekran HUD'u (HTML overlay): sıralama, tur, afiş, bildirim, geri sayım ve başlangıç ışıkları,
// SON TUR duyurusu, açılış turu yazısı, isim etiketleri ve araç üstü eşya simgeleri, mini harita, pist seçimi. Sade, TV'den
// okunur. Sonuç/kürsü ekranı podium.ts'de.
import './hud.css';
import type { ItemKind, TrackInfo } from '../protocol';
import { fmtTime } from './util';

export const ICONS: Record<ItemKind, string> = {
  rocket:
    '<svg viewBox="0 0 24 24"><path fill="#ff5a36" d="M14 3c3.5 0 6 1 7 2-0.2 3.6-1.8 6.6-4.6 8.8L15 18l-3-1-4-4-1-3 4.2-1.4C12.5 6 13 4 14 3z"/><circle cx="15.5" cy="8.5" r="1.8" fill="#f4f4f5"/><path fill="#ffb020" d="M7 14l3 3-4.5 3.5L3 21l.5-2.5z"/></svg>',
  shield:
    '<svg viewBox="0 0 24 24"><path fill="#4cc3ff" d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/><path fill="#c9f1ff" d="M12 5l5 2v4c0 3.4-2.2 6.2-5 7.6z"/></svg>',
  turbo: '<svg viewBox="0 0 24 24"><path fill="#ffc933" d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg>',
  // Zıplatan kutu: sarı taban, kalın zikzak yay, mercan tabla (araç üstünde küçük boyda okunsun).
  spring:
    '<svg viewBox="0 0 24 24"><path fill="none" stroke="#f4f4f5" stroke-width="3" stroke-linejoin="round" d="M7 18l10-3-10-3 10-3"/><rect x="3" y="2" width="18" height="6" rx="1.5" fill="#ff5a36"/><rect x="3" y="17" width="18" height="5" rx="1.5" fill="#ffc933"/></svg>',
};

export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const h = (cls: string, html = '') => {
  const e = document.createElement('div');
  e.className = cls;
  e.innerHTML = html;
  return e;
};

export interface StandRow {
  id: string;
  name: string;
  color: string;
  place: number;
  lap: number;
  laps: number;
  time: number | null;
}

export interface TagInfo {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  visible: boolean;
  stun: boolean;
  item: ItemKind | null;
  /** Verilirse yalnız eşya simgesi, bu boyda (px; yarış). Yoksa isim etiketi. */
  size?: number;
}

export class Hud {
  private stand = h('standings panel');
  private lap = h('lapbox panel');
  private bannerEl = h('banner');
  private toasts = h('toasts');
  private countEl = h('count');
  private lightsEl = h('lights', '<i></i><i></i><i></i>');
  private announceEl = h('announce', '<span></span>');
  private introEl = h('intro hidden');
  private tagsEl = h('tags');
  private mini = h('minimap panel');
  private selectEl = h('select hidden');
  private tags = new Map<string, HTMLElement>();
  private bannerT = 0;
  private announceT = 0;
  private miniDots = new Map<string, SVGCircleElement>();
  private standKey = '';

  constructor(private root: HTMLElement) {
    root.append(this.tagsEl, this.stand, this.lap, this.mini, this.introEl, this.bannerEl, this.announceEl, this.toasts, this.lightsEl, this.countEl, this.selectEl);
  }

  setRaceVisible(on: boolean) {
    for (const e of [this.stand, this.lap, this.mini, this.tagsEl]) e.classList.toggle('hidden', !on);
  }

  /** Yalnız sıralama, tur ve harita panelleri (açılış turunda gizli, etiketler kalır). */
  setPanelsVisible(on: boolean) {
    for (const e of [this.stand, this.lap, this.mini]) e.classList.toggle('hidden', !on);
  }

  // ---------------------------------------------------- seçim
  /**
   * Pist seçimi (oyun menüsü). Yönetici ortak kumandayla gezer: ↑↓ satır, ←→ değer, A seç.
   * focus: odaktaki satır ('mode' | 'track' | 'bots' | 'start'); bots null ise bot satırı yok.
   * cup: mod satırı (Tek yarış / Kupa); kupada pist kartları sönük, pistler rastgele.
   */
  showSelect(
    tracks: { info: TrackInfo; path: string }[],
    sel: number,
    adminName: string,
    players: { name: string; color: string }[],
    standalone: boolean,
    bots: { on: boolean; n: number } | null = null,
    focus = 'track',
    cup: { on: boolean; races: number } = { on: false, races: 0 },
  ) {
    this.selectEl.classList.remove('hidden');
    const cards = tracks
      .map(
        (t, i) => `<div class="card${i === sel ? ' on' : ''}">
          <svg viewBox="0 0 320 180"><path d="${t.path}" fill="none" stroke="#3a3a42" stroke-width="16" stroke-linejoin="round"/>
          <path d="${t.path}" fill="none" stroke="${i === sel ? '#ff5a36' : '#a1a1aa'}" stroke-width="6" stroke-linejoin="round"/></svg>
          <h2>${esc(t.info.title)}</h2><p>${esc(t.info.sub)}</p></div>`,
      )
      .join('');
    const pl = players.map((p) => `<div class="p"><span class="dot" style="background:${p.color}"></span>${esc(p.name)}</div>`).join('');
    const botText = bots ? (bots.on ? (bots.n ? `8'e tamamla · +${bots.n} bot` : 'Botlara yer yok') : 'Kapalı') : '';
    const opts =
      (bots
        ? `<div class="opt${focus === 'bots' ? ' focus' : ''}${bots.on ? '' : ' off'}"><span class="k">Botlar</span><span class="v">${botText}</span></div>`
        : '') + `<div class="go${focus === 'start' ? ' focus' : ''}">BAŞLA</div>`;
    const hint = standalone
      ? '<b>Oklar</b> gez · <b>Enter</b> seç'
      : `<b>${esc(adminName)}</b> kumandayla seçer · yön ve A`;
    const modeText = cup.on ? `Kupa · ${cup.races} yarış` : 'Tek yarış';
    const mode = `<div class="opts"><div class="opt mode${focus === 'mode' ? ' focus' : ''}"><span class="k">Mod</span><span class="v">${modeText}</span></div></div>`;
    this.selectEl.innerHTML = `<h1>Roket <span>Ralli</span></h1>${mode}<div class="cards${focus === 'track' ? ' focus' : ''}${cup.on ? ' off' : ''}">${cards}</div><div class="opts">${opts}</div><div class="players">${pl}</div><div class="hint">${hint}</div>`;
  }
  hideSelect() {
    this.selectEl.classList.add('hidden');
  }

  // ---------------------------------------------------- yarış
  setStandings(rows: StandRow[]) {
    const key = JSON.stringify(rows.map((r) => [r.id, r.lap, r.time != null]));
    if (key === this.standKey) return;
    this.standKey = key;
    this.stand.innerHTML = rows
      .map(
        (r) => `<div class="row${r.place === 1 ? ' first' : ''}"><span class="pl">${r.place}</span><span class="dot" style="background:${r.color}"></span>
        <span class="nm">${esc(r.name)}</span><span class="lp${r.time != null ? ' fin' : ''}">${r.time != null ? fmtTime(r.time) : `${r.lap}/${r.laps}`}</span></div>`,
      )
      .join('');
  }

  setLap(lap: number, laps: number, time: number) {
    this.lap.innerHTML = `<div class="l">TUR</div><div class="v">${lap}<small>/${laps}</small></div><div class="t">${fmtTime(time)}</div>`;
  }

  /**
   * Geri sayım (yalnız büyük ekranda): 3, 2, 1 rakamı ekran yüksekliğinin ~%30'u; başlangıç
   * ışıkları her rakamda bir lamba yakar (kırmızı), 0 = BAŞLA: üçü birden yeşil. null = gizle.
   */
  countdown(n: number | null) {
    clearTimeout(this.countTimer);
    if (n == null) {
      this.countEl.className = 'count';
      this.lightsEl.className = 'lights';
      return;
    }
    const go = n <= 0;
    this.countEl.textContent = go ? 'BAŞLA!' : String(n);
    this.countEl.className = 'count';
    void this.countEl.offsetWidth;
    this.countEl.className = `count on${go ? ' start' : ''}`;
    this.lightsEl.className = `lights on ${go ? 'green' : `n${4 - n}`}`;
    if (go) this.countTimer = window.setTimeout(() => this.countdown(null), 1000);
  }
  private countTimer = 0;

  /** Herkesi ilgilendiren kısa duyuru (SON TUR): ekranı boydan geçen şerit, time sn. */
  announce(text: string, time = 1.8) {
    // Duyuru sürerken üstteki olay afişi kapanır (aynı yerde üst üste binmesin).
    this.bannerEl.className = 'banner';
    this.bannerT = 0;
    this.announceT = time;
    const span = this.announceEl.firstElementChild as HTMLElement;
    span.textContent = text;
    this.announceEl.className = 'announce';
    void this.announceEl.offsetWidth;
    this.announceEl.style.setProperty('--dur', `${time}s`);
    this.announceEl.className = 'announce on';
  }

  /**
   * Açılış turu yazısı: köşede pist adı ve tur sayısı, sağ altta sessiz atlama göstergesi.
   * null = gizle.
   */
  intro(info: { title: string; laps: number; skipKey: string; cup?: string } | null) {
    if (!info) {
      this.introEl.classList.add('hidden');
      return;
    }
    this.introEl.innerHTML = `<div class="ttl"><h1>${esc(info.title)}</h1><p>${info.laps} tur${info.cup ? ` · <span class="cupn">${esc(info.cup)}</span>` : ''}</p></div><div class="skip"><b>${esc(info.skipKey)}</b>Geç</div>`;
    this.introEl.classList.remove('hidden', 'notitle');
  }

  /** Açılış turunda pist adı yalnız ilk çekimlerde (araç tanıtımında isimlere yer kalsın). */
  introTitle(on: boolean) {
    this.introEl.classList.toggle('notitle', !on);
  }

  /** Araç tanıtımında isim etiketleri büyük. */
  setTagsBig(on: boolean) {
    if (this.tagsEl.classList.contains('big') === on) return;
    this.tagsEl.classList.toggle('big', on);
    this.tagSize.clear();
  }

  banner(text: string, accent = false, time = 1.8) {
    if (this.announceT > 0) return this.toast(text);
    this.bannerEl.textContent = text;
    this.bannerEl.className = `banner on${accent ? ' accent' : ''}`;
    this.bannerT = time;
  }

  toast(text: string, color?: string) {
    const t = h('toast', `${color ? `<span class="dot" style="background:${color}"></span>` : ''}${esc(text)}`);
    this.toasts.prepend(t);
    while (this.toasts.children.length > 4) this.toasts.lastElementChild!.remove();
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3100);
  }

  tick(dt: number) {
    if (this.announceT > 0) this.announceT -= dt;
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.bannerEl.className = 'banner';
    }
  }

  /** Etiketlerin yumuşatılmış dikey kayması (çakışma çözümü), ve ölçülen boyutları. */
  private tagDy = new Map<string, number>();
  private tagSize = new Map<string, { w: number; h: number }>();
  /** Etiketler şu an yalnız simge mi (yarış). */
  private iconTags = false;

  /**
   * Kalabalıkta etiketler üst üste binmesin: kameraya yakın (ekranda alttaki) etiket yerinde kalır,
   * arkadakiler çakıştıkları etiketin üstüne itilir. Kayma yumuşatılır (titreme olmasın).
   */
  private declutter(list: TagInfo[]) {
    const vis = list.filter((t) => t.visible).sort((a, b) => b.y - a.y);
    const placed: { l: number; r: number; t: number; b: number }[] = [];
    for (const t of vis) {
      const sz = t.size ? { w: t.size, h: t.size } : (this.tagSize.get(t.id) ?? { w: 90, h: 30 });
      let bottom = t.y;
      for (let i = 0; i < 6; i++) {
        const hit = placed.find((q) => t.x + sz.w / 2 > q.l && t.x - sz.w / 2 < q.r && bottom > q.t && bottom - sz.h < q.b);
        if (!hit) break;
        bottom = hit.t - 2;
      }
      placed.push({ l: t.x - sz.w / 2, r: t.x + sz.w / 2, t: bottom - sz.h, b: bottom });
      const target = bottom - t.y;
      const prev = this.tagDy.get(t.id) ?? target;
      const dy = prev + (target - prev) * 0.25;
      this.tagDy.set(t.id, dy);
      t.y += dy;
    }
  }

  setTags(list: TagInfo[]) {
    const seen = new Set<string>();
    // Görünüm değişince önceki görünümün ölçüsü ve kayması geçersiz.
    const icons = list.some((t) => t.size);
    if (icons !== this.iconTags) {
      this.iconTags = icons;
      this.tagSize.clear();
      this.tagDy.clear();
    }
    this.declutter(list);
    for (const t of list) {
      seen.add(t.id);
      let e = this.tags.get(t.id);
      if (!e) {
        e = h('tag', `<span class="dot" style="background:${t.color}"></span><span>${esc(t.name)}</span><span class="ic"></span>`);
        e.dataset.item = '';
        this.tagsEl.append(e);
        this.tags.set(t.id, e);
      }
      e.style.display = t.visible ? '' : 'none';
      if (!t.visible) {
        // Sonraki görünüşte eski kaymadan süzülmesin.
        if (icons) this.tagDy.delete(t.id);
        continue;
      }
      e.style.transform = `translate(${t.x.toFixed(1)}px, ${t.y.toFixed(1)}px) translate(-50%, -100%)`;
      e.classList.toggle('icon', icons);
      e.classList.toggle('stun', !icons && t.stun);
      const size = t.size ? `${t.size}px` : '';
      if (e.style.width !== size) e.style.width = e.style.height = size;
      const it = t.item ?? '';
      if (e.dataset.item !== it) {
        e.dataset.item = it;
        e.classList.toggle('has', !!t.item);
        e.querySelector('.ic')!.innerHTML = t.item ? ICONS[t.item] : '';
        this.tagSize.delete(t.id);
      }
      // Simgenin boyu belli; yalnız isimli etiket ölçülür (gizliyken ölçü alınmaz).
      if (!icons && !this.tagSize.has(t.id) && e.offsetWidth) this.tagSize.set(t.id, { w: e.offsetWidth, h: e.offsetHeight });
    }
    for (const [id, e] of this.tags) if (!seen.has(id)) {
      e.remove();
      this.tags.delete(id);
      this.tagDy.delete(id);
      this.tagSize.delete(id);
    }
  }

  setMinimap(path: string) {
    this.mini.innerHTML = `<svg viewBox="0 0 260 200"><path d="${path}" fill="none" stroke="#f4f4f5" stroke-opacity="0.85" stroke-width="7" stroke-linejoin="round"/></svg>`;
    this.miniDots.clear();
  }

  setMiniDots(dots: { id: string; color: string; x: number; y: number; lead: boolean }[]) {
    const svg = this.mini.querySelector('svg');
    if (!svg) return;
    for (const d of dots) {
      let c = this.miniDots.get(d.id);
      if (!c) {
        c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('r', '7');
        c.setAttribute('stroke', '#1c1c20');
        c.setAttribute('stroke-width', '2.5');
        c.setAttribute('fill', d.color);
        svg.append(c);
        this.miniDots.set(d.id, c);
      }
      c.setAttribute('cx', d.x.toFixed(1));
      c.setAttribute('cy', d.y.toFixed(1));
    }
    for (const [id, c] of this.miniDots) if (!dots.some((d) => d.id === id)) {
      c.remove();
      this.miniDots.delete(id);
    }
  }

  // ---------------------------------------------------- faz değişimi
  /** Afiş, bildirim, sayım ve duyuruları temizle (faz değişiminde). */
  clearEvents() {
    this.toasts.innerHTML = '';
    this.bannerEl.className = 'banner';
    this.bannerT = 0;
    this.announceEl.className = 'announce';
    this.announceT = 0;
    this.countdown(null);
    this.intro(null);
  }
}
