// Roket Ralli ses tarifleri. Dosya yok: her ses osilatör/gürültü/zarf ile çalışma anında bir kez
// çizilir (`@pocketplay/sdk/audio`, OfflineAudioContext) ve önbellekte kalır. Kaynak/lisans: ../../SOUNDS.md.
// Aynı olay hep aynı ses; ses düzeyleri çalarken (audio.ts) ayarlanır, burada tepe normalleştirilir.
import { envelope, hat, kick, midi, noise, noiseBuffer, snare, tone, type SoundDef } from '@pocketplay/sdk/audio';

const tri = 'triangle' as const;
const sq = 'square' as const;
const saw = 'sawtooth' as const;

// ------------------------------------------------------------------ yarış müziği (döngü)
// 132 BPM, La minör, Am – F – C – G; sürükleyici bas, hafif arpej, davul. 4 ölçü ≈ 7,3 sn.
const BPM = 132;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const S16 = BEAT / 4;
const PROG: [number, number[]][] = [
  [33, [69, 72, 76]],
  [29, [69, 72, 77]],
  [36, [67, 72, 76]],
  [31, [67, 71, 74]],
];
const ARP16 = [0, 1, 2, 1, 0, 1, 2, 3, 0, 1, 2, 1, 0, 2, 1, 2];

