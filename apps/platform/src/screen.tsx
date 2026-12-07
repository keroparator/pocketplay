// Ana ekran (TV/laptop): oda açar, lobi → menü → oyun / bağlantı testi.
import './screen.css';
import { render } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { NavKey } from '@pocketplay/protocol';
import { host, nav, startHost } from './screen/host-state';
import { useHost } from './screen/hooks';
import { Lobby } from './screen/Lobby';
import { Menu } from './screen/Menu';
import { TestView } from './screen/TestView';
import { NetBar, Toast } from './screen/ui';

/** Oyun iframe'i tam ekran; GameFrame'in hazırladığı öğeyi yerleştirir. */
function GameLayer() {
  const h = useHost();
  const box = useRef<HTMLDivElement>(null);
  const frame = h.frame;
  useEffect(() => {
    if (!frame || !box.current) return;
    box.current.replaceChildren(frame.el);
    frame.el.focus();
  }, [frame]);
  return <div class="game" ref={box} />;
}

function App() {
  const h = useHost();
  useEffect(() => {
    document.body.dataset.phase = h.phase;
  }, [h.phase]);
  return (
    <>
      {h.phase === 'lobby' && <Lobby />}
      {h.phase === 'menu' && <Menu />}
      {h.phase === 'test' && <TestView />}
      {h.phase === 'game' && <GameLayer />}
      <NetBar />
      <Toast />
    </>
  );
}

// Ekran kararmasın. Desteklenmezse sessizce geç; sekme geri gelince yeniden iste.
async function keepAwake() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    await navigator.wakeLock.request('screen');
  } catch {
    /* izin yok / desteklenmiyor */
  }
}
document.addEventListener('visibilitychange', () => void keepAwake());
void keepAwake();

// Klavye ile menü (geliştirme ve kumandasız kullanım).
const KEYS: Record<string, NavKey> = { ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Escape: 'back' };
window.addEventListener('keydown', (e) => {
  const k = KEYS[e.key];
  if (k && host.phase !== 'lobby') nav(k);
});

startHost();
render(<App />, document.getElementById('app')!);
