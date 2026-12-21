// Platform sesleri (yalnız ana ekran): menü müziği ve gezinme tıkları. Ses ayarına bağlı
// (`host.settings.sound`); kapalıyken hiçbir şey üretilmez, AudioContext açılmaz.
// Durumu host-state'ten izler (faz, seçim, ayar değişimi); host-state sesi bilmez.
// Oyun açılınca müzik susar ve bağlam uyutulur; oyun kendi sesini çalar (SDK `@pocketplay/sdk/audio`).
import { SoundBank, hat, kick, midi, noise, tone, type SoundDef } from '@pocketplay/sdk/audio';
import { host, structure } from './host-state';

// ------------------------------------------------------------------ tarifler

const BPM = 96;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
/** Cmaj7 – Am7 – Fmaj7 – G6: kök (bas) ve akor sesleri. */
const CHORDS: [number, number[]][] = [
  [36, [60, 64, 67, 71]],
  [33, [57, 60, 64, 67]],
  [29, [57, 60, 64, 65]],
  [31, [55, 59, 62, 64]],
];
const ARP = [0, 1, 2, 3, 2, 1, 2, 3];

const DEFS: Record<string, SoundDef> = {
  // Sakin, sıcak döngü: yumuşak akor, çan gibi arpej, alçak bas, hafif shaker. 10 sn.
  menuMusic: {
    dur: BAR * 4,
    loop: true,
    tail: 2,
    render(ctx, out) {
      CHORDS.forEach(([root, notes], b) => {
        const t0 = b * BAR;
        for (const n of notes) tone(ctx, out, t0, { type: 'triangle', f: midi(n), dur: BAR + 0.5, a: 0.5, hold: BAR - 0.8, peak: 0.045, lp: 1600 });
        for (let i = 0; i < 8; i++) {
          const t = t0 + i * (BEAT / 2);
          const f = midi(notes[ARP[i]] + 12);
          tone(ctx, out, t, { f, dur: 0.5, peak: i % 2 ? 0.06 : 0.09 });
          tone(ctx, out, t, { f: f * 2, dur: 0.18, peak: 0.02 });
        }
        for (const k of [0, 2, 3.5]) tone(ctx, out, t0 + k * BEAT, { type: 'triangle', f: midi(root + 12), dur: 0.55, peak: 0.22, lp: 500 });
        kick(ctx, out, t0, 0.35);
        kick(ctx, out, t0 + 2 * BEAT, 0.25);
        for (let i = 0; i < 8; i++) hat(ctx, out, t0 + i * (BEAT / 2), i % 2 ? 0.035 : 0.018);
      });
    },
  },
  // Gezinme: kısa yumuşak tık.
  move: {
    dur: 0.07,
    render(ctx, out) {
      tone(ctx, out, 0, { f: 1250, to: 900, dur: 0.06, peak: 0.6 });
      noise(ctx, out, 0, { dur: 0.015, peak: 0.25, filter: 'highpass', f: 3000 });
    },
  },
  // Seç: yükselen iki nota.
  select: {
    dur: 0.26,
    render(ctx, out) {
      tone(ctx, out, 0, { type: 'triangle', f: midi(76), dur: 0.1, peak: 0.6 });
      tone(ctx, out, 0.07, { type: 'triangle', f: midi(83), dur: 0.19, peak: 0.6 });
    },
  },
  // Geri: alçalan iki nota.
  back: {
    dur: 0.24,
    render(ctx, out) {
      tone(ctx, out, 0, { type: 'triangle', f: midi(79), dur: 0.1, peak: 0.55 });
      tone(ctx, out, 0.07, { type: 'triangle', f: midi(72), dur: 0.17, peak: 0.55 });
    },
  },
  // Ayar değişti.
  toggle: {
    dur: 0.09,
    render(ctx, out) {
      tone(ctx, out, 0, { type: 'square', f: 880, dur: 0.05, peak: 0.25, lp: 2500 });
      tone(ctx, out, 0.04, { type: 'square', f: 1320, dur: 0.05, peak: 0.2, lp: 2500 });
    },
  },
  // Oyuncu katıldı (lobi).
  join: {
    dur: 0.2,
    render(ctx, out) {
      tone(ctx, out, 0, { f: 520, to: 860, dur: 0.16, peak: 0.6, a: 0.01 });
    },
  },
  // Herkes hazır: menüye geçiş.
  start: {
    dur: 0.7,
    render(ctx, out) {
      [72, 76, 79, 84].forEach((n, i) => tone(ctx, out, i * 0.08, { type: 'triangle', f: midi(n), dur: 0.5 - i * 0.05, peak: 0.45 }));
    },
  },
};

