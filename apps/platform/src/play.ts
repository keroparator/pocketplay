// Telefon (kumanda): odaya katılır, hazır verir, yöneticiyse menüyü yönetir,
// oyun açılınca oyunun kumanda sayfasını iframe'de çalıştırır.
import './styles.css';
import { ControllerNet, type ControllerStatus } from '@pocketplay/net';
import type {
  BridgeFromControllerGame,
  BridgeToControllerGame,
  HostMsg,
  LinkKind,
  NavKey,
} from '@pocketplay/protocol';

type State = Extract<HostMsg, { t: 'state' }>;

const $view = document.getElementById('view')!;
const $game = document.getElementById('game')!;
const params = new URLSearchParams(location.search);
const code = (params.get('r') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* özel pencere */
    }
  },
};

let pid = store.get('pp.pid');
if (!pid) {
  pid = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  store.set('pp.pid', pid);
}

let net: ControllerNet | null = null;
let state: State | null = null;
let status: ControllerStatus | 'idle' = 'idle';
let link: LinkKind = 'connecting';
let notice = '';
let frame: PadFrame | null = null;
let exitArmed = false;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const buzz = (ms = 12) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* desteklenmiyor */
  }
};

// ------------------------------------------------------------------ katılma

function join(name: string) {
  store.set('pp.name', name);
  try {
    sessionStorage.setItem('pp.room', code);
  } catch {
    /* yoksay */
  }
  void document.documentElement.requestFullscreen?.().catch(() => {});
  void (navigator as any).wakeLock?.request?.('screen').catch(() => {});
  net = new ControllerNet(code, pid!, name, {
    msg(m) {
      if (m.t === 'state') {
        state = m;
        syncGame();
        render();
      } else if (m.t === 'notice') {
        showNotice(m.text);
      } else if (m.t === 'g') {
        frame?.post({ pp: 'msg', d: m.d });
      }
    },
    link(k) {
      link = k;
      const el = document.querySelector<HTMLElement>('.linkbadge');
      if (el) {
        el.dataset.kind = k;
        el.textContent = linkText();
      }
    },
    status(s) {
      status = s;
      render();
    },
  });
  render();
}

function showNotice(text: string) {
  notice = text;
  render();
  setTimeout(() => {
    if (notice === text) {
      notice = '';
      render();
    }
  }, 2500);
}

// ------------------------------------------------------------------ oyun iframe köprüsü

class PadFrame {
  el: HTMLIFrameElement;
  private onMsg = (e: MessageEvent) => {
    if (e.source !== this.el.contentWindow) return;
    const m = e.data as BridgeFromControllerGame;
    if (!m || typeof m !== 'object') return;
    if (m.pp === 'ready') {
      const me = state?.players.find((p) => p.id === pid);
      if (me) this.post({ pp: 'init', me: { id: me.id, name: me.name, color: me.color } });
    } else if (m.pp === 'input') net?.send({ t: 'gi', d: m.d }, true);
    else if (m.pp === 'send') net?.send({ t: 'g', d: m.d });
  };
  constructor(
    public gameId: string,
    url: string,
  ) {
    this.el = document.createElement('iframe');
    this.el.src = url;
    window.addEventListener('message', this.onMsg);
    $game.replaceChildren(this.el);
    $game.classList.add('on');
  }
  post(m: BridgeToControllerGame) {
    this.el.contentWindow?.postMessage(m, '*');
  }
  destroy() {
    window.removeEventListener('message', this.onMsg);
    $game.classList.remove('on');
    $game.replaceChildren();
  }
}

function syncGame() {
  const g = state?.phase === 'game' ? state.game : undefined;
  if (g && frame?.gameId !== g.id) {
    frame?.destroy();
    frame = new PadFrame(g.id, g.controllerUrl);
  } else if (!g && frame) {
    frame.destroy();
    frame = null;
  }
}

// ------------------------------------------------------------------ görünüm

function linkText() {
  return link === 'p2p' ? 'P2P' : link === 'relay' ? 'Aktarım' : 'Bağlanıyor';
}

