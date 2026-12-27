// Ekran üstü bilgiler (DOM): menü, koltuk seçme, isim kutuları, dağıtım sayacı, deste dökümü.
import type { Runner } from './match';
import type { SideScore } from './pisti/types';
import { teamOf, type Member, type Seats } from './seats';
import type { TableView } from './table/view';
import './hud.css';

export const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

export const MENU_ROWS = ['mode', 'seats', 'demo', 'start'] as const;
export type MenuRow = (typeof MENU_ROWS)[number];
export interface MenuState {
  teams: boolean;
  count: number;
  row: MenuRow;
}

/** Deste dökümünün satırları. */
const LINES: [string, (s: SideScore) => number][] = [
  ['Kart', (s) => s.cards],
  ['Pişti', (s) => s.points.pisti],
  ['Vale piştisi', (s) => s.points.vale],
  ['As', (s) => s.points.aces],
  ['Vale', (s) => s.points.jacks],
  ['Sinek 2', (s) => s.points.club2],
  ['Karo 10', (s) => s.points.diamond10],
  ['En çok kart', (s) => s.points.most],
  ['Toplam', (s) => s.total],
];
/** Satırlar bu arayla başlar, her biri bu sürede sayar (sn). */
const LINE_GAP = 0.32;
const COUNT_TIME = 0.3;

const seatCard = (m: Member | null, no: number) =>
  m
    ? `<div class="seat${m.ready ? ' ready' : ''}${m.away ? ' away' : ''}" style="--p:${m.color}"><small>${no}. koltuk</small><i></i><span>${esc(m.name)}</span><b>${m.away ? 'Koptu' : m.ready ? 'Hazır' : ''}</b></div>`
    : `<div class="seat empty"><small>${no}. koltuk</small><span>Boş: bot oynar</span></div>`;

export class Hud {
  private plateBox = this.div('plates');
  private corner = this.div('corner hidden');
  private panel = this.div('screen hidden');
  private label = this.div('label hidden');
  private plates: { el: HTMLElement; key: string; w: number; h: number }[] = [];
  private counting: { el: HTMLElement; to: number; at: number; value: number }[] = [];
  private countT = 0;
  private html = '';

  private div(cls: string) {
    const el = document.createElement('div');
    el.className = cls;
    document.getElementById('hud')!.append(el);
    return el;
  }

  /** Deste dökümü açık mı. */
  get scoring() {
    return this.panel.classList.contains('result');
  }

  private screen(cls: string, html: string) {
    this.panel.className = `screen ${cls}`;
    if (html !== this.html) this.panel.innerHTML = this.html = html;
  }

  /** Orta paneli kapat. */
  close() {
    this.panel.className = 'screen hidden';
    this.panel.innerHTML = this.html = '';
    this.counting = [];
  }

  menu(s: MenuState) {
    const row = (id: MenuRow, body: string, extra = '') => `<div class="row ${extra}${s.row === id ? ' focus' : ''}">${body}</div>`;
    const count = s.teams ? 4 : s.count;
    this.screen(
      'menu',
      `<h1>Kahvehane</h1><h2>Pişti</h2>
      ${row('mode', `<span class="k">Mod</span><span>${s.teams ? 'Eşli' : 'Herkes tek'}</span>`)}
      ${row('seats', `<span class="k">Koltuk</span><span>${count}${s.teams ? ' <em>sabit</em>' : ''}</span>`, s.teams ? 'locked' : '')}
      ${row('demo', 'Anları izle', 'act')}
      ${row('start', 'Başla', 'act')}`,
    );
  }

  seats(seats: Seats, teams: boolean) {
    const cards = seats.slots.map((m, i) => seatCard(m, i + 1));
    // Eşlide eşler aynı sütunda: karşılıklı oturanlar (1 ve 3, 2 ve 4).
    const body = teams
      ? [0, 1].map((t) => `<section class="team t${t}"><h2>Takım ${t + 1}</h2>${cards.filter((_, i) => teamOf(i) === t).join('')}</section>`).join('')
      : cards.join('');
    const standing = seats.standing.length
      ? `<div class="standing"><em>Ayakta</em>${seats.standing.map((m) => `<span style="--p:${m.color}"><i></i>${esc(m.name)}</span>`).join('')}</div>`
      : '';
    const admin = [...seats.slots, ...seats.standing].find((m) => m?.admin);
    const status = seats.allReady ? `Herkes hazır: ${esc(admin?.name ?? 'yönetici')} A ile başlatır` : 'Koltuğunu seç, hazır olunca A';
    this.screen(
      'seats',
      `<h1>Koltuklar</h1><div class="${teams ? 'pairs' : 'grid'}">${body}</div>${standing}
      <div class="status">${status}</div>
      <div class="foot"><span><kbd>←</kbd><kbd>→</kbd> Koltuk değiştir</span><span><kbd class="go">A</kbd> Hazır</span><span><kbd>B</kbd> Vazgeç</span></div>`,
    );
  }

