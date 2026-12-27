// Takımlar: 3 sütunlu takım seçme (solda bir takım, ortada seçmeyenler, sağda öbür takım) ve maç
// kadrosu (botla doldurma, kopan, ayrılan ve ortada katılan oyuncu).
import type { GamePlayer, PadKey } from '@pocketplay/sdk';
import './arena.css';

/** 0 sol takım, 1 sağ takım. */
export type Side = 0 | 1;
export const PER_SIDE = 4;
/** Botların şapkası: oyuncu renkleri yalnız insanlarda ("hangisi benim?" kolay olsun). */
export const BOT_COLOR = '#d5d8de';

export interface TeamStyle {
  name: string;
  color: string;
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ------------------------------------------------------------------ takım seçme

export interface Member {
  id: string;
  name: string;
  color: string;
  admin: boolean;
  away: boolean;
  side: Side | null;
  ready: boolean;
}

export class TeamSelect {
  members: Member[] = [];
  /** Kapalıyken iki takımda da en az bir kişi olmalı. */
  fill = true;

  /** Oyuncu listesini eşitler; seçilmiş takım korunur, yeni gelen ortada başlar. */
  sync(players: readonly GamePlayer[]) {
    this.members = players.map((p) => {
      const old = this.members.find((m) => m.id === p.id);
      return { id: p.id, name: p.name, color: p.color, admin: !!p.admin, away: !!p.away, side: old?.side ?? null, ready: !!old?.ready && !p.away };
    });
  }

  /** Ekran yeniden açılırken: herkes yerinde ama hazır değil; maçta takım değiştirenler güncellenir. */
  reopen(slots: readonly Slot[] = []) {
    for (const m of this.members) {
      m.ready = false;
      m.side = slots.find((s) => s.id === m.id)?.side ?? m.side;
    }
  }

  count(side: Side | null) {
    return this.members.filter((m) => m.side === side).length;
  }

  /** Bağlı olanların hepsi hazır mı (kopan beklenmez). */
  get allReady() {
    const on = this.members.filter((m) => !m.away);
    return on.length > 0 && on.every((m) => m.ready);
  }

  get canStart() {
    return this.allReady && (this.fill || (this.count(0) > 0 && this.count(1) > 0));
  }

  /** ←→ sütun, A hazır (herkes hazırsa yönetici başlatır), B hazırı geri alır (hazır değilse yönetici döner). */
  press(pid: string, pressed: readonly PadKey[]): 'start' | 'back' | null {
    const m = this.members.find((x) => x.id === pid);
    if (!m) return null;
    for (const k of pressed) {
      if ((k === 'left' || k === 'right') && !m.ready) {
        const to: Side | null = k === 'left' ? (m.side === 1 ? null : 0) : m.side === 0 ? null : 1;
        if (to === m.side) continue;
        if (to === null || this.count(to) < PER_SIDE) m.side = to;
      } else if (k === 'a') {
        if (m.admin && m.ready && this.canStart) return 'start';
        if (m.side !== null) m.ready = true;
      } else if (k === 'b') {
        if (m.ready) m.ready = false;
        else if (m.admin) return 'back';
      }
    }
    return null;
  }
}

/** Takım seçme ekranı (DOM). `render` her değişiklikte çağrılır. */
export class TeamView {
  private el = document.createElement('div');

  constructor(
    parent: HTMLElement,
    private teams: readonly [TeamStyle, TeamStyle],
  ) {
    this.el.className = 'teams hidden';
    parent.append(this.el);
  }

  show(on: boolean) {
    this.el.classList.toggle('hidden', !on);
  }

