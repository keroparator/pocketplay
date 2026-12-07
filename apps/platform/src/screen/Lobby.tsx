// Giriş (lobi): solda QR + PIN, sağda katılan oyuncular.
import { MAX_PLAYERS } from '@pocketplay/protocol';
import { connected, ordered } from './host-state';
import { useHost } from './hooks';
import { Avatar, Crown, LinkBadge, Logo, QrPaper } from './ui';

export function Lobby() {
  const h = useHost();
  const list = ordered();
  const live = connected();
  const ready = live.filter((p) => p.ready).length;

  let status: string;
  if (!h.code) status = 'Oda açılıyor…';
  else if (!list.length) status = 'Oyuncular bekleniyor';
  else if (h.starting) status = 'Herkes hazır, başlıyoruz';
  else status = `${ready}/${live.length} hazır · herkes hazır olunca başlıyoruz`;

  return (
    <div class="lobby">
      <header class="lobby-top">
        <Logo />
      </header>

      <main class="lobby-main">
        <section class="join">
          <QrPaper />
          <div class="pin-label">Oda kodu</div>
          <div class="pin">{h.code || '····'}</div>
          <p class="join-hint">
            veya <b>{h.joinHost}/play</b> adresine gir, kodu yaz
          </p>
        </section>

        <section class="roster">
          <h2 class="roster-head">
            Oyuncular <span>{list.length}/{MAX_PLAYERS}</span>
          </h2>
          {list.length ? (
            <ul class={list.length <= 4 ? 'players big' : 'players'}>
              {list.map((p) => (
                <li key={p.id} class={p.ready ? 'prow is-ready' : 'prow'} style={{ '--c': p.color }}>
                  <Avatar p={p} />
                  <span class="pname">{p.name}</span>
                  {p.admin && <Crown />}
                  <span class="prow-end">
                    <LinkBadge p={p} />
                    <span class="pready">{p.ready ? 'HAZIR' : 'Bekliyor'}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div class="roster-empty">
              <p class="roster-empty-title">Telefonunla QR'ı okut</p>
              <ol>
                <li>Kamerayı QR'a tut ya da adrese girip kodu yaz</li>
                <li>Adını yaz, katıl</li>
                <li>Herkes HAZIR deyince oyun menüsü açılır</li>
              </ol>
              <p class="roster-empty-note">
                İlk katılan yönetici olur <Crown />
              </p>
            </div>
          )}
        </section>
      </main>

      <footer class={h.starting ? 'status go' : 'status'}>{status}</footer>
    </div>
  );
}
