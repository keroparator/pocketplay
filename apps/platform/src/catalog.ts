import type { GameEntry } from '@pocketplay/protocol';

// Oyun kataloğu. Oyunlar platformun içinde değil; burada yalnız meta ve adresleri var.
// Sistem araçları (Bağlantı testi, Ayarlar) üst barda yaşar, oyun rafında değil.
export const GAMES: GameEntry[] = [
  {
    id: 'racer',
    title: 'Roket Ralli',
    tagline: 'Roket at, kalkanı aç, ilk sen bitir.',
    accent: '#ff5a36',
    available: true,
    players: '1–8 Oyuncu',
    badges: ['Kupa Modu'],
    cover: '/covers/racer.webp',
    screenUrl: '/games/racer/screen.html',
  },
  {
    id: 'bomb',
    title: 'Bomba Pas',
    tagline: 'Patlamadan elinden çıkar.',
    accent: '#ff4d6d',
    available: false,
    players: '2–8 Oyuncu',
    cover: '/covers/bomb.webp',
  },
  {
    id: 'quiz',
    title: 'Bilgi Düellosu',
    tagline: 'Hızlı cevap, çok puan.',
    accent: '#4dabf7',
    available: false,
    players: '2–8 Oyuncu',
    cover: '/covers/quiz.webp',
  },
  {
    id: 'draw',
    title: 'Çiz & Bil',
    tagline: 'Biri çizer, herkes tahmin eder.',
    accent: '#ffd43b',
    available: false,
    players: '3–8 Oyuncu',
    cover: '/covers/draw.webp',
  },
  {
    id: 'sumo',
    title: 'Sumo Halkası',
    tagline: 'Rakibini halkanın dışına it.',
    accent: '#69db7c',
    available: false,
    players: '2–4 Oyuncu',
    cover: '/covers/sumo.webp',
  },
];

// Yedek kart görselleri (kapak yüklenmezse).
export const GAME_ART: Record<string, string> = {
  racer: `<svg viewBox="0 0 100 100"><rect x="22" y="30" width="56" height="40" rx="12" fill="currentColor"/><rect x="34" y="38" width="20" height="24" rx="5" fill="#121214" opacity=".55"/><rect x="14" y="32" width="10" height="14" rx="3" fill="#121214"/><rect x="14" y="54" width="10" height="14" rx="3" fill="#121214"/><rect x="76" y="32" width="10" height="14" rx="3" fill="#121214"/><rect x="76" y="54" width="10" height="14" rx="3" fill="#121214"/><path d="M82 18 l10 -6 -2 12z" fill="#fff"/></svg>`,
  bomb: `<svg viewBox="0 0 100 100"><circle cx="46" cy="58" r="28" fill="currentColor"/><rect x="56" y="22" width="14" height="14" rx="3" transform="rotate(35 63 29)" fill="currentColor"/><path d="M70 22 q8 -10 16 -4" stroke="#fff" stroke-width="4" fill="none"/><circle cx="88" cy="16" r="5" fill="#ffd43b"/></svg>`,
  quiz: `<svg viewBox="0 0 100 100"><path d="M32 36 a18 18 0 1 1 26 16 c-6 3 -8 6 -8 12" stroke="currentColor" stroke-width="11" fill="none" stroke-linecap="round"/><circle cx="50" cy="80" r="7" fill="currentColor"/></svg>`,
  draw: `<svg viewBox="0 0 100 100"><path d="M22 78 l8 -24 40 -40 16 16 -40 40z" fill="currentColor"/><path d="M22 78 l8 -24 16 16z" fill="#fff" opacity=".8"/></svg>`,
  sumo: `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="36" stroke="currentColor" stroke-width="8" fill="none"/><circle cx="40" cy="50" r="10" fill="currentColor"/><circle cx="62" cy="46" r="10" fill="#fff" opacity=".8"/></svg>`,
};
