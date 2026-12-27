// Kupa ara tablosu (plan #23): her yarıştan sonra toplam puan sıralaması, bu yarışta kazanılan
// puan ("+10") ve sıra değişimi. Satırlar önceki sıralarında açılır, kısa bir süre sonra yeni
// yerlerine kayar; sıra rakamları yerinde kalır. Arkada pist sahnesi (yörünge kamerası) karartılmış.
import './cup.css';
import type { CupStandingRow } from './events';
import { esc } from './hud';

/** Satırlar bu kadar sonra yeni sıralarına kayar (sn). */
const MOVE_AT = 1.3;

export interface CupTableOptions {
  /** Üst küçük yazı, ör. "Kupa · Yarış 1/3". */
  kicker: string;
  /** Başlık, ör. biten pistin adı. */
  title: string;
  /** Alt satır (HTML; çağıran kaçışlar). */
  foot: string;
}

export class CupTable {
  active = false;
  rows: CupStandingRow[] = [];
  private el: HTMLElement;
  private listEl: HTMLElement | null = null;
  private footEl: HTMLElement | null = null;
  private t = 0;
  private moved = false;

  constructor(hudRoot: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'cuptable hidden';
    hudRoot.append(this.el);
  }

  /** rows: sıralı (rank 1 önde). */
  show(rows: CupStandingRow[], opt: CupTableOptions) {
    this.rows = rows;
    this.active = true;
    this.t = 0;
    this.moved = false;
    const n = rows.length;
    const nums = rows.map((_, i) => `<div class="cn" style="--i:${i}">${i + 1}</div>`).join('');
    const items = rows
      .map((r) => {
        const from = (r.prevRank || r.rank) - 1;
        const d = r.prevRank ? r.prevRank - r.rank : 0;
        const chg = d > 0 ? `<span class="chg up">▲${d}</span>` : d < 0 ? `<span class="chg down">▼${-d}</span>` : '<span class="chg"></span>';
        const gain = r.gained ? `+${r.gained}` : '–';
        return `<div class="cr${r.rank === 1 ? ' lead' : ''}${d > 0 ? ' rise' : ''}" style="--i:${from};--to:${r.rank - 1}"><span class="dot" style="background:${r.color}"></span><span class="nm" data-fit>${esc(r.name)}</span>${chg}<span class="gain${r.gained ? '' : ' none'}">${gain}</span><span class="tot">${r.pts}</span></div>`;
      })
      .join('');
    this.el.innerHTML = `<div class="cbox panel"><div class="chead"><div><div class="kick">${esc(opt.kicker)}</div><h2>${esc(opt.title)}</h2></div><div class="ccol">Puan</div></div><div class="clist" style="--n:${n}">${nums}${items}</div></div><div class="cfoot"></div>`;
    this.listEl = this.el.querySelector('.clist');
    this.footEl = this.el.querySelector('.cfoot');
    this.setFoot(opt.foot);
    this.el.classList.remove('hidden');
  }

  setFoot(html: string) {
    if (this.footEl && this.footEl.innerHTML !== html) this.footEl.innerHTML = html;
  }

  /** Her kare (ya da simülasyon adımı): satır kaydırma zamanı. */
  tick(dt: number) {
    if (!this.active) return;
    this.t += dt;
    if (!this.moved && this.t >= MOVE_AT && this.listEl) {
      this.moved = true;
      this.listEl.classList.add('moved');
      for (const e of this.listEl.querySelectorAll<HTMLElement>('.cr')) e.style.setProperty('--i', e.style.getPropertyValue('--to'));
    }
  }

  hide() {
    if (!this.active) return;
    this.active = false;
    this.el.classList.add('hidden');
    this.el.innerHTML = '';
    this.listEl = this.footEl = null;
  }
}
