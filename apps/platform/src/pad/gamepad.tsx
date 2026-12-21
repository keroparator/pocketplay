// Ortak kumanda (telefon yatay): solda yön alanı (sol yarının tamamı dokunma alanı), sağda A ve
// B, üst ortada sistem tuşu. A/B/sistem tuşu ve yerleşim her yerde aynı; yön alanının düzenini
// oyun seçer: 8 yönlü D-pad (varsayılan, platform menüsü hep bu) ya da yalnız büyük ← / →.
// Dokunma mantığı DOM'a doğrudan yazar (her harekette Preact çizimi yok).
import { useEffect, useRef, useState } from 'preact/hooks';
import { PAD_KEYS, type LinkKind, type PadKey, type PadLayout, type PlayerInfo } from '@pocketplay/protocol';
import { buzz, type RoomState } from './session';
import { Avatar, ColorPicker, LinkBadge } from './room';
import { IconCrown, IconPause, IconRotate, IconUsers } from './icons';

export interface PadLook {
  /** false: kumanda sönük, basış gitmez (menüde yönetici olmayan). Oyun bunu değiştiremez. */
  on: boolean;
  dpad: PadLayout;
}

const BIT = Object.fromEntries(PAD_KEYS.map((k, i) => [k, 1 << i])) as Record<PadKey, number>;
const DIRS = BIT.up | BIT.down | BIT.left | BIT.right;
const BTNS = BIT.a | BIT.b;
/** Düzen başına gönderilebilen tuşlar ('lr': ↑ ↓ yok). */
const LAYOUT_BITS: Record<PadLayout, number> = { '8way': DIRS | BTNS, lr: BIT.left | BIT.right | BTNS };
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

/** Yön alanındaki bir parmak: son konumu (düzen değişince yeniden yorumlanır) ve bitleri. */
interface DirPtr {
  x: number;
  y: number;
  bits: number;
}

