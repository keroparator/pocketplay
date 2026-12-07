// Roket Ralli — telefon kumandası.
// Sol yarı: sol / sağ + fren. Sağ yarı: roket ve kalkan. Araç kendiliğinden gider.
import { connectController } from '@pocketplay/sdk';
import './controller.css';

const pc = connectController();
const pad = document.getElementById('pad')!;
const hud = document.getElementById('hud')!;

// Kısa titreşimler bazı motorlarda (ör. Samsung) hissedilmiyor; tekli basışlar en az 30 ms.
const buzz = (ms: number | number[]) => {
  try {
    navigator.vibrate?.(typeof ms === 'number' ? Math.max(ms, 30) : ms);
  } catch {
    /* desteklenmiyor */
  }
};

pc.onStart((me) => {
  document.body.style.setProperty('--me', me.color);
});

// ---------------------------------------------------------------- dokunma
// Her parmağın o an hangi düğmenin üstünde olduğunu izle (parmak kaydırınca da çalışır).
const pointers = new Map<number, HTMLElement | null>();
let held = { l: false, r: false, b: false };
const skillsHeld = new Set<string>();

function hit(x: number, y: number): HTMLElement | null {
  return (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>('[data-k],[data-s]') ?? null;
}

function evaluate() {
  const next = { l: false, r: false, b: false };
  const skills = new Set<string>();
  for (const el of pointers.values()) {
    if (!el) continue;
    if (el.dataset.k) next[el.dataset.k as 'l' | 'r' | 'b'] = true;
    if (el.dataset.s) skills.add(el.dataset.s);
  }
  for (const s of skills) {
    if (!skillsHeld.has(s)) {
      pc.send({ s });
      buzz(18);
    }
  }
  skillsHeld.clear();
  skills.forEach((s) => skillsHeld.add(s));

  if (next.l !== held.l || next.r !== held.r || next.b !== held.b) {
    if ((next.l && !held.l) || (next.r && !held.r) || (next.b && !held.b)) buzz(8);
    held = next;
    pc.input(held);
  }
  document.querySelectorAll<HTMLElement>('[data-k],[data-s]').forEach((el) => {
    const on = el.dataset.k ? held[el.dataset.k as 'l' | 'r' | 'b'] : skills.has(el.dataset.s!);
    el.classList.toggle('on', on);
  });
}

const onDown = (e: PointerEvent) => {
  e.preventDefault();
  pointers.set(e.pointerId, hit(e.clientX, e.clientY));
  evaluate();
};
const onMove = (e: PointerEvent) => {
  if (!pointers.has(e.pointerId)) return;
  const el = hit(e.clientX, e.clientY);
  if (el !== pointers.get(e.pointerId)) {
    pointers.set(e.pointerId, el);
    evaluate();
  }
};
const onUp = (e: PointerEvent) => {
  pointers.delete(e.pointerId);
  evaluate();
};
document.addEventListener('pointerdown', onDown, { passive: false });
document.addEventListener('pointermove', onMove);
document.addEventListener('pointerup', onUp);
document.addEventListener('pointercancel', onUp);
document.addEventListener('contextmenu', (e) => e.preventDefault());

// Girdi kaybolabilir; düzenli aralıkla son durumu yeniden gönder.
setInterval(() => pc.input(held), 200);

// Klavye (masaüstünde deneme için).
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'ArrowLeft') held = { ...held, l: true };
  else if (e.code === 'ArrowRight') held = { ...held, r: true };
  else if (e.code === 'ArrowDown' || e.code === 'Space') held = { ...held, b: true };
  else if (e.code === 'KeyK') pc.send({ s: 'rocket' });
  else if (e.code === 'KeyL') pc.send({ s: 'shield' });
  else return;
  pc.input(held);
});
addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft') held = { ...held, l: false };
  else if (e.code === 'ArrowRight') held = { ...held, r: false };
  else if (e.code === 'ArrowDown' || e.code === 'Space') held = { ...held, b: false };
  else return;
  pc.input(held);
});

// ---------------------------------------------------------------- bekleme süreleri
const cooldown: Record<string, { end: number; total: number }> = {
  rocket: { end: 0, total: 1 },
  shield: { end: 0, total: 1 },
};

function setCd(s: string, left: number, total?: number) {
  const c = cooldown[s];
  if (!c) return;
  if (total) c.total = total;
  c.end = performance.now() + left * 1000;
}

function tick() {
  const now = performance.now();
  for (const [s, c] of Object.entries(cooldown)) {
    const el = document.querySelector<HTMLElement>(`[data-s="${s}"]`)!;
    const left = Math.max(0, c.end - now);
    const p = left / (c.total * 1000);
    el.style.setProperty('--p', String(p));
    el.classList.toggle('cooling', left > 0);
    if (el.dataset.ready === '0' && left === 0) buzz(10);
    el.dataset.ready = left > 0 ? '0' : '1';
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// ---------------------------------------------------------------- oyundan gelenler
pc.onMessage((d) => {
  if (!d || typeof d !== 'object') return;
  if (d.cd) setCd(d.cd, d.t, d.t);
  if (d.hit) {
    buzz([60, 40, 120]);
    pad.classList.remove('hit');
    void pad.offsetWidth;
    pad.classList.add('hit');
  }
  if (d.last) buzz([30, 60, 30]);
  if (d.fin) buzz([40, 40, 40, 40, 200]);
  if (d.st) {
    const st = d.st;
    // Ekrandaki gerçek kalan süreyle eşitle (yeniden bağlanma vb.).
    for (const s of ['rocket', 'shield'] as const) {
      const left = st.cd?.[s] ?? 0;
      const local = Math.max(0, cooldown[s].end - performance.now()) / 1000;
      if (Math.abs(local - left) > 0.4) setCd(s, left, left > cooldown[s].total ? left : undefined);
    }
    if (st.phase === 'countdown') hud.textContent = 'Hazırlan…';
    else if (st.phase === 'results') hud.textContent = `Yarış bitti · ${st.place}. oldun`;
    else if (st.fin) hud.textContent = `Bitirdin! ${st.place}. sıra`;
    else hud.textContent = `${st.place}/${st.n} · Tur ${st.lap}/${st.laps}`;
  }
});