  render(sel: TeamSelect) {
    const chip = (m: Member) =>
      `<div class="tm${m.ready ? ' ready' : ''}${m.away ? ' away' : ''}" data-id="${esc(m.id)}" style="--p:${m.color}"><i></i><span data-fit>${esc(m.name)}</span><b>${m.ready ? '✓' : ''}</b></div>`;
    const col = (side: Side | null) => sel.members.filter((m) => m.side === side).map(chip).join('');
    const team = (side: Side) =>
      `<section class="tcol" data-side="${side}" style="--t:${this.teams[side].color}"><h2>${this.teams[side].name}</h2><div class="tlist">${col(side)}${
        // Boş yerler: botla dolacaksa "BOT", dolmayacaksa boş çerçeve.
        `<div class="tm slot">${sel.fill ? 'BOT' : ''}</div>`.repeat(PER_SIDE - sel.count(side))
      }</div></section>`;
    const admin = sel.members.find((m) => m.admin);
    const on = sel.members.filter((m) => !m.away);
    const status = sel.canStart
      ? `<b>${esc(admin?.name ?? '')}</b> <kbd class="go">A</kbd> Başlat`
      : sel.allReady
        ? 'Her takımda en az bir kişi olmalı'
        : `<b>${on.filter((m) => m.ready).length}/${on.length}</b> hazır`;
    this.el.innerHTML = `<div class="tcols">${team(0)}<section class="tcol mid" data-side="mid"><h2>&nbsp;</h2><div class="tlist">${col(null)}</div></section>${team(1)}</div>
      <div class="tfoot"><span><kbd>←</kbd><kbd>→</kbd> Takım</span><span><kbd>A</kbd> Hazır</span><span class="tstat">${status}</span></div>`;
  }
}

// ------------------------------------------------------------------ kadro

export interface Slot {
  id: string;
  name: string;
  color: string;
  side: Side;
  bot: boolean;
  /** Bağlantısı koptu: yerini bot oynar, dönünce geri alır. */
  away: boolean;
}

/** `add` yeni yer, `remove` yer kalktı, `take` insan botun yerine geçti, `bot` ayrılanın yerine bot geçti. */
export interface RosterChange {
  type: 'add' | 'remove' | 'take' | 'bot' | 'away' | 'back';
  slot: Slot;
}

/** Maç kadrosu. Yer nesneleri (Slot) maç boyunca aynı kalır; oyun kendi karakterini ona bağlar. */
export class Roster {
  slots: Slot[] = [];
  private botNo = 0;

  constructor(
    members: readonly Pick<Member, 'id' | 'name' | 'color' | 'side' | 'away'>[],
    public fill: boolean,
  ) {
    for (const m of members) if (m.side !== null) this.slots.push({ id: m.id, name: m.name, color: m.color, side: m.side, bot: false, away: m.away });
    if (fill) for (const side of [0, 1] as const) while (this.team(side).length < PER_SIDE) this.slots.push(this.makeBot(side));
  }

  team(side: Side) {
    return this.slots.filter((s) => s.side === side);
  }

  private makeBot(side: Side): Slot {
    const n = ++this.botNo;
    return { id: `bot${n}`, name: `BOT ${n}`, color: BOT_COLOR, side, bot: true, away: false };
  }

  private smaller(count: (side: Side) => number): Side {
    return count(1) < count(0) ? 1 : 0;
  }

  /** Oyuncu listesi değişti: kopan, dönen, ayrılan ve ortada katılan. */
  sync(players: readonly GamePlayer[]): RosterChange[] {
    const out: RosterChange[] = [];
    for (const s of [...this.slots]) {
      if (s.bot) continue;
      const p = players.find((x) => x.id === s.id);
      if (p) {
        if (!!p.away !== s.away) {
          s.away = !!p.away;
          out.push({ type: s.away ? 'away' : 'back', slot: s });
        }
        continue;
      }
      // Ayrıldı: botla dolduruluyorsa ya da takım boş kalacaksa yerine bot geçer.
      if (this.fill || this.team(s.side).length === 1) {
        Object.assign(s, this.makeBot(s.side));
        out.push({ type: 'bot', slot: s });
      } else {
        this.slots.splice(this.slots.indexOf(s), 1);
        out.push({ type: 'remove', slot: s });
      }
    }
    for (const p of players) {
      if (p.away || this.slots.some((s) => s.id === p.id)) continue;
      const side = this.smaller((x) => this.team(x).filter((s) => !s.bot).length);
      const bot = this.team(side).find((s) => s.bot) ?? this.slots.find((s) => s.bot);
      if (bot) {
        Object.assign(bot, { id: p.id, name: p.name, color: p.color, bot: false, away: false });
        out.push({ type: 'take', slot: bot });
        continue;
      }
      const to = this.smaller((x) => this.team(x).length);
      if (this.team(to).length >= PER_SIDE) continue;
      const slot: Slot = { id: p.id, name: p.name, color: p.color, side: to, bot: false, away: false };
      this.slots.push(slot);
      out.push({ type: 'add', slot });
    }
    return out;
  }
}
