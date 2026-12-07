// Roket Ralli — telefon kumandası (yatay tutulur; dik tutulursa CSS düzeni 90° döndürür).
// Sol başparmak: ◀ ▶ direksiyon. Sağ başparmak: eşya düğmesi + fren. Araç kendiliğinden gider.
// Sözleşme: ./protocol.ts (PadInput, PadMsg, PadState, ScreenMsg).
import { connectController } from '@pocketplay/sdk';
import type { ItemKind, PadInput, PadMsg, PadState, ScreenMsg } from './protocol';
import { startDemo } from './controller/demo';
import './controller.css';

const pc = connectController();
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const pad = $('pad');
const itemBtn = $('item');

const ITEM_NAME: Record<ItemKind, string> = { rocket: 'ROKET', shield: 'KALKAN', turbo: 'TURBO' };
const ACTIVE_NAME: Record<ItemKind, string> = { rocket: 'Roket', shield: 'Kalkan açık', turbo: 'Turbo!' };

// Kısa titreşimler bazı motorlarda (ör. Samsung) hissedilmiyor; tekli süreler en az 30 ms.
// Titreşimi SDK üzerinden üst sayfa yapar (Chrome dokunulmamış iframe'de engelliyor).
const buzz = (ms: number | number[]) => pc.vibrate(typeof ms === 'number' ? Math.max(ms, 30) : ms);

// ---------------------------------------------------------------- çıkış (SDK ya da demo)
let demo: ReturnType<typeof startDemo> | null = null;
const out = {
  input(d: PadInput) {
    pc.input(d);
    demo?.input(d);
  },
  send(d: PadMsg) {
    pc.send(d);
    demo?.send(d);
  },
};

// ---------------------------------------------------------------- durum
let st: PadState | null = null;
let admin = false;
/** Kullanıldıktan hemen sonra eski durum gelirse eşyayı geri göstermemek için. */
let usedKind: ItemKind | null = null;
let usedAt = 0;
/** `got` olayı durumdan önce gelirse eşyayı hemen göster. */
let gotKind: ItemKind | null = null;
let gotAt = 0;

const phase = () => st?.phase ?? 'wait';
const driving = () => phase() === 'race' || phase() === 'countdown';

function currentItem(): ItemKind | null {
  const now = performance.now();
  let it = st?.item ?? null;
  if (it && it === usedKind && now - usedAt < 700) it = null;
  if (!it && gotKind && now - gotAt < 700) it = gotKind;
  return it;
}

// ---------------------------------------------------------------- dokunma
// Her parmağın o an hangi tuşun üstünde olduğunu izle (parmak kaydırınca da çalışır).
// Dönmüş düzende de doğru: elementFromPoint ekran koordinatıyla CSS dönüşümünü hesaba katar.
interface Touch {
  el: HTMLElement | null;
  /** Direksiyonda başlayan parmak yalnız direksiyon sürer ve dışarı kayınca son yönde kalır. */
  steer: boolean;
}
const touches = new Map<number, Touch>();
let held = { l: false, r: false, b: false };
let kbd = { l: false, r: false, b: false };
let lastInput: PadInput = { s: 0, b: false };

function keyAt(x: number, y: number): HTMLElement | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  return el?.closest<HTMLElement>('[data-k],[data-a]') ?? null;
}
const isSteer = (el: HTMLElement | null) => el?.dataset.k === 'l' || el?.dataset.k === 'r';

function act(a: string) {
  switch (a) {
    case 'use': {
      const it = currentItem();
      if (phase() !== 'race' || !it || st?.fin) return;
      out.send({ use: 1 });
      usedKind = it;
      usedAt = performance.now();
      gotKind = null;
      buzz(30);
      render();
      return;
    }
    case 'prev':
    case 'next':
      if (phase() !== 'select' || !admin) return;
      out.send({ nav: a === 'prev' ? -1 : 1 });
      buzz(30);
      return;
    case 'bots':
      if (phase() === 'select' && admin) out.send({ bots: !(st?.bots ?? true) });
      break;
    case 'go':
      if (phase() === 'select' && admin) out.send({ go: 1 });
      break;
    case 'again':
      if (phase() === 'results' && admin) out.send({ again: 1 });
      break;
    case 'quit':
      if (phase() === 'results' && admin) out.send({ quit: 1 });
      break;
    default:
      return;
  }
  buzz(30);
}

function evaluate() {
  const next = { l: kbd.l, r: kbd.r, b: kbd.b };
  const on = new Set<HTMLElement>();
  for (const t of touches.values()) {
    if (!t.el) continue;
    on.add(t.el);
    const k = t.el.dataset.k as 'l' | 'r' | 'b' | undefined;
    if (k) next[k] = true;
  }
  if (!driving()) next.l = next.r = next.b = false;
  if (next.l !== held.l || next.r !== held.r || next.b !== held.b) {
    held = next;
    sendInput();
  }
  document.querySelectorAll<HTMLElement>('[data-k],[data-a]').forEach((el) => {
    const k = el.dataset.k as 'l' | 'r' | 'b' | undefined;
    el.classList.toggle('on', on.has(el) || (!!k && held[k]));
  });
}

