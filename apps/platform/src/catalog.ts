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
    id: 'water',
    title: 'Su Savaşı',
    tagline: 'Bölgeyi tut, rakibi ıslat.',
    accent: '#35c3ff',
    available: true,
    players: '1–8 Oyuncu',
    badges: ['Takım'],
    screenUrl: '/games/water/screen.html',
  },
  {
    id: 'kahvehane',
    title: 'Kahvehane',
    tagline: 'Kartların telefonunda, masa ekranda.',
    accent: '#ffd23f',
    available: true,
    players: '1–4 Oyuncu',
    badges: ['Pişti'],
    cover: '/covers/kahvehane.webp',
    screenUrl: '/games/kahvehane/screen.html',
  },
  {
    id: 'football',
    title: 'Halı Saha',
    tagline: 'Paslaş, barı doldur, ateşli şutu çek.',
    accent: '#3ddc84',
    available: false,
    players: '1–8 Oyuncu',
  },
];

// Yedek kart görselleri (kapak yüklenmezse).
export const GAME_ART: Record<string, string> = {
  racer: `<svg viewBox="0 0 100 100"><rect x="22" y="30" width="56" height="40" rx="12" fill="currentColor"/><rect x="34" y="38" width="20" height="24" rx="5" fill="#121214" opacity=".55"/><rect x="14" y="32" width="10" height="14" rx="3" fill="#121214"/><rect x="14" y="54" width="10" height="14" rx="3" fill="#121214"/><rect x="76" y="32" width="10" height="14" rx="3" fill="#121214"/><rect x="76" y="54" width="10" height="14" rx="3" fill="#121214"/><path d="M82 18 l10 -6 -2 12z" fill="#fff"/></svg>`,
  water: `<svg viewBox="0 0 100 100"><path d="M50 10c16 21 29 36 29 53a29 29 0 01-58 0c0-17 13-32 29-53z" fill="currentColor"/><path d="M36 62a14 14 0 0014 15" stroke="#fff" stroke-width="6" stroke-linecap="round" fill="none"/></svg>`,
  football: `<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="38" fill="currentColor"/><path d="M50 32l17 12-6 20H39l-6-20z" fill="#121214"/><path d="M50 32V13M67 44l18-6M61 64l11 16M39 64L28 80M33 44l-18-6" stroke="#121214" stroke-width="5"/></svg>`,
  kahvehane: `<svg viewBox="0 0 100 100"><rect x="18" y="22" width="40" height="58" rx="6" transform="rotate(-12 38 51)" fill="#fff" opacity=".8"/><rect x="42" y="20" width="40" height="58" rx="6" transform="rotate(10 62 49)" fill="currentColor"/><path d="M62 36l9 13-9 13-9-13z" transform="rotate(10 62 49)" fill="#121214"/></svg>`,
};
