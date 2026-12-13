// Roket Ralli sesi (yalnız ana ekran; telefonlar sessiz). Tek AudioContext (`SoundBank`), sesler
// sounds.ts'teki tariflerden çalışma anında çizilir. Ses ayarı kapalıyken hiçbir şey üretilmez;
// oyun sırasında ayar değişirse (`onSettings`) anında susar/açılır. Tarayıcı ilk etkileşime kadar
// ses çalmaz: platform ana ekrandaki tıklamayı SDK ile bildirir (`onAudioUnlock`).
//
// Bağlantı: sunum anları events.ts'ten (`events.on`), sürekli sesler ve araç başı değişimler
// (boostSeq, drift, hız şeridi) her karede `frame(dt)` ile oyun durumundan okunur.
//
//   const sfx = createRaceAudio(sdk, () => ({ phase, paused, cars, menuKey }));
//   sfx.frame(dt);                       // her çizim karesinde
//   sfx.surface('mud', 0.5);             // zemin döngüsü (Paket 9: çamur/buz), 0..1
import { SoundBank, type PlayOpts } from '@pocketplay/sdk/audio';
import type { ScreenGame } from '@pocketplay/sdk';
import { events } from './events';
import { BOOST_SPEED, type Car } from './physics';
import { DRIFT_CHARGE } from './tuning';
import { RACE_SOUNDS, SOUND_ORDER } from './sounds';

export type Surface = 'mud' | 'ice' | 'pad';

export interface AudioView {
  phase: string;
  paused: boolean;
  cars: readonly Car[];
  /** Oyun menüsünün seçim anahtarı (değişince tık). */
  menuKey: string;
}

// Düzeyler (efekt = 1). Müzik yarışta efektlerin ~18 dB altında; menüde biraz daha önde.
const MUSIC_RACE = 0.126;
const MUSIC_MENU = 0.25;
/** Botların olay sesleri insanlarınkinin bu katı (aynı ses, daha kısık: oyuncu kendi anını duyar). */
const BOT_GAIN = 0.55;
const ENGINE_MIN = 0.16;
const ENGINE_MAX = 0.42;
const SKID_MAX = 0.32;
const SURFACE_MAX = 0.4;

const RACING = new Set(['intro', 'countdown', 'race']);