function render() {
  const me = state?.players.find((p) => p.id === pid);
  document.body.dataset.phase = state?.phase ?? 'join';
  document.body.style.setProperty('--me', me?.color ?? '#7c5cff');

  if (!code) {
    $view.innerHTML = msgView('Oda kodu yok', 'Ana ekrandaki QR kodu okut.');
    return;
  }
  if (status === 'noroom') {
    $view.innerHTML = msgView('Oda bulunamadı', `"${esc(code)}" odası kapanmış olabilir. Ana ekrandaki yeni QR kodu okut.`);
    return;
  }
  if (status === 'closed') {
    frame?.destroy();
    frame = null;
    $view.innerHTML = msgView('Oda kapandı', 'Ana ekran kapandı ya da yenilendi. QR kodu yeniden okut.');
    return;
  }
  if (status === 'idle') {
    $view.innerHTML = joinView();
    const form = $view.querySelector('form')!;
    const input = form.querySelector('input')!;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim().slice(0, 14);
      if (!name) {
        input.focus();
        return;
      }
      join(name);
    });
    return;
  }
  if (!state || !me) {
    $view.innerHTML = msgView(status === 'reconnecting' ? 'Yeniden bağlanıyor…' : 'Bağlanıyor…', `Oda ${esc(code)}`);
    return;
  }

  const top = `
    <header class="pad-top">
      <span class="me"><span class="avatar" style="--c:${me.color}">${esc(me.name.slice(0, 1).toUpperCase())}</span>${esc(me.name)}${me.admin ? ' <em>yönetici</em>' : ''}</span>
      <span class="linkbadge" data-kind="${link}">${linkText()}</span>
    </header>`;
  const note = notice ? `<div class="notice">${esc(notice)}</div>` : '';

  if (state.phase === 'lobby') {
    const others = state.players
      .map((p) => `<li style="--c:${p.color}" class="${p.ready ? 'ok' : ''}"><span class="dot"></span>${esc(p.name)}</li>`)
      .join('');
    $view.innerHTML = `${top}
      <main class="pad-lobby">
        <button class="ready-btn ${me.ready ? 'on' : ''}" type="button">
          <span class="big">${me.ready ? 'HAZIR' : 'HAZIRIM'}</span>
          <span class="small">${me.ready ? 'İptal için dokun' : 'Dokun'}</span>
        </button>
        <p class="pad-hint">${state.starting ? 'Başlıyoruz!' : 'Herkes hazır olunca başlıyoruz'}</p>
        <ul class="mini-roster">${others}</ul>
      </main>${note}`;
    $view.querySelector('.ready-btn')!.addEventListener('click', () => {
      buzz(20);
      net?.send({ t: 'ready', v: !me.ready });
    });
    return;
  }

  if (state.phase === 'menu') {
    const sel = state.menu?.games[state.menu.selected];
    const admin = state.players.find((p) => p.admin);
    if (me.admin) {
      $view.innerHTML = `${top}
        <main class="pad-menu">
          <div class="sel-info">
            <p class="pad-hint">Oyunu sen seçiyorsun</p>
            <div class="sel-title">${esc(sel?.title ?? '')}${sel && !sel.available ? ' <em>yakında</em>' : ''}</div>
          </div>
          <div class="dpad">
            <button data-k="up" class="up">▲</button>
            <button data-k="left" class="left">◀</button>
            <button data-k="ok" class="ok">SEÇ</button>
            <button data-k="right" class="right">▶</button>
            <button data-k="down" class="down">▼</button>
          </div>
        </main>${note}`;
      $view.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          buzz();
          net?.send({ t: 'nav', k: b.dataset.k as NavKey });
        }),
      );
    } else {
      $view.innerHTML = `${top}
        <main class="pad-menu">
          <p class="pad-hint"><b>${esc(admin?.name ?? 'Yönetici')}</b> oyun seçiyor</p>
          <div class="sel-title">${esc(sel?.title ?? '')}</div>
          <p class="pad-hint">Ekrana bak</p>
        </main>${note}`;
    }
    return;
  }

  // Oyun: kumanda iframe'i tam ekran. Yöneticiye küçük çıkış tuşu.
  $view.innerHTML = me.admin
    ? `<button class="exit-btn ${exitArmed ? 'armed' : ''}" type="button">${exitArmed ? 'Menüye dön?' : '✕'}</button>${note}`
    : note;
  $view.querySelector('.exit-btn')?.addEventListener('click', () => {
    if (exitArmed) {
      exitArmed = false;
      net?.send({ t: 'nav', k: 'back' });
    } else {
      exitArmed = true;
      setTimeout(() => {
        exitArmed = false;
        render();
      }, 2500);
    }
    render();
  });
}

function joinView(): string {
  const last = esc(store.get('pp.name') ?? '');
  return `
    <main class="pad-join">
      <div class="brand">Pocket<b>Play</b></div>
      <p class="pad-hint">Oda <b>${esc(code)}</b></p>
      <form>
        <input name="n" maxlength="14" autocomplete="nickname" placeholder="Adın" value="${last}" enterkeyhint="go" />
        <button type="submit">Katıl</button>
      </form>
    </main>`;
}

function msgView(title: string, text: string) {
  return `<main class="pad-msg"><div class="brand">Pocket<b>Play</b></div><h2>${title}</h2><p>${text}</p></main>`;
}

// Aynı odada sayfa yenilendiyse adı sormadan geri bağlan.
let rejoin = false;
try {
  rejoin = !!code && sessionStorage.getItem('pp.room') === code && !!store.get('pp.name');
} catch {
  /* yoksay */
}
if (rejoin) join(store.get('pp.name')!);
else render();