function sendInput(force = false) {
  const s: PadInput['s'] = held.l === held.r ? 0 : held.l ? -1 : 1;
  const d: PadInput = { s, b: held.b };
  if (!force && d.s === lastInput.s && d.b === lastInput.b) return;
  lastInput = d;
  out.input(d);
}

const onDown = (e: PointerEvent) => {
  e.preventDefault();
  const el = keyAt(e.clientX, e.clientY);
  touches.set(e.pointerId, { el, steer: isSteer(el) });
  if (el?.dataset.k && driving()) buzz(30);
  if (el?.dataset.a && !('up' in el.dataset)) act(el.dataset.a);
  evaluate();
};
const onMove = (e: PointerEvent) => {
  const t = touches.get(e.pointerId);
  if (!t) return;
  let el = keyAt(e.clientX, e.clientY);
  if (t.steer) {
    // Direksiyon parmağı: yalnız ◀/▶ arasında geçer; dışarı taşarsa son yönü korur.
    if (!isSteer(el)) el = t.el;
  } else if (isSteer(el)) {
    // Sağ başparmak direksiyona kayarsa yön vermesin.
    el = null;
  }
  if (el === t.el) return;
  // Onay tuşları (data-up) kaydırmayla basılmaz; parmak dışarı çıkınca basış iptal.
  if (el && 'up' in el.dataset) el = null;
  t.el = el;
  // Kaydırarak eşya düğmesine girmek de kullanır (frenden eşyaya geçiş).
  if (el?.dataset.a === 'use') act('use');
  evaluate();
};
const onUp = (e: PointerEvent) => {
  const t = touches.get(e.pointerId);
  touches.delete(e.pointerId);
  if (t?.el && 'up' in t.el.dataset && e.type === 'pointerup' && keyAt(e.clientX, e.clientY) === t.el) {
    act(t.el.dataset.a!);
  }
  evaluate();
};
document.addEventListener('pointerdown', onDown, { passive: false });
document.addEventListener('pointermove', onMove, { passive: true });
document.addEventListener('pointerup', onUp);
document.addEventListener('pointercancel', onUp);
document.addEventListener('contextmenu', (e) => e.preventDefault());
// iOS: çift dokunma yakınlaştırması ve hareket (pinch) olmasın.
document.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturestart', (e) => e.preventDefault());
// Sekme arka plana giderse parmaklar bırakılmış say.
addEventListener('blur', () => {
  touches.clear();
  kbd = { l: false, r: false, b: false };
  evaluate();
});

// Girdi kaybolabilir; sürüşte son durumu düzenli olarak yeniden gönder.
setInterval(() => {
  if (driving()) sendInput(true);
}, 200);

// Klavye (masaüstünde deneme için).
const KEYMAP: Record<string, 'l' | 'r' | 'b'> = {
  ArrowLeft: 'l',
  KeyA: 'l',
  ArrowRight: 'r',
  KeyD: 'r',
  ArrowDown: 'b',
  KeyS: 'b',
};
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = KEYMAP[e.code];
  const p = phase();
  if (p === 'select' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) {
    act(e.code === 'ArrowLeft' ? 'prev' : 'next');
  } else if (k) {
    kbd = { ...kbd, [k]: true };
    evaluate();
  } else if (e.code === 'Space' || e.code === 'KeyE' || e.code === 'Enter') {
    act(p === 'select' ? 'go' : p === 'results' ? 'again' : 'use');
  } else if (e.code === 'KeyQ' || e.code === 'Escape') {
    act('quit');
  } else return;
  e.preventDefault();
});
addEventListener('keyup', (e) => {
  const k = KEYMAP[e.code];
  if (!k) return;
  kbd = { ...kbd, [k]: false };
  evaluate();
});

// ---------------------------------------------------------------- çizim
let lastPhase = '';
let lastCount = -1;