export const RACE_SOUNDS: Record<string, SoundDef> = {
  // ---------------------------------------------------------------- sunum
  /** Geri sayım 3-2-1: kısa bip (hepsi aynı). */
  count: {
    dur: 0.22,
    render(ctx, out) {
      tone(ctx, out, 0, { type: sq, f: 880, dur: 0.2, hold: 0.1, peak: 0.5, lp: 3000 });
      tone(ctx, out, 0, { f: 880, dur: 0.2, hold: 0.1, peak: 0.5 });
    },
  },
  /** BAŞLA: bir oktav yukarı, uzun ve parlak (sayımdan açıkça farklı). */
  go: {
    dur: 0.75,
    render(ctx, out) {
      tone(ctx, out, 0, { type: sq, f: 1760, dur: 0.7, hold: 0.25, peak: 0.4, lp: 4500 });
      tone(ctx, out, 0, { f: 1760, dur: 0.7, hold: 0.25, peak: 0.4 });
      tone(ctx, out, 0, { type: tri, f: 880, dur: 0.7, hold: 0.25, peak: 0.35 });
    },
  },
  /** SON TUR: iki notalı kısa boru çağrısı. */
  lastLap: {
    dur: 1.0,
    render(ctx, out) {
      const n = (t: number, m: number, d: number) => {
        tone(ctx, out, t, { type: saw, f: midi(m), dur: d, hold: d * 0.5, a: 0.02, peak: 0.3, lp: 2400 });
        tone(ctx, out, t, { type: tri, f: midi(m), dur: d, hold: d * 0.5, a: 0.02, peak: 0.4 });
      };
      n(0, 79, 0.16);
      n(0.17, 79, 0.16);
      n(0.34, 84, 0.62);
      n(0.34, 88, 0.62);
    },
  },
  /** Bir araç bitirdi (kazanan dışında): çan. */
  finish: {
    dur: 0.9,
    render(ctx, out) {
      for (const [f, p, d] of [
        [1047, 0.5, 0.9],
        [2094, 0.22, 0.6],
        [3141, 0.12, 0.4],
      ] as const)
        tone(ctx, out, 0, { f, dur: d, peak: p, a: 0.002 });
    },
  },
  /** Kazanan bitirdi: kısa zafer arpeji + akor. */
  win: {
    dur: 1.5,
    render(ctx, out) {
      [72, 76, 79].forEach((m, i) => tone(ctx, out, i * 0.09, { type: sq, f: midi(m), dur: 0.16, peak: 0.25, lp: 3000 }));
      for (const m of [72, 76, 79, 84]) {
        tone(ctx, out, 0.27, { type: saw, f: midi(m), dur: 1.2, hold: 0.4, a: 0.02, peak: 0.13, lp: 2600 });
        tone(ctx, out, 0.27, { type: tri, f: midi(m), dur: 1.2, hold: 0.4, a: 0.02, peak: 0.18 });
      }
      kick(ctx, out, 0.27, 0.6);
    },
  },
  /** Kürsü: tören cıngılı (2,4 sn) + konfeti pırıltısı. */
  podium: {
    dur: 2.6,
    render(ctx, out) {
      const mel = [67, 72, 76, 79, 76, 79, 84];
      const at = [0, 0.15, 0.3, 0.45, 0.68, 0.83, 1.0];
      mel.forEach((m, i) => {
        tone(ctx, out, at[i], { type: sq, f: midi(m), dur: i === mel.length - 1 ? 1.5 : 0.2, hold: i === mel.length - 1 ? 0.5 : 0, peak: 0.22, lp: 3200 });
        tone(ctx, out, at[i], { type: tri, f: midi(m), dur: i === mel.length - 1 ? 1.5 : 0.2, peak: 0.25 });
      });
      for (const m of [48, 55, 64, 67]) tone(ctx, out, 1.0, { type: tri, f: midi(m), dur: 1.6, hold: 0.6, a: 0.03, peak: 0.16 });
      kick(ctx, out, 0, 0.5);
      kick(ctx, out, 1.0, 0.7);
      for (let i = 0; i < 14; i++) tone(ctx, out, 1.0 + i * 0.09, { f: 2600 + ((i * 1777) % 1900), dur: 0.08, peak: 0.05 });
    },
  },

  // ---------------------------------------------------------------- yarış olayları
  /** Boost: her kaynakta aynı (rüzgâr tüneli, hız şeridi, turbo, gruba dönüş). Yükselen hışırtı. */
  boost: {
    dur: 0.55,
    render(ctx, out) {
      noise(ctx, out, 0, { dur: 0.55, a: 0.04, peak: 0.7, filter: 'bandpass', f: 500, to: 3800, q: 1.4 });
      tone(ctx, out, 0, { type: saw, f: 140, to: 440, dur: 0.42, a: 0.02, peak: 0.3, lp: 1600 });
      tone(ctx, out, 0, { f: 280, to: 880, dur: 0.38, a: 0.02, peak: 0.2 });
    },
  },
  /** Hız şeridine girildi (zemin): elektrikli vızıltı; boost sesinin üstüne. */
  pad: {
    dur: 0.22,
    render(ctx, out) {
      tone(ctx, out, 0, { type: sq, f: 600, to: 2400, dur: 0.14, peak: 0.35, lp: 4000 });
      tone(ctx, out, 0.06, { type: sq, f: 800, to: 3200, dur: 0.14, peak: 0.25, lp: 4000 });
    },
  },
  /** Eşya kutusu alındı: yükselen arpej. */
  itemGot: {
    dur: 0.32,
    render(ctx, out) {
      [84, 88, 91, 96].forEach((m, i) => tone(ctx, out, i * 0.05, { type: sq, f: midi(m), dur: 0.1, peak: 0.3, lp: 3500 }));
    },
  },
  /** Roket atıldı. */
  rocketFire: {
    dur: 0.65,
    render(ctx, out) {
      noise(ctx, out, 0, { dur: 0.65, a: 0.01, peak: 0.8, filter: 'lowpass', f: 4000, to: 500, q: 0.8 });
      tone(ctx, out, 0, { type: saw, f: 320, to: 90, dur: 0.45, peak: 0.3, lp: 1400 });
    },
  },
  /** Roket isabeti: patlama. */
  rocketHit: {
    dur: 1.1,
    render(ctx, out) {
      noise(ctx, out, 0, { dur: 1.1, a: 0.002, peak: 1, filter: 'lowpass', f: 3000, to: 180, q: 0.7 });
      noise(ctx, out, 0, { dur: 0.25, a: 0.001, peak: 0.4, filter: 'highpass', f: 2500, offset: 0.7 });
      tone(ctx, out, 0, { f: 95, to: 32, dur: 0.6, a: 0.002, peak: 0.9 });
    },
  },
  /** Kalkan açıldı: parlak yükselen pırıltı. */
  shield: {
    dur: 0.5,
    render(ctx, out) {
      tone(ctx, out, 0, { type: tri, f: 440, to: 990, dur: 0.35, a: 0.01, peak: 0.45 });
      tone(ctx, out, 0.08, { f: 1320, dur: 0.4, a: 0.02, peak: 0.25, detune: 8 });
      tone(ctx, out, 0.08, { f: 1980, dur: 0.35, a: 0.02, peak: 0.12, detune: -8 });
    },
  },
  /** Kalkan roketi durdurdu: metalik çınlama. */
  shieldBlock: {
    dur: 0.7,
    render(ctx, out) {
      for (const [f, p] of [
        [523, 0.4],
        [1307, 0.3],
        [2150, 0.22],
        [3011, 0.15],
      ] as const)
        tone(ctx, out, 0, { f, dur: 0.7, a: 0.001, peak: p });
      noise(ctx, out, 0, { dur: 0.08, a: 0.001, peak: 0.5, filter: 'highpass', f: 3000 });
    },
  },
  /** Zıplatan kutu bırakıldı: yere tok düşüş + kısa yay gıcırtısı. */
  springDrop: {
    dur: 0.3,
    render(ctx, out) {
      tone(ctx, out, 0, { f: 190, to: 70, dur: 0.18, a: 0.002, peak: 0.8 });
      noise(ctx, out, 0, { dur: 0.06, a: 0.001, peak: 0.35, filter: 'lowpass', f: 900 });
      tone(ctx, out, 0.05, { type: tri, f: 700, to: 1250, dur: 0.16, peak: 0.22 });
    },
  },
  /** Zıplatan kutu isabeti: komik "boing" (yükselen, titreyen yay) + tok vuruş. */
  springHit: {
    dur: 0.7,
    render(ctx, out) {
      const o = ctx.createOscillator();
      o.type = tri;
      o.frequency.setValueAtTime(130, 0);
      o.frequency.exponentialRampToValueAtTime(520, 0.3);
      o.frequency.exponentialRampToValueAtTime(400, 0.65);
      // Yay titreşimi: frekansa 16 Hz'lik, sönen sallantı.
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 16;
      const lg = ctx.createGain();
      lg.gain.setValueAtTime(70, 0);
      lg.gain.exponentialRampToValueAtTime(5, 0.65);
      lfo.connect(lg).connect(o.frequency);
      const g = ctx.createGain();
      envelope(g.gain, 0, 0.65, 0.75, 0.004, 0.12);
      o.connect(g).connect(out);
      o.start(0);
      lfo.start(0);
      o.stop(0.68);
      lfo.stop(0.68);
      kick(ctx, out, 0, 0.6);
    },
  },
  /** Oyun menüsünde seçim değişti. */
  tick: {
    dur: 0.07,
    render(ctx, out) {
      tone(ctx, out, 0, { f: 1250, to: 900, dur: 0.06, peak: 0.6 });
      noise(ctx, out, 0, { dur: 0.015, peak: 0.25, filter: 'highpass', f: 3000 });
    },
  },

  // ---------------------------------------------------------------- döngüler
  /**
   * Grup motoru: 0,5 sn'lik döngü, 40 Hz ateşleme (tam sayıda periyot: dikişsiz). Çalma hızı
   * grubun ortalama hızıyla değişir (perde + parlaklık birlikte kayar).
   */
  engine: {
    dur: 0.5,
    loop: true,
    peak: 0.8,
    render(ctx, out) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 750;
      lp.Q.value = 2;
      const am = ctx.createGain();
      am.gain.value = 0.7;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 20; // 10 periyot / döngü
      const lfoG = ctx.createGain();
      lfoG.gain.value = 0.3;
      lfo.connect(lfoG).connect(am.gain);
      lp.connect(am).connect(out);
      for (const [type, f, g] of [
        [saw, 40, 0.5],
        [saw, 80, 0.35],
        [sq, 120, 0.12],
      ] as const) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = f;
        const og = ctx.createGain();
        og.gain.value = g;
        o.connect(og).connect(lp);
        o.start(0);
      }
      lfo.start(0);
    },
  },
  /** Drift kayması: süzülmüş gürültü (1 sn döngü). Düzeyi drift eden araç sayısıyla. */
  skid: {
    dur: 1,
    loop: true,
    peak: 0.7,
    render(ctx, out) {
      for (const [f, q, g] of [
        [1300, 4, 1],
        [2400, 7, 0.6],
      ] as const) {
        const src = ctx.createBufferSource();
        src.buffer = noiseBuffer(ctx);
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = f;
        bp.Q.value = q;
        const gg = ctx.createGain();
        gg.gain.value = g;
        src.connect(bp).connect(gg).connect(out);
        src.start(0, f / 3000);
      }
    },
  },
  /** Çamur zemini (Paket 9 haritaları): alçak, kabarcıklı gürültü. */
  mud: {
    dur: 1,
    loop: true,
    peak: 0.7,
    render(ctx, out) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 320;
      lp.Q.value = 5;
      const am = ctx.createGain();
      am.gain.value = 0.5;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 7;
      const lg = ctx.createGain();
      lg.gain.value = 0.5;
      lfo.connect(lg).connect(am.gain);
      src.connect(lp).connect(am).connect(out);
      src.start(0);
      lfo.start(0);
    },
  },
  /** Buz zemini (Paket 9 haritaları): ince tıslama. */
  ice: {
    dur: 1,
    loop: true,
    peak: 0.6,
    render(ctx, out) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx);
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 4500;
      const bp = ctx.createBiquadFilter();
      bp.type = 'peaking';
      bp.frequency.value = 7000;
      bp.gain.value = 8;
      src.connect(hp).connect(bp).connect(out);
      src.start(0, 0.4);
    },
  },
  /** Yarış müziği: hafif döngü (efektlerin altında). */
  raceMusic: {
    dur: BAR * 4,
    loop: true,
    tail: 1.2,
    render(ctx, out) {
      PROG.forEach(([root, notes], b) => {
        const t0 = b * BAR;
        // Bas: sekizlikler, kök + oktav.
        for (let i = 0; i < 8; i++) {
          const m = root + 12 + (i % 2 ? 12 : 0);
          tone(ctx, out, t0 + i * (BEAT / 2), { type: saw, f: midi(m), dur: BEAT / 2 - 0.02, hold: 0.08, peak: 0.2, lp: 700 });
        }
        // Arpej: on altılıklar, yumuşak kare.
        for (let i = 0; i < 16; i++) {
          const n = notes[ARP16[i] % notes.length] + (ARP16[i] === 3 ? 12 : 0);
          tone(ctx, out, t0 + i * S16, { type: sq, f: midi(n), dur: S16 * 1.6, peak: i % 4 === 0 ? 0.07 : 0.045, lp: 2200 });
        }
        // Davul: dörtlük kick, 2 ve 4'te trampet, ara sekizliklerde hi-hat.
        for (let k = 0; k < 4; k++) kick(ctx, out, t0 + k * BEAT, 0.55);
        snare(ctx, out, t0 + BEAT, 0.28);
        snare(ctx, out, t0 + 3 * BEAT, 0.28);
        for (let i = 0; i < 8; i++) hat(ctx, out, t0 + i * (BEAT / 2), i % 2 ? 0.12 : 0.05);
      });
    },
  },
};

/** Çizim sırası: önce kısa ve sık olaylar, sonra döngüler, en son müzik. */
export const SOUND_ORDER = ['count', 'go', 'boost', 'itemGot', 'rocketFire', 'rocketHit', 'shield', 'shieldBlock', 'springDrop', 'springHit', 'pad', 'tick', 'engine', 'skid'];
