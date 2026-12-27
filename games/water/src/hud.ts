// Ekran üstü bilgiler (DOM): skor ve süre, kişi başı öldürme, isim + ıslanma barı, menü ve sonuç.
import { esc, type Side } from '@pocketplay/arena';
import type { Fighter, Sim } from './sim';
import { TEAMS } from './tuning';
import type { View } from './view';
import './hud.css';

const DROP = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.5c3.6 4.6 6.4 8 6.4 11.8a6.4 6.4 0 01-12.8 0C5.6 10.5 8.4 7.1 12 2.5z"/></svg>';
const FEED_MS = 2200;

const chip = (f: Fighter) =>
  `<div class="sq${f.slot.bot ? ' bot' : ''}${f.alive ? '' : ' dead'}" style="--t:${TEAMS[f.side].color};--p:${f.slot.color}"><i></i><span data-fit>${esc(f.slot.name)}</span><b>${f.kills}</b></div>`;
const clock = (t: number) => `${Math.floor(Math.ceil(t) / 60)}:${String(Math.ceil(t) % 60).padStart(2, '0')}`;

interface Tag {
  el: HTMLElement;
  bar: HTMLElement;
  key: string;
  /** Etiketin yarı eni (px): ekran kenarında kesilmesin. */
  half: number;
}

export class Hud {
  private top = this.div('top hidden');
  private tagBox = this.div('tags');
  private feed = this.div('feed');
  private count = this.div('big');
  private panel = this.div('panel hidden');
  private tags = new Map<Fighter, Tag>();
  private html = '';

  private div(cls: string) {
    const el = document.createElement('div');
    el.className = cls;
    document.getElementById('hud')!.append(el);
    return el;
  }

  /** Büyük, kısa yazı (3, 2, 1, BAŞLA…). */
  flash(text: string, word = false) {
    this.count.className = `big${word ? ' word' : ''}`;
    this.count.textContent = text;
    void this.count.offsetWidth;
    this.count.classList.add('on');
  }

  kill(by: Fighter, f: Fighter) {
    const el = document.createElement('div');
    el.innerHTML = `<span style="color:${by.slot.color}">${esc(by.slot.name)}</span>${DROP}<span style="color:${f.slot.color}">${esc(f.slot.name)}</span>`;
    this.feed.append(el);
    while (this.feed.childElementCount > 2) this.feed.firstElementChild!.remove();
    setTimeout(() => el.remove(), FEED_MS);
  }

  /** Maç HUD'u; sim yoksa gizlenir. */
  match(sim: Sim | null, view: View) {
    this.top.classList.toggle('hidden', !sim);
    this.tagBox.classList.toggle('hidden', !sim);
    if (!sim) {
      this.feed.replaceChildren();
      return;
    }
    const m = sim.match;
    const squad = (side: Side) => `<div class="squad s${side}">${sim.fighters.filter((f) => f.side === side).map(chip).join('')}</div>`;
    const mid = m.golden ? '<span class="mid word">SON PUAN</span>' : `<span class="mid">${clock(m.phase === 'countdown' ? m.rules.time : m.left)}</span>`;
    const html = `${squad(0)}<div class="score"><b style="--t:${TEAMS[0].color}">${m.score[0]}</b>${mid}<b style="--t:${TEAMS[1].color}">${m.score[1]}</b></div>${squad(1)}`;
    if (html !== this.html) this.top.innerHTML = this.html = html;

    this.tagBox.classList.toggle('sayim', m.phase === 'countdown');
    for (const [f, t] of this.tags)
      if (!sim.fighters.includes(f)) {
        t.el.remove();
        this.tags.delete(f);
      }
    for (const f of sim.fighters) {
      let t = this.tags.get(f);
      if (!t) {
        const el = document.createElement('div');
        el.innerHTML = '<span></span><div class="wet"><i></i></div>';
        this.tagBox.append(el);
        this.tags.set(f, (t = { el, bar: el.querySelector('i')!, key: '', half: 0 }));
      }
      const key = `${f.slot.name}|${f.slot.color}|${f.slot.bot}|${m.phase === 'countdown'}|${innerWidth}`;
      if (key !== t.key) {
        t.key = key;
        t.el.className = `tag${f.slot.bot ? ' bot' : ''}`;
        t.el.style.setProperty('--p', f.slot.color);
        t.el.firstElementChild!.textContent = f.slot.name;
        t.half = t.el.offsetWidth / 2 + 4;
      }
      t.el.style.visibility = f.alive ? 'visible' : 'hidden';
      const p = view.screen(f, 2.15);
      const x = Math.min(innerWidth - t.half, Math.max(t.half, p.x));
      t.el.style.transform = `translate(${x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
      t.bar.style.transform = `scaleX(${(f.wet / 100).toFixed(3)})`;
    }
  }

  menu(state: { fill: boolean; row: 'fill' | 'start' } | null) {
    this.panel.classList.toggle('hidden', !state);
    if (!state) return;
    this.panel.innerHTML = `<h1>Su Savaşı</h1>
      <div class="row${state.row === 'fill' ? ' focus' : ''}"><span class="k">Botla doldur</span><span>${state.fill ? 'Açık' : 'Kapalı'}</span></div>
      <div class="row start${state.row === 'start' ? ' focus' : ''}">TAKIMLAR</div>`;
  }

  results(sim: Sim) {
    const m = sim.match;
    const w = m.winner!;
    const team = (side: Side) =>
      `<section style="--t:${TEAMS[side].color}"><h2>${TEAMS[side].name}<b>${m.score[side]}</b></h2><div class="cap">öldürme</div>${sim.fighters
        .filter((f) => f.side === side)
        .sort((a, b) => b.kills - a.kills)
        .map((f) => chip({ ...f, alive: true }))
        .join('')}</section>`;
    this.panel.classList.remove('hidden');
    this.panel.innerHTML = `<h1>${TEAMS[w].name} kazandı</h1><div class="res">${team(0)}${team(1)}</div>
      <div class="tfoot"><span><kbd class="go">A</kbd> Rövanş</span><span><kbd>B</kbd> Takımlar</span></div>`;
  }
}
