// Ortak kumanda (telefon yatay): solda 8 yönlü D-pad (sol yarının tamamı dokunma alanı),
// sağda A ve B, üst ortada sistem tuşu. Platform menüsünde ve bütün oyunlarda aynı düzen.
// Dokunma mantığı DOM'a doğrudan yazar (her harekette Preact çizimi yok).
import { useEffect, useRef, useState } from 'preact/hooks';
import { PAD_KEYS, type LinkKind, type PadFace, type PadKey, type PadState, type PlayerInfo } from '@pocketplay/protocol';
import { buzz } from './session';
import { Avatar, LinkBadge } from './room';
import { IconCrown, IconPause, IconRotate, IconUsers, PAD_ICONS } from './icons';

export interface PadLook {
  enabled: PadState;
  a?: PadFace;
  b?: PadFace;
}

const BIT = Object.fromEntries(PAD_KEYS.map((k, i) => [k, 1 << i])) as Record<PadKey, number>;
const DIRS = BIT.up | BIT.down | BIT.left | BIT.right;
const BTNS = BIT.a | BIT.b;
/** Basış titreşimi (ms). buzz() en kısa süreyi ve titreşim ayarını uygular. */
const PRESS_BUZZ_MS = 12;

/** 8 yön: 0 sağ, 1 sağ-alt, 2 alt, … (ekran y aşağı). */
const SECTOR_BITS = [
  BIT.right,
  BIT.right | BIT.down,
  BIT.down,
  BIT.down | BIT.left,
  BIT.left,
  BIT.left | BIT.up,
  BIT.up,
  BIT.up | BIT.right,
];
/** Çapraz dilimin yarı genişliği (derece). 22,5'ten dar: düz yön (ör. direksiyon) kazara çapraza kaymasın. */
const DIAG_HALF = 19;

/** Merkeze göre konumdan yön bitleri; ölü bölge içinde 0. */
function dirBits(dx: number, dy: number, dead: number): number {
  if (dx * dx + dy * dy < dead * dead) return 0;
  const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  let i = Math.round(deg / 45) % 8;
  if (i % 2 === 1 && Math.abs(deg - i * 45) > DIAG_HALF) i = (deg > i * 45 ? i + 1 : i - 1 + 8) % 8;
  return SECTOR_BITS[i];
}

const KEYBOARD: Record<string, number> = {
  ArrowUp: BIT.up,
  KeyW: BIT.up,
  ArrowDown: BIT.down,
  KeyS: BIT.down,
  ArrowLeft: BIT.left,
  KeyA: BIT.left,
  ArrowRight: BIT.right,
  KeyD: BIT.right,
  Space: BIT.a,
  Enter: BIT.a,
  KeyK: BIT.a,
  KeyJ: BIT.b,
  KeyX: BIT.b,
};

function enabledBits(e: PadState) {
  return PAD_KEYS.reduce((m, k) => (e[k] ? m | BIT[k] : m), 0);
}

function Face({ face, letter }: { face?: PadFace; letter: string }) {
  const Icon = face?.icon ? PAD_ICONS[face.icon] : null;
  if (Icon)
    return (
      <>
        <span class="pbtn-icon">
          <Icon />
        </span>
        <span class="pbtn-letter">{letter}</span>
      </>
    );
  return <span class={face?.label ? 'pbtn-label' : 'pbtn-main'}>{face?.label ?? letter}</span>;
}

/**
 * Dokunma alanı + görsel. `onChange(bits, down)`: bits = basılı ve açık tuşlar, down = bu olayda
 * yeni basılanlar. `active` false iken (duraklatma, dik tutuş) her şey bırakılır.
 */
