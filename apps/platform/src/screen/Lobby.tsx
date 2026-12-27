// Giriş (lobi): solda QR + PIN, sağda 2x4 renkli oyuncu kartları (Konsept A atmosferiyle).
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
  else if (h.starting) status = 'Herkes hazır, başlıyoruz!';
  else status = `${ready}/${live.length} hazır · herkes hazır olunca menü açılır`;

  return (
    <div class="lobby">
      <div class="lobby-glow" aria-hidden="true" />

      <header class="lobby-top">
        <Logo />
        <div class="lobby-count">
          Oyuncular <b>{list.length}</b>/{MAX_PLAYERS}
        </div>
      </header>

      <main class="lobby-main">
        <section class="join">
          <div class="join-card">
            <QrPaper />
            <div class="pin-label">Oda kodu</div>
            <div class="pin">{h.code || '····'}</div>
            <p class="join-hint">
              veya <b>{h.joinHost}/play</b> adresine gir
            </p>
          </div>
        </section>

        <section class="roster">
          {list.length ? (
            <ul class={list.length <= 4 ? 'players grid-big' : 'players grid-full'}>
              {list.map((p) => (
                <li key={p.id} class={p.ready ? 'prow is-ready' : 'prow'} style={{ '--c': p.color }}>
                  <div class="prow-top">
                    <Avatar p={p} />
                    <div class="prow-id">
                      <span class="pname" data-fit>
                        {p.name}
                        {p.admin && <Crown />}
                      </span>
                      <LinkBadge p={p} />
                    </div>
                  </div>
                  <div class="prow-foot">
                    <span class="pready">{p.ready ? 'HAZIR' : 'Bekliyor'}</span>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div class="roster-empty">
              <p class="roster-empty-title">Telefonunla QR'ı okut</p>
              <ol>
                <li>Kamerayı QR'a tut ya da adrese girip kodu yaz</li>
                <li>Adını yaz, rengini seç</li>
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