export function createRaceAudio(sdk: ScreenGame, view: () => AudioView) {
  let bank: SoundBank | null = null;
  let engine: ReturnType<SoundBank['loop']>;
  let skid: ReturnType<SoundBank['loop']>;
  let mud: ReturnType<SoundBank['loop']>;
  let ice: ReturnType<SoundBank['loop']>;
  let music: ReturnType<SoundBank['loop']>;
  const surfaces = { mud: 0, ice: 0 };
  /** Araç başı son görülen değerler (kare kare değişim). */
  const seen = new Map<string, { boost: number; pad: boolean; driftT: number }>();
  let lastMenuKey = '';
  let lastPhase = '';

  function make() {
    if (bank) return;
    bank = new SoundBank(RACE_SOUNDS, { enabled: true, unlocked: sdk.audioUnlocked(), music: MUSIC_MENU, order: SOUND_ORDER });
    engine = bank.loop('engine');
    skid = bank.loop('skid');
    mud = bank.loop('mud');
    ice = bank.loop('ice');
    music = bank.loop('raceMusic', 'music');
  }
  if (sdk.settings().sound) make();
  sdk.onSettings((s) => {
    if (s.sound) make();
    bank?.setEnabled(s.sound);
  });
  sdk.onAudioUnlock(() => bank?.unlock());

  const carOf = (id: string) => view().cars.find((c) => c.id === id);
  const play = (name: string, o?: PlayOpts) => bank?.play(name, o);
  /** Araca bağlı olay: botta kısık. */
  const playFor = (id: string, name: string, o: PlayOpts = {}) => play(name, { ...o, gain: (o.gain ?? 1) * (carOf(id)?.bot ? BOT_GAIN : 1) });

  // ---------------------------------------------------------------- sunum ve olaylar
  events.on('countdown', () => play('count'));
  events.on('go', () => play('go'));
  events.on('lastLap', () => play('lastLap'));
  events.on('finish', (e) => (e.place === 1 ? play('win') : playFor(e.id, 'finish', { gap: 0.15 })));
  events.on('podium', () => play('podium'));
  events.on('item', (e) => {
    if (e.action === 'got') playFor(e.id, 'itemGot', { gap: 0.08, gain: 0.7 });
    else if (e.kind === 'rocket') playFor(e.id, 'rocketFire', { gain: 0.8 });
    else if (e.kind === 'shield') playFor(e.id, 'shield', { gain: 0.8 });
    // turbo: boost sesi (boostSeq) yeter; ayrı ses yok (tek boost).
  });
  events.on('rocket', (e) => (e.action === 'hit' ? play('rocketHit', { gain: 0.9 }) : play('shieldBlock', { gain: 0.8 })));

  /** Her çizim karesinde: araç başı değişimler ve sürekli sesler. */
  function frame(_dt: number) {
    const v = view();
    const racing = RACING.has(v.phase) && !v.paused;
    // Yeni yarış: araç kayıtları sıfırlanır (ilk karede sahte boost/drift sesi olmasın).
    if (v.phase !== lastPhase) {
      if (v.phase === 'intro' || v.phase === 'select') seen.clear();
      lastPhase = v.phase;
    }
    let speedSum = 0;
    let moving = 0;
    let skidW = 0;
    for (const c of v.cars) {
      const prev = seen.get(c.id);
      if (!prev) {
        seen.set(c.id, { boost: c.boostSeq, pad: c.onPad, driftT: c.driftT });
        continue;
      }
      if (c.boostSeq !== prev.boost) {
        // Tek boost sesi, kaynak ne olursa olsun. Aynı anda birden çok boost tek sese birleşir.
        playFor(c.id, 'boost', { gap: 0.08, gain: 0.8 });
        if (c.onPad && !prev.pad) playFor(c.id, 'pad', { gap: 0.08, gain: 0.6 });
      }
      // Drift boostu doldu (kıvılcım eşiği): yalnız insan oyuncuda, kişisel zamanlama işareti. Botlarda
      // her virajda çalınca gürültüye dönüyordu (yarışta ~200 kez); onların boostu zaten duyulur.
      if (!c.bot && c.drift && c.driftT >= DRIFT_CHARGE && prev.driftT < DRIFT_CHARGE) play('driftReady', { gap: 0.1, gain: 0.35 });
      prev.boost = c.boostSeq;
      prev.pad = c.onPad;
      prev.driftT = c.drift ? c.driftT : 0;
      if (c.respawn > 0 || c.falling) continue;
      speedSum += Math.abs(c.v);
      moving++;
      if (c.drift && !c.air) skidW += c.bot ? BOT_GAIN : 1;
    }
    if (bank) {
      if (v.phase === 'select' && v.menuKey !== lastMenuKey && lastMenuKey) play('tick', { gap: 0.03, gain: 0.6 });
      const n = moving ? Math.min(1, speedSum / moving / BOOST_SPEED) : 0;
      const on = racing && moving > 0;
      engine.level(on ? ENGINE_MIN + (ENGINE_MAX - ENGINE_MIN) * n : 0, 0.12);
      engine.rate(0.7 + 1.6 * n, 0.15);
      skid.level(on && v.phase === 'race' ? Math.min(1, skidW / 1.5) * SKID_MAX : 0, 0.05);
      skid.rate(0.9 + 0.25 * n);
      mud.level(on ? surfaces.mud * SURFACE_MAX : 0, 0.1);
      ice.level(on ? surfaces.ice * SURFACE_MAX : 0, 0.1);
      // Müzik: menüde ve yarışta; kürsüde (sonuç) susar, cıngıl çalar. Duraklatmada kısılır.
      const musicOn = v.phase === 'select' || RACING.has(v.phase);
      music.level(musicOn ? (v.paused ? 0.4 : 1) : 0, musicOn ? 0.5 : 0.2);
      bank.setMusic(v.phase === 'select' ? MUSIC_MENU : MUSIC_RACE, 0.8);
    }
    lastMenuKey = v.menuKey;
  }

  const api = {
    frame,
    /**
     * Zemin sesi. 'mud' | 'ice': sürekli döngü, `level` 0..1 (ör. zemindeki araç oranı; her karede
     * çağrılabilir). 'pad': hız şeridi vızıltısı (bir kez; hız şeridi zaten boostSeq'ten çalar).
     * null: zemin döngülerini kapat.
     */
    surface(kind: Surface | null, level = 1) {
      if (kind === null) surfaces.mud = surfaces.ice = 0;
      else if (kind === 'pad') play('pad', { gap: 0.08, gain: 0.6 });
      else surfaces[kind] = Math.max(0, Math.min(1, level));
    },
    /** Test kancası. */
    get bank() {
      return bank;
    },
    get state() {
      return bank?.state ?? 'none';
    },
    get log() {
      return bank?.log ?? [];
    },
    get counts() {
      return bank?.counts ?? {};
    },
    get levels() {
      return { engine: engine?.target ?? 0, skid: skid?.target ?? 0, music: music?.target ?? 0, mud: mud?.target ?? 0, ice: ice?.target ?? 0 };
    },
  };
  // Test kancası `__racer.audio` (main.ts `__racer`ı modül sonunda kurar).
  queueMicrotask(() => {
    const r = (window as unknown as { __racer?: Record<string, unknown> }).__racer;
    if (r) r.audio = api;
  });
  return api;
}