/**
 * Dokunma alanı + görsel. `onChange(bits, down)`: bits = basılı ve geçerli tuşlar, down = bu olayda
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
  const api = useRef<{ relayout(): void; release(): void } | null>(null);

  useEffect(() => {
    const el = root.current!;
    const zone = el.querySelector<HTMLElement>('.gp-dir')!;
    const btnA = el.querySelector<HTMLElement>('.pbtn.a')!;
    const btnB = el.querySelector<HTMLElement>('.pbtn.b')!;

    // 8 yönde yalnız son parmak yönü sürer; 'lr'de her parmak kendi düğmesine basar (ikisi birden olur).
    const dirPtr = new Map<number, DirPtr>();
    const btnPtr = new Map<number, number>();
    let kbd = 0;
    let out = 0;
    let shown = -1;

    const thumbEl = () => el.querySelector<HTMLElement>('.thumb');
    /** 8 yön: D-pad merkezine göre açı (D-pad dışı da sayılır); başparmak halkasını taşır. */
    const dpadAt = (x: number, y: number) => {
      const dpad = el.querySelector<HTMLElement>('.dpad');
      if (!dpad) return 0;
      const r = dpad.getBoundingClientRect();
      const rad = r.width / 2;
      const dx = x - (r.left + rad);
      const dy = y - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, (rad * 0.62) / d);
      const thumb = thumbEl();
      if (thumb) thumb.style.transform = `translate(${(dx * k).toFixed(1)}px, ${(dy * k).toFixed(1)}px)`;
      return dirBits(dx, dy, Math.max(14, rad * 0.24));
    };
    /** Sol/sağ: iki düğmenin arasındaki çizginin solu ←, sağı → (sol yarının tamamı). */
    const lrAt = (x: number) => {
      const lr = el.querySelector<HTMLElement>('.lr') ?? zone;
      const r = lr.getBoundingClientRect();
      return x < r.left + r.width / 2 ? BIT.left : BIT.right;
    };
    const dirAt = (x: number, y: number) => (lookRef.current.dpad === 'lr' ? lrAt(x) : dpadAt(x, y));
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
      let raw = kbd;
      for (const p of dirPtr.values()) raw |= p.bits;
      for (const b of btnPtr.values()) raw |= b;
      const look = lookRef.current;
      const mask = activeRef.current && look.on ? LAYOUT_BITS[look.dpad] : 0;
      const next = raw & mask;
      if (next !== shown) {
        shown = next;
        el.querySelectorAll<HTMLElement>('[data-k]').forEach((k) => k.classList.toggle('on', !!(next & BIT[k.dataset.k as PadKey])));
      }
      thumbEl()?.classList.toggle('show', dirPtr.size > 0);
      if (next === out) return;
      const down = next & ~out;
      const wasDir = out & DIRS;
      out = next;
      if (down & BTNS || (down & DIRS && !wasDir) || (look.dpad === 'lr' && down & DIRS)) buzz(PRESS_BUZZ_MS);
      cb.current(next, down);
    };
    const release = () => {
      dirPtr.clear();
      btnPtr.clear();
      kbd = 0;
      update();
    };
    /** Düzen değişti (DOM yeni çizildi): basılı parmaklar yeni düzende yeniden yorumlanır. */
    const relayout = () => {
      shown = -1;
      const lr = lookRef.current.dpad === 'lr';
      if (!lr && dirPtr.size > 1) {
        const last = [...dirPtr.keys()].pop()!;
        for (const id of dirPtr.keys()) if (id !== last) dirPtr.delete(id);
      }
      for (const p of dirPtr.values()) p.bits = dirAt(p.x, p.y);
      update();
    };
    api.current = { relayout, release };

    const onDown = (e: PointerEvent) => {
      if (!activeRef.current) return;
      e.preventDefault();
      if (e.clientX < zone.getBoundingClientRect().right) {
        // 8 yönde sol yarıdaki yeni parmak yönü devralır.
        if (lookRef.current.dpad !== 'lr') dirPtr.clear();
        dirPtr.set(e.pointerId, { x: e.clientX, y: e.clientY, bits: dirAt(e.clientX, e.clientY) });
      } else {
        btnPtr.set(e.pointerId, btnAt(e.clientX, e.clientY));
      }
      update();
    };
    const onMove = (e: PointerEvent) => {
      const p = dirPtr.get(e.pointerId);
      if (p) {
        p.x = e.clientX;
        p.y = e.clientY;
        p.bits = dirAt(e.clientX, e.clientY);
      } else if (btnPtr.has(e.pointerId)) btnPtr.set(e.pointerId, btnAt(e.clientX, e.clientY));
      else return;
      update();
    };
    const onUp = (e: PointerEvent) => {
      dirPtr.delete(e.pointerId);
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

  // Etkinlik ya da düzen değişince basılı durum yeniden süzülür.
  useEffect(() => {
    if (active) api.current?.relayout();
    else api.current?.release();
  }, [active, look.on, look.dpad]);

  const state = look.on ? undefined : 'off';
  return (
    <div class="gp-pad" ref={root}>
      <div class="gp-dir" data-layout={look.dpad}>
        {look.dpad === 'lr' ? (
          <div class="lr">
            <i class="lrk left" data-k="left" data-state={state} aria-label="Sol" />
            <i class="lrk right" data-k="right" data-state={state} aria-label="Sağ" />
          </div>
        ) : (
          <div class="dpad">
            <i class="arm up" data-k="up" data-state={state} />
            <i class="arm down" data-k="down" data-state={state} />
            <i class="arm left" data-k="left" data-state={state} />
            <i class="arm right" data-k="right" data-state={state} />
            <i class="hub" />
            <i class="thumb" />
          </div>
        )}
      </div>
      <div class="gp-btns">
        <div class="pbtn b" data-k="b" data-state={state} aria-label="B">
          <span class="pbtn-main">B</span>
        </div>
        <div class="pbtn a" data-k="a" data-state={state} aria-label="A">
          <span class="pbtn-main">A</span>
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

export interface GuestMenuInfo {
  room: RoomState;
  adminName: string;
  inSettings: boolean;
  game?: { id: string; title: string; tagline?: string; accent?: string; available: boolean };
}

export interface PadScreenProps {
  me: PlayerInfo;
  link: LinkKind;
  look: PadLook;
  /** Üst ortada kısa yazı (menüde seçili oyun ya da kimin seçtiği). */
  caption?: string;
  /** Seçili oyunun vurgu rengi (yönetici üst oyun hapında). */
  captionAccent?: string;
  /** Menüde yönetici olmayan oyunculara gösterilen bekleme + hızlı renk değiştirme kartı. */
  guestMenu?: GuestMenuInfo;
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
          {p.caption && (
            <span class={`gp-caption${p.captionAccent ? ' pill' : ''}`} style={p.captionAccent ? { '--cap': p.captionAccent } : undefined}>
              {p.captionAccent && <i class="cap-dot" />}
              {p.caption}
            </span>
          )}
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
      {p.guestMenu && !p.paused && !portrait && (
        <div class="guest-wrap" aria-live="polite">
          <section class="guest-card" style={{ '--cap': p.guestMenu.game?.accent ?? 'var(--accent)' }}>
            <div class="guest-who">
              <span class="crown">
                <IconCrown />
              </span>
              <span>
                <b>{p.guestMenu.adminName}</b> {p.guestMenu.inSettings ? 'ayarlarda' : 'oyun seçiyor'}
              </span>
            </div>
            {!p.guestMenu.inSettings && p.guestMenu.game && (
              <div class="guest-game">
                <h2>{p.guestMenu.game.title}</h2>
                {p.guestMenu.game.tagline && <p>{p.guestMenu.game.tagline}</p>}
              </div>
            )}
            <div class="guest-colors">
              <ColorPicker room={p.guestMenu.room} me={p.me} />
            </div>
          </section>
        </div>
      )}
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
