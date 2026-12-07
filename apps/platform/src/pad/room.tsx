// Odadaki ortak parçalar: üst şerit, şerit uyarısı, bildirim, lobi, menü, oyuncular paneli.
import { useEffect, useState } from 'preact/hooks';
import type { LinkKind, NavKey, PlayerInfo } from '@pocketplay/protocol';
import { buzz, send, type RoomState, type Snap } from './session';
import { IconCheck, IconClose, IconCrown, IconLeft, IconRight, IconUsers } from './icons';

export const linkText = (k: LinkKind) => (k === 'p2p' ? 'P2P' : k === 'relay' ? 'Aktarım' : 'Bağlanıyor');

export function Avatar({ p, size = 'md' }: { p: Pick<PlayerInfo, 'name' | 'color'>; size?: 'sm' | 'md' }) {
  return (
    <span class={`avatar ${size}`} style={{ '--c': p.color }}>
      {p.name.slice(0, 1).toLocaleUpperCase('tr')}
    </span>
  );
}

export function LinkBadge({ k }: { k: LinkKind }) {
  return (
    <span class="badge" data-kind={k}>
      <i class="dot" />
      {linkText(k)}
    </span>
  );
}

export function TopBar({ me, link, onPlayers }: { me: PlayerInfo; link: LinkKind; onPlayers?: () => void }) {
  return (
    <header class="topbar">
      <span class="me">
        <Avatar p={me} />
        <span class="me-name">{me.name}</span>
        {me.admin && (
          <span class="crown" title="Yönetici">
            <IconCrown />
          </span>
        )}
      </span>
      <span class="topbar-right">
        {onPlayers && (
          <button type="button" class="btn ghost small" onClick={onPlayers} aria-label="Oyuncular">
            <IconUsers />
            <span>Oyuncular</span>
          </button>
        )}
        <LinkBadge k={link} />
      </span>
    </header>
  );
}

/** Bağlantı sorunu: mevcut ekranın üstünde sessiz şerit (oyun/iframe yerinde kalır). */
export function Banner({ s }: { s: Snap }) {
  const text =
    s.status === 'hostaway'
      ? 'Ana ekran bağlantısı koptu, bekleniyor…'
      : s.status === 'reconnecting' || (s.status === 'connecting' && s.room)
        ? 'Yeniden bağlanıyor…'
        : '';
  if (!text) return null;
  return (
    <div class="banner" role="status">
      <i class="dot" />
      {text}
    </div>
  );
}

export function Toast({ s }: { s: Snap }) {
  if (!s.notice) return null;
  return (
    <div class="toast" key={s.notice.id} role="status">
      {s.notice.text}
    </div>
  );
}

// ------------------------------------------------------------------ lobi

export function Lobby({ room, me }: { room: RoomState; me: PlayerInfo }) {
  const others = room.players.filter((p) => p.id !== me.id);
  return (
    <main class="stage lobby">
      <p class="hint">{room.starting ? 'Başlıyoruz!' : me.ready ? 'Diğerleri bekleniyor' : 'Hazır olunca dokun'}</p>
      <button
        type="button"
        class={`ready ${me.ready ? 'on' : ''}`}
        aria-pressed={me.ready}
        onClick={() => {
          buzz(20);
          send({ t: 'ready', v: !me.ready });
        }}
      >
        <span class="ready-label">{me.ready ? 'HAZIR' : 'HAZIRIM'}</span>
        <span class="ready-sub">{me.ready ? 'İptal için dokun' : 'Dokun'}</span>
      </button>
      {others.length > 0 && (
        <ul class="chips">
          {others.map((p) => (
            <li key={p.id} class={`chip ${p.ready ? 'ok' : ''} ${p.connected ? '' : 'off'}`} style={{ '--c': p.color }}>
              <i class="chip-dot" />
              <span class="chip-name">{p.name}</span>
              {p.ready && <IconCheck />}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

// ------------------------------------------------------------------ menü

const NAV: { k: NavKey; cls: string; label: string }[] = [
  { k: 'left', cls: 'nav-side', label: 'Önceki' },
  { k: 'ok', cls: 'nav-ok', label: 'Seç' },
  { k: 'right', cls: 'nav-side', label: 'Sonraki' },
];

export function Menu({ room, me }: { room: RoomState; me: PlayerInfo }) {
  const sel = room.menu?.games[room.menu.selected];
  const tag = sel ? (sel.kind === 'tool' ? 'Araç' : !sel.available ? 'Yakında' : '') : '';
  if (!me.admin) {
    const admin = room.players.find((p) => p.admin);
    return (
      <main class="stage menu watch">
        <p class="hint">
          <b>{admin?.name ?? 'Yönetici'}</b> oyun seçiyor, ekrana bak
        </p>
        {sel && <div class="sel-title">{sel.title}</div>}
      </main>
    );
  }
  return (
    <main class="stage menu">
      <div class="sel">
        <p class="hint">Oyunu sen seçiyorsun</p>
        <div class="sel-title">{sel?.title ?? ''}</div>
        {tag && <span class="tag">{tag}</span>}
      </div>
      <div class="navpad">
        {NAV.map((b) => (
          <button
            key={b.k}
            type="button"
            class={`navkey ${b.cls}`}
            aria-label={b.label}
            onPointerDown={(e) => {
              e.preventDefault();
              buzz(12);
              send({ t: 'nav', k: b.k });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') send({ t: 'nav', k: b.k });
            }}
          >
            {b.k === 'left' ? <IconLeft /> : b.k === 'right' ? <IconRight /> : 'SEÇ'}
          </button>
        ))}
      </div>
    </main>
  );
}

// ------------------------------------------------------------------ oyuncular paneli (yönetici)

export function PlayersSheet({ room, me, onClose }: { room: RoomState; me: PlayerInfo; onClose: () => void }) {
  const [armed, setArmed] = useState<string | null>(null);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  return (
    <div class="sheet-wrap" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <section class="sheet" role="dialog" aria-label="Oyuncular">
        <header class="sheet-head">
          <h2>Oyuncular</h2>
          <button type="button" class="btn ghost icon" onClick={onClose} aria-label="Kapat">
            <IconClose />
          </button>
        </header>
        <ul class="plist">
          {room.players.map((p) => (
            <li key={p.id} class={`prow ${p.connected ? '' : 'off'}`}>
              <Avatar p={p} />
              <span class="prow-main">
                <span class="prow-name">
                  {p.name}
                  {p.admin && (
                    <span class="crown">
                      <IconCrown />
                    </span>
                  )}
                </span>
                <span class="prow-link" data-kind={p.connected ? p.link : 'off'}>
                  <i class="dot" />
                  {p.connected ? linkText(p.link) : 'Koptu'}
                  {p.connected && p.rtt != null ? ` · ${Math.round(p.rtt)} ms` : ''}
                </span>
              </span>
              {p.id === me.id ? (
                <span class="prow-you">Sen</span>
              ) : (
                <button
                  type="button"
                  class={`btn danger small ${armed === p.id ? 'armed' : ''}`}
                  onClick={() => {
                    if (armed === p.id) {
                      setArmed(null);
                      buzz(20);
                      send({ t: 'kick', pid: p.id });
                    } else setArmed(p.id);
                  }}
                >
                  {armed === p.id ? 'Çıkar?' : 'Çıkar'}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
