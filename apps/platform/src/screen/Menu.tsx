// Oyun menüsü (konsol tarzı): solda seçili oyun + yatay oyun rafı, sağda katılım ve oyuncular.
import { useEffect, useRef } from 'preact/hooks';
import { GAME_ART, GAMES } from '../catalog';
import { connected, ordered } from './host-state';
import { useHost } from './hooks';
import { Avatar, Crown, Logo, QrPaper } from './ui';

const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function Art({ id, accent }: { id: string; accent: string }) {
  return <div class="art" style={{ color: accent }} dangerouslySetInnerHTML={{ __html: GAME_ART[id] ?? '' }} />;
}

export function Menu() {
  const h = useHost();
  const g = GAMES[h.selected];
  const admin = connected().find((p) => p.admin);
  const shelf = useRef<HTMLDivElement>(null);

  // Seçili kutu görünür alana (ortaya) kaysın.
  useEffect(() => {
    const el = shelf.current?.children[h.selected] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }, [h.selected]);

  const meta = g.players ?? (g.kind === 'tool' ? 'Tüm oyuncular' : '');

  return (
    <div class="menu">
      <main class="menu-main">
        <Logo small />

        <section class="hero">
          <div class="hero-text">
            <h1>{g.title}</h1>
            <p class="hero-tagline">{g.tagline}</p>
            <div class="hero-meta">
              {meta && <span class="tag">{meta}</span>}
              {g.kind === 'tool' && <span class="tag">Araç</span>}
              {!g.available && <span class="tag soon">Yakında</span>}
            </div>
          </div>
          <Art id={g.id} accent={g.accent} />
        </section>

        <div class="shelf" ref={shelf}>
          {GAMES.map((x, i) => (
            <article key={x.id} class={`tile${i === h.selected ? ' sel' : ''}${x.available ? '' : ' soon'}`}>
              <Art id={x.id} accent={x.accent} />
              <h3>{x.title}</h3>
            </article>
          ))}
        </div>

        <footer class="status">
          {admin ? (
            <>
              <Crown /> <b>{admin.name}</b> seçiyor · telefonundaki ◀ ▶ ve SEÇ ile
            </>
          ) : (
            'Yönetici bekleniyor'
          )}
        </footer>
      </main>

      <aside class="side">
        <div class="side-join">
          <QrPaper mini />
          <div class="side-join-text">
            <span class="pin-label">Katıl</span>
            <span class="pin small">{h.code}</span>
            <span class="side-url">{h.joinHost}/play</span>
          </div>
        </div>
        <ul class="side-players">
          {ordered().map((p) => (
            <li key={p.id} class={p.connected ? '' : 'off'}>
              <Avatar p={p} />
              <span class="pname">{p.name}</span>
              {p.admin && <Crown />}
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
