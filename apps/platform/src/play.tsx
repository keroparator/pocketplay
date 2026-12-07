// Telefon (kumanda): PIN ya da QR ile odaya katılır, hazır verir, yöneticiyse menüyü ve
// oyuncuları yönetir, test modunu çalıştırır, oyunda oyunun kumanda sayfasını iframe'de açar.
import './pad.css';
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { goPin, rejoin, useSession, type Snap } from './pad/session';
import { MessageScreen, NameScreen, PinScreen } from './pad/join';
import { Banner, Lobby, Menu, PlayersSheet, Toast, TopBar } from './pad/room';
import { TestPad } from './pad/test';
import { ExitButton, GameFrame } from './pad/game';

function App() {
  const s = useSession();
  const phase = s.stage === 'live' ? (s.room?.phase ?? 'join') : s.stage;
  useEffect(() => {
    document.body.dataset.phase = phase;
  }, [phase]);

  return (
    <>
      <Screen s={s} />
      <Toast s={s} />
    </>
  );
}

function Screen({ s }: { s: Snap }) {
  if (s.stage === 'pin') return <PinScreen s={s} />;
  if (s.stage === 'name') return <NameScreen s={s} />;

  if (s.status === 'kicked') {
    return (
      <MessageScreen title="Odadan çıkarıldın" text="Yönetici seni odadan çıkardı.">
        <button type="button" class="btn primary big" onClick={rejoin}>
          Tekrar katıl
        </button>
        <button type="button" class="btn secondary big" onClick={() => goPin()}>
          Başka odaya katıl
        </button>
      </MessageScreen>
    );
  }
  if (s.status === 'closed') {
    return (
      <MessageScreen title="Oda kapandı" text="Ana ekran kapandı ya da bağlantı kurulamadı.">
        <button type="button" class="btn primary big" onClick={() => goPin()}>
          Başka odaya katıl
        </button>
        <button type="button" class="btn secondary big" onClick={rejoin}>
          Tekrar dene
        </button>
      </MessageScreen>
    );
  }

  const me = s.room?.players.find((p) => p.id === s.pid);
  if (!s.room || !me) {
    return (
      <MessageScreen
        title={s.status === 'reconnecting' ? 'Yeniden bağlanıyor…' : 'Bağlanıyor…'}
        text={`Oda ${s.code}`}
      >
        <Banner s={s} />
      </MessageScreen>
    );
  }
  return <Room s={s} />;
}

function Room({ s }: { s: Snap }) {
  const room = s.room!;
  const me = room.players.find((p) => p.id === s.pid)!;
  const [sheet, setSheet] = useState(false);
  const canManage = me.admin && (room.phase === 'lobby' || room.phase === 'menu');
  // Faz ya da yetki değişince panel kapanır (ekran altında değişmiş olur).
  useEffect(() => setSheet(false), [canManage, room.phase]);

  if (room.phase === 'game' && room.game) {
    return (
      <>
        <GameFrame key={room.game.id} url={room.game.controllerUrl} me={me} />
        {me.admin && <ExitButton />}
        <Banner s={s} />
      </>
    );
  }

  return (
    <div class="screen room" style={{ '--me': me.color }}>
      <TopBar me={me} link={s.link} onPlayers={canManage ? () => setSheet(true) : undefined} />
      <Banner s={s} />
      {room.phase === 'test' ? (
        <TestPad s={s} me={me} />
      ) : room.phase === 'menu' ? (
        <Menu room={room} me={me} />
      ) : (
        <Lobby room={room} me={me} />
      )}
      {sheet && canManage && <PlayersSheet room={room} me={me} onClose={() => setSheet(false)} />}
    </div>
  );
}

render(<App />, document.getElementById('app')!);