function render() {
  const p = phase();
  pad.dataset.phase = p;
  pad.classList.toggle('admin', admin);
  if (p !== lastPhase) {
    lastPhase = p;
    // Faz değişince basılı tuşları bırak (ör. sonuç ekranında direksiyon kalmasın).
    touches.clear();
    evaluate();
    if (!driving()) sendInput();
  }
  if (!st) return;

  // Üst şerit
  $('place').innerHTML = `<b>${st.place || '–'}</b><small>/${st.n || '–'}</small>`;
  $('lap').innerHTML = `<small>Tur</small><b>${Math.max(1, st.lap)}</b><small>/${st.laps}</small>`;
  $('barTitle').textContent = p === 'select' ? 'Pist seçimi' : p === 'results' ? 'Yarış bitti' : '';

  // Eşya
  const it = currentItem();
  const active = st.active ?? null;
  itemBtn.dataset.item = it ?? '';
  itemBtn.dataset.active = active ?? '';
  // Ekran kalan oranı gönderiyorsa gerçek bir azalan çubuk; yoksa döngüsel animasyon.
  const timed = !!active && typeof st.activeT === 'number';
  itemBtn.classList.toggle('timed', timed);
  if (timed) itemBtn.style.setProperty('--t', String(Math.max(0, Math.min(1, st.activeT!))));
  $('itemIco').setAttribute('href', `#i-${it ?? active ?? 'box'}`);
  $('itemName').textContent = it ? ITEM_NAME[it] : active ? ACTIVE_NAME[active] : 'Kutu topla';
  $('itemHint').textContent = it && active ? ACTIVE_NAME[active] : '';

  // Geri sayım
  const c = st.count ?? 0;
  if (p === 'countdown' && c !== lastCount) {
    lastCount = c;
    const el = $('count');
    el.textContent = c > 0 ? String(c) : 'BAŞLA';
    el.classList.remove('tick');
    void el.offsetWidth;
    el.classList.add('tick');
    buzz(c > 0 ? 30 : 80);
  }
  if (p !== 'countdown') lastCount = -1;

  // Yarış içi bildirimler
  const finished = p === 'race' && !!st.fin;
  // Yarış ortasında katılan: ekranda aracı yok (place 0), sonraki yarışa girer.
  const spectator = (p === 'race' || p === 'countdown') && !st.fin && st.place === 0;
  pad.classList.toggle('done', finished || spectator);
  $('respawn').classList.toggle('show', p === 'race' && !!st.respawn && !finished);
  const fin = $('finNote');
  fin.classList.toggle('show', finished || spectator);
  if (finished) fin.textContent = `Bitirdin · ${st.fin}. sıra — diğerleri bekleniyor`;
  else if (spectator) fin.textContent = 'Yarış sürüyor — izliyorsun, sonraki yarışa katılacaksın';

  // Pist seçimi
  if (p === 'select') {
    const tracks = st.tracks ?? [];
    const sel = Math.min(Math.max(st.sel ?? 0, 0), Math.max(tracks.length - 1, 0));
    const t = tracks[sel];
    $('trackTitle').textContent = t?.title ?? 'Pist seçiliyor';
    $('trackSub').textContent = t?.sub ?? '';
    const dots = $('trackDots');
    if (dots.childElementCount !== tracks.length) dots.innerHTML = tracks.map(() => '<i></i>').join('');
    [...dots.children].forEach((d, i) => d.classList.toggle('sel', i === sel));
    const guest = pad.querySelector('.view-select .waiting')!;
    const botTxt = st.bots ? (st.botN ? `${st.botN} bot katılacak` : 'Botlara yer yok') : 'Botlar kapalı';
    guest.textContent = t ? `Yönetici pisti seçiyor · ${botTxt}` : 'Yönetici bekleniyor';
    const bb = pad.querySelector<HTMLElement>('.bots-btn')!;
    bb.setAttribute('aria-pressed', String(!!st.bots));
    $('botsLabel').textContent = st.bots ? (st.botN ? `${st.botN} bot` : 'Bot: yer yok') : 'Bot yok';
  }

  // Sonuç
  if (p === 'results') {
    const place = st.fin ?? st.place;
    $('resPlace').textContent = place ? `${place}.` : '–';
    $('resText').textContent = place === 1 ? 'oldun · kazandın!' : 'oldun';
  }
}

// ---------------------------------------------------------------- oyundan gelenler
let toastTimer = 0;
function toast(text: string, ms = 1800) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), ms);
}
function restart(el: HTMLElement, cls: string) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function onScreen(d: ScreenMsg) {
  if (!d || typeof d !== 'object') return;
  if (d.st) {
    st = d.st;
    admin = !!st.admin;
  }
  if (d.got) {
    gotKind = d.got;
    gotAt = performance.now();
    buzz(40);
    restart(itemBtn, 'got');
  }
  if (d.hit) {
    buzz([60, 40, 120]);
    restart($('flash'), 'blink');
  }
  if (d.land) buzz(35);
  if (d.last) {
    buzz([30, 60, 30]);
    toast('SON TUR');
  }
  if (d.fin) {
    buzz([40, 40, 40, 40, 200]);
    toast(`${d.fin}. oldun!`, 2400);
  }
  render();
}
itemBtn.addEventListener('animationend', (e) => {
  if (e.animationName === 'pop') itemBtn.classList.remove('got');
});

pc.onMessage((d) => onScreen(d as ScreenMsg));
pc.onStart((me) => {
  pad.style.setProperty('--me', me.color);
  $('name').textContent = me.name;
  // Durum gelene kadar yönetici bilgisini katılım bilgisinden al.
  if (!st) admin = !!me.admin;
});

// ---------------------------------------------------------------- önizleme (iframe dışında)
if (pc.standalone) {
  const log = $('demoLog');
  log.hidden = false;
  demo = startDemo(new URLSearchParams(location.search), onScreen, (line) => (log.textContent = line));
  $('name').textContent = 'Önizleme';
}
render();
