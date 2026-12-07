// Önizleme modu: kumanda iframe dışında açılınca sahte ekran durumu üretir.
// Adres: controller.html?demo=race|select|countdown|results|wait
//   ek: &admin=0 (yönetici değil), &item=rocket|shield|turbo|none, &active=shield|turbo,
//       &respawn=1, &fin=2, &place=2&n=6&lap=3
// Klavye: ←/→ (A/D) direksiyon, ↓ (S) fren, Boşluk/E/Enter eşya · BAŞLAT · tekrar, Q menü.
//   Olay deneme: H isabet, G kutu, L iniş, T son tur, F bitiş, 1–5 faz değiştir.
import type { ItemKind, PadInput, PadMsg, PadState, RacePhase, ScreenMsg, TrackInfo } from '../protocol';

const TRACKS: TrackInfo[] = [
  { id: 'forest', title: 'Çam Ormanı', sub: 'Tepeler, dar virajlar ve dere atlaması' },
  { id: 'canyon', title: 'Kızıl Kanyon', sub: 'Uzun düzlükler, uçurum kenarı ve büyük rampa' },
  { id: 'port', title: 'Liman Gecesi', sub: 'Konteynerler arasında keskin dönüşler' },
];
const ITEMS: ItemKind[] = ['rocket', 'shield', 'turbo'];
const PHASES: (RacePhase | 'wait')[] = ['wait', 'select', 'countdown', 'race', 'results'];

export function startDemo(
  q: URLSearchParams,
  deliver: (m: ScreenMsg) => void,
  log: (line: string) => void,
) {
  const num = (k: string, d: number) => (q.has(k) ? Number(q.get(k)) : d);
  const itemQ = q.get('item');
  const st: PadState = {
    phase: 'race',
    admin: q.get('admin') !== '0',
    tracks: TRACKS,
    sel: 0,
    count: 3,
    place: num('place', 2),
    n: num('n', 6),
    lap: num('lap', 2),
    laps: 3,
    item: itemQ === 'none' ? null : ((itemQ as ItemKind) ?? 'rocket'),
    active: (q.get('active') as ItemKind) ?? null,
    respawn: q.get('respawn') === '1',
    fin: q.has('fin') ? num('fin', 1) : undefined,
  };
  let wait = false;
  let countTimer = 0;
  let activeTimer = 0;

  const push = (extra: ScreenMsg = {}) => deliver(wait ? extra : { st: { ...st }, ...extra });

  function setPhase(p: RacePhase | 'wait') {
    clearInterval(countTimer);
    wait = p === 'wait';
    if (p === 'wait') return;
    st.phase = p;
    if (p === 'countdown') {
      st.count = 3;
      countTimer = window.setInterval(() => {
        st.count = (st.count ?? 1) - 1;
        if (st.count <= 0) {
          clearInterval(countTimer);
          st.phase = 'race';
        }
        push();
      }, 1000);
    }
    if (p === 'results') st.fin = st.fin ?? st.place;
    if (p === 'select' || p === 'countdown') {
      st.fin = undefined;
      st.lap = 1;
    }
  }

  const mode = (q.get('demo') || 'race') as RacePhase | 'wait';
  // Sabit önizleme için geri sayım kendiliğinden ilerlemesin (&run=1 ile ilerler).
  if (mode === 'countdown' && q.get('run') !== '1') {
    wait = false;
    st.phase = 'countdown';
    st.count = num('count', 3);
  } else setPhase(PHASES.includes(mode) ? mode : 'race');

  let lastLine = '';
  const show = (line: string) => {
    lastLine = line;
    log(line);
  };
  // Test için dışarıdan görülebilsin.
  const sent: unknown[] = [];
  (window as unknown as { __pad: unknown }).__pad = { sent, st };

  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const i = '12345'.indexOf(e.key);
    if (i >= 0) {
      setPhase(PHASES[i]);
      push();
      return;
    }
    switch (e.code) {
      case 'KeyH':
        push({ hit: 1 });
        break;
      case 'KeyG': {
        st.item = ITEMS[Math.floor(Math.random() * ITEMS.length)];
        push({ got: st.item });
        break;
      }
      case 'KeyL':
        push({ land: 1 });
        break;
      case 'KeyT':
        st.lap = st.laps;
        push({ last: 1 });
        break;
      case 'KeyF':
        st.fin = st.place;
        push({ fin: st.place });
        break;
    }
  });

  setTimeout(() => push(), 0);

  return {
    input(d: PadInput) {
      sent.push({ input: d });
      show(`input ${JSON.stringify(d)}`);
    },
    send(m: PadMsg) {
      sent.push(m);
      show(`send ${JSON.stringify(m)}`);
      if ('use' in m && st.item) {
        const it = st.item;
        st.item = null;
        if (it !== 'rocket') {
          st.active = it;
          clearTimeout(activeTimer);
          activeTimer = window.setTimeout(() => {
            st.active = null;
            push();
          }, 3000);
        }
      } else if ('nav' in m) {
        st.sel = ((st.sel ?? 0) + m.nav + TRACKS.length) % TRACKS.length;
      } else if ('go' in m || 'again' in m) {
        setPhase('countdown');
      } else if ('quit' in m) {
        setPhase('select');
      }
      // Gerçek ekran gibi küçük gecikmeyle durum gönder.
      setTimeout(() => push(), 60);
    },
    get last() {
      return lastLine;
    },
  };
}