// ------------------------------------------------------------------ bağlantı

/** Platform müzik düzeyi (efektlere göre; menüde müzik ön planda ama yumuşak). */
const MUSIC = 0.32;

let bank: SoundBank | null = null;
let sleepTimer: ReturnType<typeof setTimeout> | null = null;
let music: ReturnType<SoundBank['loop']> | null = null;
const prev = {
  phase: host.phase,
  selected: host.selected,
  zone: host.menuZone,
  top: host.topIndex,
  overlay: host.overlay,
  row: host.settingsRow,
  settings: JSON.stringify(host.settings),
  players: 0,
};

function sync() {
  const on = host.settings.sound;
  // Kapalıyken hiç kurulmaz; bir kez açıldıysa kapatma yalnız susturur (bağlam uyur).
  if (on && !bank) {
    bank = new SoundBank(DEFS, { enabled: true, unlocked: host.audioUnlocked, music: MUSIC, order: ['move', 'select', 'back', 'toggle', 'join', 'start', 'menuMusic'] });
    music = bank.loop('menuMusic', 'music');
  }
  if (!bank) return;
  bank.setEnabled(on);
  if (host.audioUnlocked) bank.unlock();
  // Müzik lobi, menü ve ayarlarda; oyunda ve bağlantı testinde susar.
  const musicOn = on && (host.phase === 'lobby' || host.phase === 'menu' || host.phase === 'settings');
  music!.level(musicOn ? 1 : 0, musicOn ? 0.6 : 0.15);
  // Oyun sürerken platform bağlamı uyur (oyun kendi bağlamını kullanır).
  if (sleepTimer) clearTimeout(sleepTimer);
  sleepTimer = null;
  const ctx = bank.ctx;
  if (ctx && on && host.audioUnlocked) {
    if (host.phase === 'game') sleepTimer = setTimeout(() => void ctx.suspend().catch(() => {}), 800);
    else if (ctx.state !== 'running') void ctx.resume().catch(() => {});
  }
}

/** Durum değişiminden gezinme seslerini çıkarır (host-state'e dokunmadan). */
function cues() {
  const players = [...host.players.values()].filter((p) => p.connected).length;
  const settings = JSON.stringify(host.settings);
  const b = bank;
  if (b && host.settings.sound) {
    const ph = host.phase;
    if (ph !== prev.phase) {
      if (prev.phase === 'lobby' && ph === 'menu') b.play('start');
      else if (ph === 'menu') b.play('back');
      else if (prev.phase === 'menu') b.play('select');
    } else if (ph === 'menu' && host.overlay !== prev.overlay) b.play(host.overlay ? 'select' : 'back');
    else if (ph === 'menu' && (host.selected !== prev.selected || host.menuZone !== prev.zone || host.topIndex !== prev.top))
      b.play('move', { gap: 0.03 });
    else if (ph === 'settings' && host.settingsRow !== prev.row) b.play('move', { gap: 0.03 });
    else if (ph === 'settings' && settings !== prev.settings) b.play('toggle');
    else if (ph === 'lobby' && players > prev.players) b.play('join', { gap: 0.15 });
  }
  prev.phase = host.phase;
  prev.selected = host.selected;
  prev.zone = host.menuZone;
  prev.top = host.topIndex;
  prev.overlay = host.overlay;
  prev.row = host.settingsRow;
  prev.settings = settings;
  prev.players = players;
}

export function startSound() {
  const run = () => {
    sync();
    cues();
  };
  structure.on(run);
  run();
  // Test kancası (uçtan uca testler; oyun kodu kullanmaz).
  (window as unknown as { __ppAudio: unknown }).__ppAudio = {
    get bank() {
      return bank;
    },
    get state() {
      return bank?.state ?? 'none';
    },
    get unlocked() {
      return host.audioUnlocked;
    },
    get music() {
      return music?.target ?? 0;
    },
  };
}
