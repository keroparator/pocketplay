// Oyun fazı: oyunun kumanda sayfası tam ekran iframe'de; yöneticiye köşede çıkış tuşu.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { BridgeFromControllerGame, BridgeToControllerGame, PlayerInfo } from '@pocketplay/protocol';
import { buzz, send, setGameSink } from './session';
import { IconClose } from './icons';

export function GameFrame({ url, me }: { url: string; me: PlayerInfo }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const meRef = useRef(me);
  meRef.current = me;

  useEffect(() => {
    const post = (m: BridgeToControllerGame) => ref.current?.contentWindow?.postMessage(m, '*');
    const onMsg = (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      const m = e.data as BridgeFromControllerGame;
      if (!m || typeof m !== 'object') return;
      if (m.pp === 'ready') {
        const p = meRef.current;
        post({ pp: 'init', me: { id: p.id, name: p.name, color: p.color, admin: p.admin } });
      } else if (m.pp === 'input') send({ t: 'gi', d: m.d }, true);
      else if (m.pp === 'send') send({ t: 'g', d: m.d });
      else if (m.pp === 'buzz') buzz(m.p);
    };
    window.addEventListener('message', onMsg);
    setGameSink((d) => post({ pp: 'msg', d }));
    return () => {
      window.removeEventListener('message', onMsg);
      setGameSink(null);
    };
  }, []);

  return <iframe ref={ref} class="game-frame" src={url} />;
}

export function ExitButton() {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 2500);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button
      type="button"
      class={`exit ${armed ? 'armed' : ''}`}
      aria-label={armed ? 'Menüye dönmeyi onayla' : 'Oyundan çık'}
      onClick={() => {
        if (armed) {
          setArmed(false);
          send({ t: 'nav', k: 'back' });
        } else {
          buzz(12);
          setArmed(true);
        }
      }}
    >
      <span class="exit-face">{armed ? 'Menüye dön?' : <IconClose />}</span>
    </button>
  );
}
