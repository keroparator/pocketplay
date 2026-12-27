// Ana ekran (TV/laptop): oda açar, lobi → menü → oyun / bağlantı testi.
import './screen.css';
import { render } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { NavKey } from '@pocketplay/protocol';
import { onFirstGesture } from '@pocketplay/sdk/audio';
import { autoFit } from '@pocketplay/sdk/fit';
import { audioGesture, connected, host, nav, startHost } from './screen/host-state';
import { useHost } from './screen/hooks';
import { Lobby } from './screen/Lobby';
import { Menu } from './screen/Menu';
import { SettingsView } from './screen/SettingsView';
import { TestView } from './screen/TestView';
import { NetBar, SoundHint, Toast } from './screen/ui';
import { startSound } from './screen/sound';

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

/** Yönetici sistem tuşuna bastı: oyun duraklar, seçim telefonda (Devam / Menüye dön). */
function PauseOverlay() {
  const admin = connected().find((p) => p.admin);
  return (
    <div class="pause" role="status">
      <div class="pause-box">
        <h2>Duraklatıldı</h2>
        <p>
          <b>{admin?.name ?? 'Yönetici'}</b> telefonundan devam ettirir ya da menüye döner
        </p>
      </div>
    </div>
  );
}

function App() {
  const h = useHost();
  useEffect(() => {
    document.body.dataset.phase = h.phase;
    document.body.dataset.quality = h.settings.quality;
  }, [h.phase, h.settings.quality]);
  return (
    <>
      {h.phase === 'lobby' && <Lobby />}
      {h.phase === 'menu' && <Menu />}
      {h.phase === 'test' && <TestView />}
      {h.phase === 'settings' && <SettingsView />}
      {h.phase === 'game' && <GameLayer />}
      {h.phase === 'game' && h.paused && <PauseOverlay />}
      <NetBar />
      <SoundHint />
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
const KEYS: Record<string, NavKey> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
  Enter: 'ok',
  Escape: 'back',
};
window.addEventListener('keydown', (e) => {
  const k = KEYS[e.key];
  if (k && host.phase !== 'lobby') nav(k);
});

// Tarayıcı ilk etkileşime kadar ses çalmaz; oda tıklamasız açıldığı için ana ekranda bir kez
// tıklamak/tuşa basmak yeter (oyun çerçevesine düşen tıklamayı SDK bildirir).
onFirstGesture(audioGesture);

startHost();
startSound();
autoFit();
render(<App />, document.getElementById('app')!);