export function Gamepad({
  look,
  active,
  onChange,
}: {
  look: PadLook;
  active: boolean;
  onChange: (bits: number, down: number) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const lookRef = useRef(look);
  lookRef.current = look;
  const activeRef = useRef(active);
  activeRef.current = active;
  const cb = useRef(onChange);
  cb.current = onChange;
  const api = useRef<{ update(): void; release(): void } | null>(null);

  useEffect(() => {
    const el = root.current!;
    const dpad = el.querySelector<HTMLElement>('.dpad')!;
    const zone = el.querySelector<HTMLElement>('.gp-dir')!;
    const thumb = el.querySelector<HTMLElement>('.thumb')!;
    const keyEls = PAD_KEYS.map((k) => el.querySelector<HTMLElement>(`[data-k="${k}"]`)!);
    const btnA = keyEls[PAD_KEYS.indexOf('a')];
    const btnB = keyEls[PAD_KEYS.indexOf('b')];

    let dirId: number | null = null;
    let dirRaw = 0;
    const btnPtr = new Map<number, number>();
    let kbd = 0;
    let out = 0;
    let shown = -1;

    const dirAt = (x: number, y: number) => {
      const r = dpad.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const rad = r.width / 2;
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, (rad * 0.62) / d);
      thumb.style.transform = `translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)`;
      return dirBits(dx, dy, Math.max(14, rad * 0.24));
    };
    /** Sağ yarı: en yakın tuş (yarıçapının iki katına kadar). */
    const btnAt = (x: number, y: number) => {
      let best = 0;
      let bestD = Infinity;
      for (const [b, bit] of [
        [btnA, BIT.a],
        [btnB, BIT.b],
      ] as const) {
        const r = b.getBoundingClientRect();
        const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
        if (d < bestD && d < r.width) {
          best = bit;
          bestD = d;
        }
      }
      return best;
    };

    const update = () => {
      let raw = dirRaw | kbd;
      for (const b of btnPtr.values()) raw |= b;
      const on = activeRef.current ? enabledBits(lookRef.current.enabled) : 0;
      const next = raw & on;
      if (next !== shown) {
        shown = next;
        keyEls.forEach((k, i) => k.classList.toggle('on', !!(next & (1 << i))));
      }
      thumb.classList.toggle('show', dirId !== null);
      if (next === out) return;
      const down = next & ~out;
      const wasDir = out & DIRS;
      out = next;
      if (down & BTNS || (down & DIRS && !wasDir)) buzz(PRESS_BUZZ_MS);
      cb.current(next, down);
    };
    const release = () => {
      dirId = null;
      dirRaw = 0;
      btnPtr.clear();
      kbd = 0;
      update();
    };
    api.current = { update, release };

    const onDown = (e: PointerEvent) => {
      if (!activeRef.current) return;
      e.preventDefault();
      if (e.clientX < zone.getBoundingClientRect().right) {
        // Sol yarıda yeni parmak yönü devralır.
        dirId = e.pointerId;
        dirRaw = dirAt(e.clientX, e.clientY);
      } else {
        btnPtr.set(e.pointerId, btnAt(e.clientX, e.clientY));
      }
      update();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId === dirId) dirRaw = dirAt(e.clientX, e.clientY);
      else if (btnPtr.has(e.pointerId)) btnPtr.set(e.pointerId, btnAt(e.clientX, e.clientY));
      else return;
      update();
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId === dirId) {
        dirId = null;
        dirRaw = 0;
      }
      btnPtr.delete(e.pointerId);
      update();
    };
    const onKey = (e: KeyboardEvent) => {
      const bit = KEYBOARD[e.code];
      if (!bit || !activeRef.current) return;
      e.preventDefault();
      if (e.repeat) return;
      kbd = e.type === 'keydown' ? kbd | bit : kbd & ~bit;
      update();
    };
    const onHide = () => {
      if (document.visibilityState !== 'visible') release();
    };
    // iOS: dokunmada kaydırma/yakınlaştırma olmasın.
    const noTouch = (e: TouchEvent) => e.preventDefault();

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    el.addEventListener('lostpointercapture', onUp);
    el.addEventListener('touchstart', noTouch, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('keydown', onKey);
    addEventListener('keyup', onKey);
    addEventListener('blur', release);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      release();
      api.current = null;
      el.removeEventListener('touchstart', noTouch);
      removeEventListener('keydown', onKey);
      removeEventListener('keyup', onKey);
      removeEventListener('blur', release);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, []);

  // Açık tuşlar ya da etkinlik değişince basılı durum yeniden süzülür.
  useEffect(() => {
    if (active) api.current?.update();
    else api.current?.release();
  }, [active, look]);

  const off = (k: PadKey) => (look.enabled[k] ? undefined : 'off');
  return (
    <div class="gp-pad" ref={root}>
      <div class="gp-dir">
        <div class="dpad">
          <i class="arm up" data-k="up" data-state={off('up')} />
          <i class="arm down" data-k="down" data-state={off('down')} />
          <i class="arm left" data-k="left" data-state={off('left')} />
          <i class="arm right" data-k="right" data-state={off('right')} />
          <i class="hub" />
          <i class="thumb" />
        </div>
      </div>
      <div class="gp-btns">
        <div class="pbtn b" data-k="b" data-state={off('b')} aria-label="B">
          <Face face={look.b} letter="B" />
        </div>
        <div class="pbtn a" data-k="a" data-state={off('a')} aria-label="A">
          <Face face={look.a} letter="A" />
        </div>
      </div>
    </div>
  );
}

