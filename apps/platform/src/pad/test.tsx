// Bağlantı testi (state.phase === 'test'): canlı ping, titreşim, dokunma alanı.
import { useRef, useState } from 'preact/hooks';
import type { PlayerInfo } from '@pocketplay/protocol';
import { buzz, canVibrate, send, type Snap } from './session';
import { linkText } from './room';

interface Ripple {
  id: number;
  x: number;
  y: number;
}

const pingLevel = (ms: number) => (ms < 60 ? 'ok' : ms < 150 ? 'warn' : 'danger');

export function TestPad({ s, me }: { s: Snap; me: PlayerInfo }) {
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const seq = useRef(0);

  const onTap = (e: PointerEvent) => {
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const x = Math.min(1, Math.max(0, px / r.width));
    const y = Math.min(1, Math.max(0, py / r.height));
    send({ t: 'tap', x, y }, true);
    const id = ++seq.current;
    setRipples((list) => [...list.slice(-11), { id, x: px, y: py }]);
    setTimeout(() => setRipples((list) => list.filter((q) => q.id !== id)), 650);
  };

  const ms = s.rtt ? Math.round(s.rtt.ms) : null;
  return (
    <main class="stage test">
      <div class="test-side">
        <section class="ping" data-level={ms == null ? 'none' : pingLevel(ms)}>
          <span class="ping-value">
            {ms ?? '—'}
            <small>ms</small>
          </span>
          <span class="ping-link">{linkText(s.rtt?.link ?? s.link)}</span>
        </section>
        <div class="test-actions">
          {canVibrate ? (
            <button type="button" class="btn secondary" onClick={() => buzz([200, 100, 200])}>
              Titreşimi dene
            </button>
          ) : (
            <p class="hint small">Bu cihaz titreşimi desteklemiyor</p>
          )}
          {me.admin && (
            <>
              <button type="button" class="btn secondary" onClick={() => send({ t: 'buzzall' })}>
                Herkesi titret
              </button>
              <button type="button" class="btn primary" onClick={() => send({ t: 'nav', k: 'back' })}>
                Teste son ver
              </button>
            </>
          )}
        </div>
      </div>
      <div class="tap-area" onPointerDown={onTap}>
        <span class="tap-hint">Buraya dokun</span>
        {ripples.map((q) => (
          <i key={q.id} class="ripple" style={{ left: `${q.x}px`, top: `${q.y}px` }} />
        ))}
      </div>
    </main>
  );
}
