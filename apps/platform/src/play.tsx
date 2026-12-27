// Telefon (kumanda): PIN ya da QR ile odaya katılır, hazır verir; menüde ve oyunda ortak
// kumandayı gösterir (yönetici menüyü onunla gezer), test modunu çalıştırır.
// Önizleme (ağsız): play.html?demo=race | stick | menu  (ek: &admin=0, &paused=1, &dpad=dpad|lr; race varsayılanı lr)
// Kart eli: play.html?demo=hand  (ek: &n=4, &turn=0, &paused=1, &reject=1 atılan kart geri döner)
import './pad.css';
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { MAX_PLAYERS, PAD_KEYS, PLAYER_COLORS, type PlayerInfo } from '@pocketplay/protocol';
import { goPin, rejoin, send, useSession, type RoomState, type Snap } from './pad/session';
import { MessageScreen, NameScreen, PinScreen } from './pad/join';
import { Banner, ColorSheet, Lobby, PlayersSheet, Toast, TopBar } from './pad/room';
import { TestPad } from './pad/test';
import { PadScreen, type PadLook } from './pad/gamepad';
import { MenuNav, PadWire } from './pad/pad-link';
import { HandDemo, HandScreen } from './pad/hand';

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
  if (s.status === 'full') {
    return (
      <MessageScreen title="Oda dolu" text={`Bir odada en fazla ${MAX_PLAYERS} kişi oynar. Yer açılınca tekrar dene.`}>
        <button type="button" class="btn primary big" onClick={rejoin}>
          Tekrar dene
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
  const [sheet, setSheet] = useState<'players' | 'color' | null>(null);
  const canManage = me.admin && (room.phase === 'lobby' || room.phase === 'menu');
  // Renk lobide (ekranda seçici) ve menüde (adına dokununca panel) değişir; oyunda değişmez.
  const canColor = room.phase === 'menu';
  // Faz ya da yetki değişince panel kapanır (ekran altında değişmiş olur).
  useEffect(() => setSheet(null), [canManage, room.phase]);

  if (room.phase === 'menu' || room.phase === 'settings' || (room.phase === 'game' && room.game)) {
    return (
      <>
        <LivePad
          s={s}
          room={room}
          me={me}
          onPlayers={canManage ? () => setSheet('players') : undefined}
          onMe={canColor ? () => setSheet('color') : undefined}
        />
        <Banner s={s} />
        {sheet === 'players' && canManage && <PlayersSheet room={room} me={me} onClose={() => setSheet(null)} />}
        {sheet === 'color' && canColor && <ColorSheet room={room} me={me} onClose={() => setSheet(null)} />}
      </>
    );
  }

  return (
    <div class="screen room" style={{ '--me': me.color }}>
      <TopBar me={me} link={s.link} onPlayers={canManage ? () => setSheet('players') : undefined} />
      <Banner s={s} />
      {room.phase === 'test' ? <TestPad s={s} me={me} /> : <Lobby room={room} me={me} />}
      {sheet === 'players' && canManage && <PlayersSheet room={room} me={me} onClose={() => setSheet(null)} />}
    </div>
  );
}

/** Menü, ayarlar ve oyun fazı: ortak kumanda. Menüde/ayarlarda yön/A/B gezinmeye, oyunda pad paketine dönüşür. */
function LivePad({
  s,
  room,
  me,
  onPlayers,
  onMe,
}: {
  s: Snap;
  room: RoomState;
  me: PlayerInfo;
  onPlayers?: () => void;
  onMe?: () => void;
}) {
  const game = room.phase === 'game';
  const out = useRef<PadWire | MenuNav | null>(null);
  useEffect(() => {
    const o = game ? new PadWire(send) : me.admin ? new MenuNav(send) : null;
    out.current = o;
    return () => o?.stop();
  }, [game, me.admin]);

  const admin = room.players.find((p) => p.admin);
  const sel = room.menu?.games[room.menu.selected];
  // Oyunda kumanda hep açık, sol tarafını oyun seçer; menüde yalnız yöneticininki.
  const look: PadLook = { on: game || me.admin, layout: room.pad ?? 'dpad' };
  const caption = game
    ? undefined
    : room.phase === 'settings'
      ? me.admin
        ? 'Ayarlar'
        : `${admin?.name ?? 'Yönetici'} ayarlarda`
      : me.admin
        ? sel?.title
        : `${admin?.name ?? 'Yönetici'} seçiyor`;
  const guestMenu =
    !game && !me.admin
      ? {
          room,
          adminName: admin?.name ?? 'Yönetici',
          inSettings: room.phase === 'settings',
          game: sel,
        }
      : undefined;
  return (
    <PadScreen
      me={me}
      link={s.link}
      look={look}
      caption={caption}
      captionAccent={!game && me.admin && room.phase === 'menu' ? sel?.accent : undefined}
      guestMenu={guestMenu}
      sys={game ? (me.admin ? 'on' : 'off') : 'none'}
      paused={game && !!room.paused}
      adminName={admin?.name}
      onPad={(bits, down, stick) => out.current?.set(bits, down, stick)}
      onSys={(a) => send({ t: 'sys', a })}
      onPlayers={onPlayers}
      onMe={onMe}
      // El ekranı açılınca Gamepad sökülür ve basılı tuşları bırakır (takılı basış kalmaz).
      body={game && s.hand ? <HandScreen hand={s.hand} paused={!!room.paused} onPlay={(card) => send({ t: 'play', card })} /> : undefined}
    />
  );
}

/** Ağsız önizleme: kumandanın görünüşü ve dokunma alanları (bkz. dosya başı). */
function PadDemo({ q }: { q: URLSearchParams }) {
  const race = q.get('demo') !== 'menu';
  const [admin] = useState(q.get('admin') !== '0');
  const [paused, setPaused] = useState(q.get('paused') === '1');
  const [log, setLog] = useState('');
  const me: PlayerInfo = {
    id: 'demo',
    name: 'Önizleme',
    color: PLAYER_COLORS[Number(q.get('color') ?? 0) % PLAYER_COLORS.length],
    ready: true,
    admin,
    connected: true,
    link: 'p2p',
    rtt: 12,
  };
  // Yarış önizlemesi Roket Ralli'nin düzeniyle (← / →), demo=stick joystick'le; menü hep D-pad.
  const layout = !race || q.get('dpad') === 'dpad' ? 'dpad' : q.get('demo') === 'stick' ? 'stick' : 'lr';
  const look: PadLook = { on: race || admin, layout };
  useEffect(() => {
    document.body.dataset.phase = race ? 'game' : 'menu';
  }, []);
  return (
    <PadScreen
      me={me}
      link="p2p"
      look={look}
      caption={log || (race ? undefined : 'Roket Ralli')}
      sys={race ? (admin ? 'on' : 'off') : 'none'}
      paused={paused}
      onPad={(bits, down, stick) => {
        const keys = (b: number) => PAD_KEYS.filter((_, i) => b & (1 << i)).join('+') || '—';
        const line = `${stick ? `joystick ${stick} · ` : ''}${keys(bits)} · basış ${keys(down)}`;
        setLog(line);
        (window as unknown as { __pad: unknown }).__pad = { bits, down, stick, line };
      }}
      onSys={(a) => setPaused(a === 'open')}
    />
  );
}

const params = new URLSearchParams(location.search);
const demo = params.get('demo') === 'hand' ? <HandDemo q={params} /> : <PadDemo q={params} />;
render(params.has('demo') ? demo : <App />, document.getElementById('app')!);