  score(sides: SideScore[], who: { name: string; color: string }[], footer: boolean) {
    const head = sides
      .map(
        (s) =>
          `<th class="${s.winner ? 'win' : ''}">${s.seats.map((i) => `<span style="--p:${who[i].color}"><i></i>${esc(who[i].name)}</span>`).join('')}</th>`,
      )
      .join('');
    const rows = LINES.map(
      ([name, get], i) =>
        `<tr class="${i === LINES.length - 1 ? 'total' : ''}"><td>${name}</td>${sides.map((s) => `<td class="${s.winner ? 'win' : ''}" data-line="${i}" data-to="${get(s)}">0</td>`).join('')}</tr>`,
    ).join('');
    const winners = sides.filter((s) => s.winner);
    const title = winners.length > 1 ? 'Berabere' : `${winners[0].seats.map((i) => esc(who[i].name)).join(' ve ')} kazandı`;
    this.screen(
      'result',
      `<h1>${title}</h1><table><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>
      ${footer ? '<div class="foot"><span><kbd class="go">A</kbd> Yeni deste</span><span><kbd>B</kbd> Koltuklar</span></div>' : ''}`,
    );
    this.countT = 0;
    this.counting = [...this.panel.querySelectorAll<HTMLElement>('td[data-to]')].map((el) => ({
      el,
      to: Number(el.dataset.to),
      at: Number(el.dataset.line) * LINE_GAP,
      value: 0,
    }));
  }

  /** Dökümdeki sayılar satır satır sayar; true: bu karede bir sayı arttı. */
  tick(dt: number) {
    if (!this.counting.length) return false;
    this.countT += dt;
    let changed = false;
    for (const c of this.counting) {
      const v = Math.round(c.to * Math.min(1, Math.max(0, (this.countT - c.at) / COUNT_TIME)));
      if (v === c.value) continue;
      c.el.textContent = String((c.value = v));
      changed = true;
    }
    this.counting = this.counting.filter((c) => c.value !== c.to);
    return changed;
  }

  /** İsim kutuları ve dağıtım sayacı; run yoksa gizlenir. */
  table(run: Runner | null, view: TableView, teams: boolean) {
    this.plateBox.classList.toggle('hidden', !run);
    this.corner.classList.toggle('hidden', !run?.round);
    if (!run) return;
    const corner = `Dağıtım ${run.round}/${run.rounds}`;
    if (this.corner.textContent !== corner) this.corner.textContent = corner;
    while (this.plates.length > run.lineup.length) this.plates.pop()!.el.remove();
    run.lineup.forEach((p, i) => {
      let t = this.plates[i];
      if (!t) {
        const el = document.createElement('div');
        this.plateBox.append(el);
        this.plates.push((t = { el, key: '', w: 0, h: 0 }));
      }
      const key = [p.name, p.color, p.away, run.taken[i], run.pisti[i], run.vale[i], run.turn === i, teams, innerWidth].join('|');
      if (key !== t.key) {
        t.key = key;
        t.el.className = `plate${run.turn === i ? ' active' : ''}${p.id ? '' : ' bot'}${p.away ? ' away' : ''}`;
        t.el.style.setProperty('--p', p.color);
        const badge = (n: number, text: string) => (n ? `<em>${text}${n > 1 ? ` ×${n}` : ''}</em>` : '');
        t.el.innerHTML = `<div class="who"><i></i><span>${esc(p.name)}</span></div>
          <div class="info">${teams ? `<u class="t${teamOf(i)}">Takım ${teamOf(i) + 1}</u>` : ''}<span><b>${run.taken[i]}</b> kart</span>${badge(run.pisti[i], 'Pişti')}${badge(run.vale[i], 'Vale piştisi')}</div>`;
        t.w = t.el.offsetWidth;
        t.h = t.el.offsetHeight;
      }
      // Kutu ekrandan taşmasın.
      const a = view.anchor(i);
      const x = Math.min(innerWidth - t.w / 2 - 8, Math.max(t.w / 2 + 8, a.x));
      const y = Math.min(innerHeight - t.h / 2 - 8, Math.max(t.h / 2 + 8, a.y));
      t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    });
  }

  /** "Anları izle" etiketi; null: gizle. */
  demo(name: string | null) {
    this.label.classList.toggle('hidden', name === null);
    if (name !== null)
      this.label.innerHTML = `<strong>${name}</strong><span><kbd>←</kbd><kbd>→</kbd> Seç</span><span><kbd class="go">A</kbd> Tekrar</span><span><kbd>B</kbd> Menü</span>`;
  }
}
