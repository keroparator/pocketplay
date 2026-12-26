// Yarış içi duyurular, çizgi roman tarzı: üst ortada eğik kalın yazı (isim araç renginde, olay beyaz),
// solda patlama içinde olay simgesi. Çarparak girer, küçülerek çıkar. Büyük duyuru tek; bağlantı ve
// geri getirme haberleri altında küçük satır. Sıra mantığı notice-queue.ts'te.
import './notice.css';
import { NoticeQueue, type Slot } from './notice-queue';

export type NoticeKind = 'lastLap' | 'win' | 'rocket' | 'spring' | 'fall' | 'shield' | 'finish' | 'off' | 'back' | 'regroup';

export interface Notice {
  kind: NoticeKind;
  /** Araç adı (yoksa yalnız olay yazılır: SON TUR). */
  name?: string;
  color?: string;
  text: string;
}

/** Büyük duyuruların önceliği; listede olmayan tür küçük satır. */
const PRIO: Partial<Record<NoticeKind, number>> = { lastLap: 2, win: 2, rocket: 1, spring: 0, fall: 0, shield: 0, finish: 0 };

const line = (body: string) =>
  `<g fill="none" stroke="#17171a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
const ICON: Record<NoticeKind, string> = {
  rocket:
    '<path fill="#ff5a36" d="M14 3c3.5 0 6 1 7 2-.2 3.6-1.8 6.6-4.6 8.8L15 18l-3-1-4-4-1-3 4.2-1.4C12.5 6 13 4 14 3z"/><circle cx="15.5" cy="8.5" r="1.8" fill="#f4f4f5"/><path fill="#ffb020" d="M7 14l3 3-4.5 3.5L3 21l.5-2.5z"/>',
  shield: '<path fill="#4cc3ff" d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/><path fill="#c9f1ff" d="M12 5l5 2v4c0 3.4-2.2 6.2-5 7.6z"/>',
  spring:
    '<path fill="none" stroke="#17171a" stroke-width="3" stroke-linejoin="round" d="M7 18l10-3-10-3 10-3"/><rect x="3" y="2" width="18" height="6" rx="1.5" fill="#ff5a36"/><rect x="3" y="17" width="18" height="5" rx="1.5" fill="#ffc933"/>',
  fall: '<path fill="#ff5a36" d="M9 2h6v9h5l-8 10L4 11h5z"/>',
  lastLap:
    '<path fill="#8a8a94" d="M4 2h2.4v20H4z"/><path fill="#f4f4f5" d="M6 3h15v11H6z"/><path fill="#17171a" d="M6 3h3.75v3.67H6zM13.5 3h3.75v3.67H13.5zM9.75 6.67h3.75v3.66H9.75zM17.25 6.67H21v3.66h-3.75zM6 10.33h3.75V14H6zM13.5 10.33h3.75V14H13.5z"/>',
  finish: '<path fill="#8a8a94" d="M4 2h2.4v20H4z"/><path fill="#3ddc84" stroke="#17171a" stroke-width="1" stroke-linejoin="round" d="M6 3h15l-3.5 5.5L21 14H6z"/>',
  win: '<path fill="none" stroke="#ffb020" stroke-width="2.4" d="M7 5H3.5c0 4 1.5 5.5 4 5.5M17 5h3.5c0 4-1.5 5.5-4 5.5"/><path fill="#ffc933" d="M6.5 2h11v7a5.5 5.5 0 0 1-11 0z"/><path fill="#ffb020" d="M10.5 14h3v4h-3zM7 18h10v4H7z"/>',
  off: line('<path d="M4 9a12 12 0 0 1 16 0M8 13a6 6 0 0 1 8 0M12 18h.01M4 3l16 18"/>'),
  back: line('<path d="M4 9a12 12 0 0 1 16 0M8 13a6 6 0 0 1 8 0M12 18h.01"/>'),
  regroup: line('<path d="M4 12a8 8 0 1 0 3-6.2M4 4v5h5"/>'),
};

/** Patlama şekli (100×100 kutuda 14 uçlu). */
const BURST = Array.from({ length: 28 }, (_, i) => {
  const a = (Math.PI * i) / 14;
  const r = i % 2 ? 34 : 48 * (i % 4 ? 0.9 : 1);
  return `${(50 + r * Math.cos(a)).toFixed(1)},${(50 + r * Math.sin(a)).toFixed(1)}`;
}).join(' ');

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const up = (s: string) => esc(s.toLocaleUpperCase('tr'));
const div = (cls: string) => {
  const e = document.createElement('div');
  e.className = cls;
  return e;
};

export class Notices {
  readonly el = div('notices');
  private bigBox = div('nbig');
  private smallBox = div('nsmall');
  private queue = new NoticeQueue<Notice>();
  private shown = new Map<number, HTMLElement>();

  /** room: ortada duyuruya kalan genişlik (px); sıralama ve tur kutusu arası. */
  constructor(private room: () => number) {
    this.el.append(this.bigBox, this.smallBox);
    addEventListener('resize', () => this.shown.forEach((e) => this.fit(e)));
  }

  push(n: Notice) {
    this.queue.push(n, PRIO[n.kind] ?? null);
    this.sync();
  }

  tick(dt: number) {
    // Duraklatmada CSS animasyonları da durur.
    this.el.classList.toggle('paused', dt <= 0);
    this.queue.tick(dt);
    this.sync();
  }

  clear() {
    this.queue.clear();
    this.sync();
  }

  /** Kuyruktaki durumu DOM'a yansıt. */
  private sync() {
    const live = new Set<number>();
    const put = (s: Slot<Notice>, box: HTMLElement) => {
      live.add(s.id);
      let e = this.shown.get(s.id);
      if (!e) {
        e = this.make(s.item);
        box.append(e);
        this.shown.set(s.id, e);
        this.fit(e);
      }
      e.classList.toggle('out', s.out != null);
    };
    if (this.queue.big) put(this.queue.big, this.bigBox);
    for (const s of this.queue.small) put(s, this.smallBox);
    for (const [id, e] of this.shown) if (!live.has(id)) {
      e.remove();
      this.shown.delete(id);
    }
  }

  private make(n: Notice) {
    // Dış kutu sığdırma ölçeğini, iç kutu animasyonu taşır (iki transform birbirini ezmesin).
    const e = div('nfit');
    e.dataset.kind = n.kind;
    const who = n.name ? `<span class="who" style="color:${esc(n.color ?? '#fff')}">${up(n.name)}</span> ` : '';
    e.innerHTML = `<div class="ntc"><div class="nb"><svg viewBox="0 0 100 100"><polygon points="${BURST}"/></svg><svg class="ni" viewBox="-2 -2 28 28">${ICON[n.kind]}</svg></div><div class="nt">${who}${up(n.text)}</div></div>`;
    return e;
  }

  private fit(e: HTMLElement) {
    // offsetWidth dönüşümlerden etkilenmez.
    const k = Math.min(1, this.room() / e.offsetWidth);
    e.style.transform = k < 1 ? `scale(${k.toFixed(3)})` : '';
  }
}
