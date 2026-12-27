// Oyun menüsü (Konsept A — sinematik konsol): tam ekran hero sahnesi, yüzen üst bar
// (oyuncular + QR/oda kodu + bağlantı testi + ayarlar), tam genişlik 16:9 oyun rafı ve tuş rehberi.
import { useEffect, useRef } from 'preact/hooks';
import { MAX_PLAYERS } from '@pocketplay/protocol';
import { GAME_ART, GAMES } from '../catalog';
import { activateTop, closeOverlay, connected, ordered, pickGame, TOP_ITEMS, type TopItem } from './host-state';
import { useHost } from './hooks';
import { Avatar, Crown, IconGear, IconQr, IconWifi, KeyHints, LinkBadge, Logo, QrPaper, type KeyHintItem } from './ui';

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const MAX_TOP_AVATARS = 5;

function FallbackArt({ id, accent }: { id: string; accent: string }) {
  return <div class="art-fallback" style={{ color: accent }} dangerouslySetInnerHTML={{ __html: GAME_ART[id] ?? '' }} />;
}

export function Menu() {
  const h = useHost();
  const g = GAMES[h.selected];
  const players = ordered();
  const admin = connected().find((p) => p.admin);
  const shelf = useRef<HTMLDivElement>(null);
  const inTop = h.menuZone === 'topbar';
  const topSel = (item: TopItem) => inTop && TOP_ITEMS[h.topIndex] === item;

  // Seçili kutu görünür alana (ortaya) kaysın.
  useEffect(() => {
    const el = shelf.current?.children[h.selected] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }, [h.selected]);

  const visiblePlayers = players.slice(0, MAX_TOP_AVATARS);
  const overflow = Math.max(0, players.length - MAX_TOP_AVATARS);

  const hints: KeyHintItem[] = h.overlay
    ? [{ glyph: 'b', label: 'Kapat' }]
    : inTop
      ? [
          { glyph: 'lr', label: 'Gez' },
          { glyph: 'a', label: 'Aç' },
          { glyph: 'down', label: 'Oyunlar' },
        ]
      : [
          { glyph: 'dpad', label: 'Gez' },
          { glyph: 'a', label: g.available ? 'Başlat' : 'Bilgi' },
          { glyph: 'up', label: 'Üst Menü' },
        ];

  return (
    <div class="menu" style={{ '--game-accent': g.accent }}>
      {/* Tam ekran sinematik kapak arka planı + okunurluk gradyan maskesi */}
      <div class="hero-bg" aria-hidden="true">
        {g.cover && <img key={g.id} class="hero-bg-img" src={g.cover} alt="" />}
        <div class="hero-bg-tint" />
        <div class="hero-bg-scrim" />
      </div>

      <div class="menu-shell">
        {/* Yüzen üst bar: logo + oyuncular + QR/PIN + bağlantı testi + ayarlar */}
        <header class="topbar" aria-label="Üst menü">
          <Logo small />

          <div class="topbar-right">
            <button
              type="button"
              class={`top-item top-players${topSel('players') ? ' sel' : ''}`}
              data-top="players"
              aria-label={`Oyuncular (${players.length}/${MAX_PLAYERS})`}
              onClick={() => activateTop('players')}
            >
              {visiblePlayers.map((p) => (
                <span key={p.id} class={`top-av${p.connected ? '' : ' off'}`} data-player={p.name}>
                  {p.admin && <Crown />}
                  <Avatar p={p} />
                </span>
              ))}
              {overflow > 0 && <span class="top-more">+{overflow}</span>}
            </button>

            <span class="top-sep" aria-hidden="true" />

            <button
              type="button"
              class={`top-item top-qr${topSel('qr') ? ' sel' : ''}`}
              data-top="qr"
              aria-label={`Oda kodu ${h.code}, QR kodunu büyüt`}
              onClick={() => activateTop('qr')}
            >
              <IconQr />
              <span class="top-code">{h.code || '····'}</span>
            </button>

            <button
              type="button"
              class={`top-item top-icon${topSel('test') ? ' sel' : ''}`}
              data-top="test"
              aria-label="Bağlantı testi"
              title="Bağlantı testi"
              onClick={() => activateTop('test')}
            >
              <IconWifi />
            </button>

            <button
              type="button"
              class={`top-item top-icon${topSel('settings') ? ' sel' : ''}`}
              data-top="settings"
              aria-label="Ayarlar"
              title="Ayarlar"
              onClick={() => activateTop('settings')}
            >
              <IconGear />
            </button>
          </div>
        </header>

        {/* Sol-orta Hero sahnesi */}
        <section class="hero">
          <div class="hero-text">
            <h1>{g.title}</h1>
            <p class="hero-tagline">{g.tagline}</p>
            <div class="hero-meta">
              {g.players && <span class="tag">{g.players}</span>}
              {g.badges?.map((b) => (
                <span key={b} class="tag">
                  {b}
                </span>
              ))}
              {!g.available && <span class="tag soon">Yakında</span>}
            </div>
            <div class="hero-actions">
              {g.available ? (
                <button type="button" class={`hero-cta${inTop ? ' dim' : ''}`} onClick={() => pickGame(h.selected, true)}>
                  <kbd class="cta-glyph">A</kbd>
                  <span>Oyna</span>
                </button>
              ) : (
                <span class="hero-cta soon">Yakında geliyor</span>
              )}
            </div>
          </div>
        </section>

        {/* Tam genişlik 16:9 oyun kartı rafı */}
        <div class="shelf" ref={shelf}>
          {GAMES.map((x, i) => {
            const isSel = i === h.selected;
            return (
              <article
                key={x.id}
                class={`tile${isSel ? ' sel' : ''}${isSel && inTop ? ' dim' : ''}${x.available ? '' : ' soon'}`}
                style={{ '--card-accent': x.accent }}
                onClick={() => pickGame(i, isSel)}
              >
                <div class="tile-media">
                  {x.cover ? (
                    <img src={x.cover} alt="" loading={Math.abs(i - h.selected) <= 1 ? 'eager' : 'lazy'} />
                  ) : (
                    <FallbackArt id={x.id} accent={x.accent} />
                  )}
                  <div class="tile-scrim" />
                  {!x.available && <span class="tile-soon">Yakında</span>}
                  <h3>{x.title}</h3>
                </div>
              </article>
            );
          })}
        </div>

        <KeyHints
          items={hints}
          right={
            admin ? (
              <span class="status-admin">
                <Crown /> <b>{admin.name}</b> seçiyor
              </span>
            ) : (
              <span class="status-admin">Yönetici bekleniyor</span>
            )
          }
        />
      </div>

      {/* Üst bardan açılan konsol panelleri (QR büyütme / Oyuncular detayı) */}
      {h.overlay === 'qr' && (
        <div class="modal-wrap" role="dialog" aria-label="Odaya katıl" onClick={closeOverlay}>
          <div class="modal-card qr-modal" onClick={(e) => e.stopPropagation()}>
            <QrPaper />
            <div class="qr-modal-info">
              <span class="pin-label">Oda kodu</span>
              <div class="pin">{h.code || '····'}</div>
              <p class="join-hint">
                veya <b>{h.joinHost}/play</b> adresine gir, kodu yaz
              </p>
              <span class="modal-hint">
                <kbd class="kglyph b">B</kbd> ile kapat
              </span>
            </div>
          </div>
        </div>
      )}

      {h.overlay === 'players' && (
        <div class="modal-wrap" role="dialog" aria-label="Odadaki oyuncular" onClick={closeOverlay}>
          <div class="modal-card players-modal" onClick={(e) => e.stopPropagation()}>
            <header class="modal-head">
              <h2>
                Oyuncular <span>{players.length}/{MAX_PLAYERS}</span>
              </h2>
              <span class="modal-hint">
                <kbd class="kglyph b">B</kbd> Kapat
              </span>
            </header>
            <ul class="modal-players">
              {players.map((p) => (
                <li key={p.id} class={`prow${p.connected ? '' : ' off'}`} data-player={p.name} style={{ '--c': p.color }}>
                  <Avatar p={p} />
                  <span class="pname" data-fit>{p.name}</span>
                  {p.admin && <Crown />}
                  <span class="prow-end">
                    <LinkBadge p={p} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
