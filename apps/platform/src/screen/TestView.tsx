// Bağlantı testi: oyuncu başına canlı ping, grafik, jitter, cihaz bilgisi ve dokunma halkaları.
import type { DeviceInfo } from '@pocketplay/protocol';
import { connected, type Player } from './host-state';
import { useHost, useLive } from './hooks';
import { Avatar, Crown, Logo, linkName } from './ui';

const level = (ms: number | null | undefined) =>
  ms == null ? 'none' : ms < 60 ? 'ok' : ms < 150 ? 'warn' : 'danger';

function jitter(s: number[]): number | null {
  if (s.length < 2) return null;
  let sum = 0;
  for (let i = 1; i < s.length; i++) sum += Math.abs(s[i] - s[i - 1]);
  return Math.round(sum / (s.length - 1));
}

/** Kısa tarayıcı/sistem adı (ör. "Chrome · Android"). */
function shortUa(ua: string): string {
  const os = /iPhone|iPad|iPod/.test(ua)
    ? 'iOS'
    : /Android/.test(ua)
      ? 'Android'
      : /Windows/.test(ua)
        ? 'Windows'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';
  const safari = /Safari/.test(ua) ? ua.match(/Version\/(\d+)/) : null;
  const m: [string, string] | null = (() => {
    const x = ua.match(/(SamsungBrowser|EdgA?|OPR|Firefox|FxiOS|CriOS)\/(\d+)/) ?? ua.match(/(Chrome)\/(\d+)/);
    if (x) return [x[1], x[2]];
    return safari ? ['Safari', safari[1]] : null;
  })();
  const names: Record<string, string> = {
    SamsungBrowser: 'Samsung',
    Edg: 'Edge',
    EdgA: 'Edge',
    OPR: 'Opera',
    FxiOS: 'Firefox',
    CriOS: 'Chrome',
  };
  const br = m ? `${names[m[0]] ?? m[0]} ${m[1]}` : 'Tarayıcı';
  return os ? `${br} · ${os}` : br;
}

function DeviceLines({ d }: { d: DeviceInfo | null }) {
  if (!d) return <p class="tdev">Cihaz bilgisi bekleniyor…</p>;
  const dpr = Math.round(d.dpr * 100) / 100;
  return (
    <>
      <p class="tdev">
        {Math.round(d.w)}×{Math.round(d.h)} @{dpr} · {shortUa(d.ua)}
      </p>
      <p class="tdev">
        {d.touch ? 'Dokunmatik' : 'Dokunmatik yok'} · {d.vibrate ? 'titreşim var' : 'titreşim yok'}
      </p>
    </>
  );
}

function Spark({ s }: { s: number[] }) {
  if (s.length < 2) return <svg class="spark" />;
  const max = Math.max(100, ...s);
  const step = 100 / (s.length - 1);
  const pts = s.map((v, i) => `${(i * step).toFixed(1)},${(40 - (v / max) * 38).toFixed(1)}`).join(' ');
  return (
    <svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none" data-level={level(s[s.length - 1])}>
      <polyline points={pts} />
    </svg>
  );
}

function Tile({ p }: { p: Player }) {
  const l = useLive(p.id);
  const ms = p.connected ? p.rtt : null;
  const j = jitter(l.samples);
  const kind = p.connected ? p.link : 'lost';
  return (
    <article class={p.connected ? 'ttile' : 'ttile off'} style={{ '--c': p.color }}>
      <header class="ttile-head">
        <Avatar p={p} />
        <span class="pname" data-fit>{p.name}</span>
        {p.admin && <Crown />}
      </header>
      <div class="tping" data-level={level(ms)}>
        <span class="tping-num">{ms ?? '—'}</span>
        <span class="tping-unit">ms</span>
        <span class="badge-link" data-kind={kind}>
          <i />
          {p.connected ? linkName(p.link) : 'koptu'}
        </span>
      </div>
      <Spark s={l.samples} />
      <p class="tstat">Jitter {j == null ? '—' : `${j} ms`}</p>
      <DeviceLines d={l.dev} />
      {l.taps.map((t) => (
        <span key={t.id} class="ring" style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }} />
      ))}
    </article>
  );
}

const colsFor = (n: number) => (n <= 2 ? Math.max(1, n) : n <= 4 ? 2 : n <= 6 ? 3 : 4);

export function TestView() {
  const h = useHost();
  // Kopmuş oyuncular da (60 sn) soluk görünsün.
  const list = [...h.players.values()].sort((a, b) => a.joinedAt - b.joinedAt);
  const admin = connected().find((p) => p.admin);
  return (
    <div class="test">
      <header class="test-head">
        <div>
          <h1>Bağlantı testi</h1>
          <p>Telefonundan dokun, titreşimi dene; gecikme canlı</p>
        </div>
        <Logo small />
      </header>
      <main class="test-grid" style={{ '--cols': colsFor(list.length) }}>
        {list.map((p) => (
          <Tile key={p.id} p={p} />
        ))}
      </main>
      <footer class="status">
        {admin ? (
          <>
            <Crown /> <b>{admin.name}</b> telefonundaki “Teste son ver” ile menüye döner
          </>
        ) : (
          'Yönetici bekleniyor'
        )}
      </footer>
    </div>
  );
}
