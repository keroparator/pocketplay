// Ana ekran: oda açar, QR gösterir, lobi → menü → oyun akışını yönetir.
import './styles.css';
import QRCode from 'qrcode';
import { HostNet } from '@pocketplay/net';
import {
  MAX_PLAYERS,
  PLAYER_COLORS,
  type BridgeFromScreenGame,
  type BridgeToScreenGame,
  type CtrlMsg,
  type GameEntry,
  type GamePlayer,
  type HostMsg,
  type NavKey,
  type Phase,
  type PlayerInfo,
} from '@pocketplay/protocol';
import { GAME_ART, GAMES } from './catalog';

interface Player extends PlayerInfo {
  joinedAt: number;
}

const COLS = 3;
const START_DELAY_MS = 1500;
const LEAVE_GRACE_MS = 60_000;

const $view = document.getElementById('view')!;
const $game = document.getElementById('game')!;
const $toast = document.getElementById('toast')!;

const players = new Map<string, Player>();
let phase: Phase = 'lobby';
let code = '';
let joinUrl = '';
let qrSvg = '';
let selected = 0;
let current: GameEntry | null = null;
let frame: GameFrame | null = null;
let startTimer: ReturnType<typeof setTimeout> | null = null;
let closed = false;
const leaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

// ------------------------------------------------------------------ yardımcılar

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const ordered = () => [...players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
const connected = () => ordered().filter((p) => p.connected);

function assignAdmin() {
  const first = connected()[0];
  for (const p of players.values()) p.admin = p === first;
}

function freeColor(): string {
  const used = new Set([...players.values()].map((p) => p.color));
  return PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[players.size % PLAYER_COLORS.length];
}

function toast(text: string) {
  $toast.textContent = text;
  $toast.classList.add('show');
  clearTimeout((toast as any).t);
  (toast as any).t = setTimeout(() => $toast.classList.remove('show'), 2200);
}

const gamePlayers = (): GamePlayer[] => connected().map(({ id, name, color }) => ({ id, name, color }));

// ------------------------------------------------------------------ ağ

let dirty = false;
function changed() {
  if (dirty) return;
  dirty = true;
  queueMicrotask(() => {
    dirty = false;
    render();
    broadcastState();
  });
}

function stateFor(pid: string): HostMsg {
  return {
    t: 'state',
    phase,
    you: pid,
    code,
    starting: !!startTimer,
    players: ordered().map(({ joinedAt: _j, ...p }) => p),
    menu: { selected, games: GAMES.map(({ id, title, available }) => ({ id, title, available })) },
    game: current?.controllerUrl ? { id: current.id, title: current.title, controllerUrl: current.controllerUrl } : undefined,
  };
}

function broadcastState() {
  for (const p of players.values()) if (p.connected) net.send(p.id, stateFor(p.id));
}

const net = new HostNet({
  room(c) {
    code = c;
    const origin = __DEV_LAN_ORIGIN__ && /^(localhost|127\.)/.test(location.hostname) ? __DEV_LAN_ORIGIN__ : location.origin;
    joinUrl = `${origin}/play.html?r=${c}`;
    QRCode.toString(joinUrl, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0d0f1a', light: '#ffffff' } })
      .then((svg) => {
        qrSvg = svg;
        render();
      })
      .catch(() => toast('QR üretilemedi'));
    render();
  },
  join(pid, name) {
    clearTimeout(leaveTimers.get(pid));
    leaveTimers.delete(pid);
    const existing = players.get(pid);
    if (existing) {
      existing.connected = true;
      existing.name = name;
      existing.link = 'connecting';
    } else {
      if (players.size >= MAX_PLAYERS) {
        net.send(pid, { t: 'notice', text: 'Oda dolu (en fazla 8 kişi).' });
        return;
      }
      players.set(pid, {
        id: pid,
        name,
        color: freeColor(),
        ready: false,
        admin: false,
        connected: true,
        link: 'connecting',
        rtt: null,
        joinedAt: performance.now(),
      });
      toast(`${name} katıldı`);
    }
    assignAdmin();
    frame?.players(gamePlayers());
    checkStart();
    changed();
  },
  leave(pid) {
    const p = players.get(pid);
    if (!p) return;
    if (phase === 'lobby') {
      players.delete(pid);
    } else {
      p.connected = false;
      leaveTimers.set(
        pid,
        setTimeout(() => {
          players.delete(pid);
          changed();
        }, LEAVE_GRACE_MS),
      );
    }
    assignAdmin();
    frame?.players(gamePlayers());
    checkStart();
    changed();
  },
  msg(pid, m) {
    onCtrl(pid, m);
  },
  link(pid, k) {
    const p = players.get(pid);
    if (p) {
      p.link = k;
      changed();
    }
  },
  rtt(pid, ms) {
    const p = players.get(pid);
    if (!p) return;
    p.rtt = ms;
    if (phase !== 'game') updateLinkBadge(p);
  },
  closed() {
    if (closed) return;
    closed = true;
    toast('Sunucu bağlantısı koptu, yeniden açılıyor…');
    setTimeout(() => location.reload(), 2500);
  },
});

function onCtrl(pid: string, m: CtrlMsg) {
  const p = players.get(pid);
  if (!p) return;
  switch (m.t) {
    case 'ready':
      if (phase === 'lobby') {
        p.ready = m.v;
        checkStart();
        changed();
      }
      break;
    case 'nav':
      if (p.admin) nav(m.k);
      break;
    case 'gi':
      frame?.input(pid, m.d);
      break;
    case 'g':
      frame?.message(pid, m.d);
      break;
  }
}

// ------------------------------------------------------------------ akış

function checkStart() {
  if (phase !== 'lobby') return;
  const list = connected();
  const allReady = list.length > 0 && list.every((p) => p.ready);
  if (allReady && !startTimer) {
    startTimer = setTimeout(() => {
      startTimer = null;
      phase = 'menu';
      changed();
    }, START_DELAY_MS);
  } else if (!allReady && startTimer) {
    clearTimeout(startTimer);
    startTimer = null;
  }
}

function nav(k: NavKey) {
  if (phase === 'menu') {
    const n = GAMES.length;
    if (k === 'left') selected = (selected - 1 + n) % n;
    else if (k === 'right') selected = (selected + 1) % n;
    else if (k === 'up') selected = selected - COLS >= 0 ? selected - COLS : selected;
    else if (k === 'down') selected = selected + COLS < n ? selected + COLS : selected;
    else if (k === 'ok') return launch(GAMES[selected]);
    changed();
  } else if (phase === 'game' && k === 'back') {
    exitGame();
  }
}

function launch(g: GameEntry) {
  if (!g.available || !g.screenUrl) {
    toast(`${g.title} yakında geliyor`);
    for (const p of connected()) net.send(p.id, { t: 'notice', text: `${g.title} yakında geliyor` });
    return;
  }
  current = g;
  phase = 'game';
  frame = new GameFrame(g.screenUrl, {
    send(to, d) {
      const m: HostMsg = { t: 'g', d };
      if (to === '*') for (const p of connected()) net.send(p.id, m);
      else net.send(to, m);
    },
    end() {
      exitGame();
    },
  });
  changed();
}

function exitGame() {
  frame?.destroy();
  frame = null;
  current = null;
  phase = 'menu';
  changed();
}

// ------------------------------------------------------------------ oyun iframe köprüsü

class GameFrame {
  private el: HTMLIFrameElement;
  private onMsg = (e: MessageEvent) => {
    if (e.source !== this.el.contentWindow) return;
    const m = e.data as BridgeFromScreenGame;
    if (!m || typeof m !== 'object') return;
    if (m.pp === 'ready') this.post({ pp: 'init', players: gamePlayers() });
    else if (m.pp === 'send') this.h.send(m.to, m.d);
    else if (m.pp === 'end') this.h.end(m.results);
  };

  constructor(
    url: string,
    private h: { send(to: string, d: unknown): void; end(results: unknown): void },
  ) {
    this.el = document.createElement('iframe');
    this.el.src = url;
    this.el.allow = 'autoplay; fullscreen';
    window.addEventListener('message', this.onMsg);
    $game.replaceChildren(this.el);
    $game.classList.add('on');
    this.el.focus();
  }

  private post(m: BridgeToScreenGame) {
    this.el.contentWindow?.postMessage(m, '*');
  }
  input(pid: string, d: unknown) {
    this.post({ pp: 'input', pid, d });
  }
  message(pid: string, d: unknown) {
    this.post({ pp: 'msg', pid, d });
  }
  players(list: GamePlayer[]) {
    this.post({ pp: 'players', players: list });
  }
  destroy() {
    window.removeEventListener('message', this.onMsg);
    $game.classList.remove('on');
    $game.replaceChildren();
  }
}

// ------------------------------------------------------------------ görünüm

function linkLabel(p: PlayerInfo): string {
  if (!p.connected) return 'koptu';
  if (p.link === 'connecting') return 'bağlanıyor';
  const kind = p.link === 'p2p' ? 'P2P' : 'Aktarım';
  return p.rtt != null ? `${kind} · ${p.rtt} ms` : kind;
}

function updateLinkBadge(p: PlayerInfo) {
  const el = $view.querySelector<HTMLElement>(`[data-link="${CSS.escape(p.id)}"]`);
  if (el) {
    el.textContent = linkLabel(p);
    el.dataset.kind = p.link;
  }
}

const crown = `<svg class="crown" viewBox="0 0 24 24"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" fill="currentColor"/></svg>`;

function avatar(p: PlayerInfo) {
  return `<span class="avatar" style="--c:${p.color}">${esc(p.name.slice(0, 1).toUpperCase())}</span>`;
}

function render() {
  document.body.dataset.phase = phase;
  if (phase === 'game') {
    $view.innerHTML = '';
    return;
  }
  $view.innerHTML = phase === 'lobby' ? lobbyHtml() : menuHtml();
}

function lobbyHtml(): string {
  const list = ordered();
  const ready = list.filter((p) => p.ready).length;
  let status: string;
  if (!code) status = 'Oda açılıyor…';
  else if (!list.length) status = 'Telefonunla QR kodu okut ve katıl';
  else if (startTimer) status = 'Herkes hazır, başlıyoruz!';
  else status = `Herkes hazır olunca başlıyoruz · ${ready}/${list.length} hazır`;

  const rows = list
    .map(
      (p) => `
      <li class="player ${p.ready ? 'is-ready' : ''}" style="--c:${p.color}">
        ${avatar(p)}
        <div class="pinfo">
          <div class="pname">${esc(p.name)} ${p.admin ? crown : ''}</div>
          <div class="plink" data-link="${esc(p.id)}" data-kind="${p.link}">${linkLabel(p)}</div>
        </div>
        <div class="pready">${p.ready ? 'Hazır' : 'Bekleniyor'}</div>
      </li>`,
    )
    .join('');
  const empty = Array.from({ length: Math.max(0, 4 - list.length) }, () => `<li class="player empty"><span class="avatar"></span><div class="pinfo"><div class="pname">Boş yer</div></div></li>`).join('');

  return `
  <div class="lobby">
    <header class="brand">Pocket<b>Play</b></header>
    <div class="lobby-grid">
      <div></div>
      <section class="qr-card">
        <div class="qr">${qrSvg || '<div class="qr-wait"></div>'}</div>
        <div class="room">Oda kodu <b>${esc(code || '····')}</b></div>
        <div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      </section>
      <aside class="roster">
        <h2>Oyuncular <span>${list.length}/${MAX_PLAYERS}</span></h2>
        <ul>${rows}${empty}</ul>
        <p class="hint">İlk katılan <b>yönetici</b> olur ${crown}</p>
      </aside>
    </div>
    <footer class="status ${startTimer ? 'go' : ''}">${status}</footer>
  </div>`;
}

function menuHtml(): string {
  const admin = connected().find((p) => p.admin);
  const chips = ordered()
    .map(
      (p) => `<span class="chip ${p.connected ? '' : 'off'}" style="--c:${p.color}">${avatar(p)}${esc(p.name)}${p.admin ? crown : ''}</span>`,
    )
    .join('');
  const cards = GAMES.map(
    (g, i) => `
    <article class="card ${i === selected ? 'sel' : ''} ${g.available ? '' : 'soon'}" style="--a:${g.accent}">
      <div class="art">${GAME_ART[g.id] ?? ''}</div>
      <h3>${esc(g.title)}</h3>
      <p>${esc(g.tagline)}</p>
      ${g.available ? '' : '<span class="badge">Yakında</span>'}
    </article>`,
  ).join('');
  return `
  <div class="menu">
    <header class="menu-top">
      <div class="brand small">Pocket<b>Play</b></div>
      <div class="chips">${chips}</div>
      <div class="mini-join"><div class="mini-qr">${qrSvg}</div><div>Katıl<br><b>${esc(code)}</b></div></div>
    </header>
    <h1>Oyun seç</h1>
    <div class="cards">${cards}</div>
    <footer class="status">${admin ? `${crown} <b>${esc(admin.name)}</b> seçiyor · telefonundaki yön tuşlarıyla` : 'Yönetici bekleniyor'}</footer>
  </div>`;
}

// Geliştirme kolaylığı: ana ekranda klavye ile menü.
window.addEventListener('keydown', (e) => {
  const map: Record<string, NavKey> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Escape: 'back' };
  const k = map[e.key];
  if (k && phase !== 'lobby') nav(k);
});

render();