function usePortrait() {
  const mq = typeof matchMedia === 'function' ? matchMedia('(orientation: portrait)') : null;
  const [portrait, setPortrait] = useState(!!mq?.matches);
  useEffect(() => {
    if (!mq) return;
    const f = () => setPortrait(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  return portrait;
}

export type SysAction = 'open' | 'resume' | 'exit';

export interface PadScreenProps {
  me: PlayerInfo;
  link: LinkKind;
  look: PadLook;
  /** Üst ortada kısa yazı (menüde seçili oyun ya da kimin seçtiği). */
  caption?: string;
  /** Sistem tuşu: 'on' yönetici, 'off' sönük, 'none' gösterilmez. */
  sys: 'on' | 'off' | 'none';
  paused: boolean;
  /** Duraklatma panelinde kimin devam ettireceği (yönetici değilse). */
  adminName?: string;
  onPad: (bits: number, down: number) => void;
  onSys: (a: SysAction) => void;
  onPlayers?: () => void;
  /** Verilirse kendi adı/rengi dokunulabilir (menüde renk değiştirme). */
  onMe?: () => void;
}

function MeLabel({ me }: { me: PlayerInfo }) {
  return (
    <>
      <Avatar p={me} size="sm" />
      <span class="me-name">{me.name}</span>
      {me.admin && (
        <span class="crown" title="Yönetici">
          <IconCrown />
        </span>
      )}
    </>
  );
}

/** Menü ve oyun fazında telefonun tamamı: üst şerit + kumanda + duraklatma paneli. */
export function PadScreen(p: PadScreenProps) {
  const portrait = usePortrait();
  const admin = p.me.admin;
  return (
    <div class="gp" style={{ '--me': p.me.color }}>
      <header class="gp-top">
        {p.onMe ? (
          <button type="button" class="me me-btn" onClick={p.onMe} aria-label="Rengini değiştir">
            <MeLabel me={p.me} />
          </button>
        ) : (
          <span class="me">
            <MeLabel me={p.me} />
          </span>
        )}
        <span class="gp-mid">
          {p.sys !== 'none' && (
            <button
              type="button"
              class="sys"
              disabled={p.sys === 'off'}
              aria-label="Sistem menüsü"
              onClick={() => {
                buzz(PRESS_BUZZ_MS);
                p.onSys(p.paused ? 'resume' : 'open');
              }}
            >
              <IconPause />
            </button>
          )}
          {p.caption && <span class="gp-caption">{p.caption}</span>}
        </span>
        <span class="topbar-right">
          {p.onPlayers && (
            <button type="button" class="btn ghost small" onClick={p.onPlayers} aria-label="Oyuncular">
              <IconUsers />
            </button>
          )}
          <LinkBadge k={p.link} />
        </span>
      </header>
      <Gamepad look={p.look} active={!p.paused && !portrait} onChange={p.onPad} />
      {p.paused && (
        <div class="sys-wrap">
          <section class="sys-sheet" role="dialog" aria-label="Duraklatıldı">
            <h2>Duraklatıldı</h2>
            {admin ? (
              <div class="sys-actions">
                <button type="button" class="btn primary big" onClick={() => p.onSys('resume')}>
                  Devam
                </button>
                <button type="button" class="btn secondary big" onClick={() => p.onSys('exit')}>
                  Menüye dön
                </button>
              </div>
            ) : (
              <p class="hint">
                <b>{p.adminName ?? 'Yönetici'}</b> devam ettirecek
              </p>
            )}
          </section>
        </div>
      )}
      {portrait && (
        <div class="rotate" role="status">
          <span class="rotate-icon">
            <IconRotate />
          </span>
          <p>Telefonu yan çevir</p>
        </div>
      )}
    </div>
  );
}
