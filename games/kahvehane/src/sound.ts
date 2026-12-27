// Sesler: dosya yok, hepsi sentez (ortak ses motoru). Kısa ve kısık.
import { noise, SoundBank, tone, type SoundDef } from '@pocketplay/sdk/audio';
import type { ScreenGame } from '@pocketplay/sdk';

const DEFS: Record<string, SoundDef> = {
  /** Kart kayması: yumuşak hışırtı. */
  slide: {
    dur: 0.16,
    render: (ctx, out) => noise(ctx, out, 0, { dur: 0.15, a: 0.04, peak: 0.8, filter: 'bandpass', f: 2400, to: 4200, q: 0.8 }),
  },
  /** Kartın masaya çarpması. */
  slap: {
    dur: 0.14,
    render: (ctx, out) => {
      noise(ctx, out, 0, { dur: 0.07, a: 0.001, peak: 0.9, filter: 'bandpass', f: 1800, q: 0.6 });
      tone(ctx, out, 0, { f: 170, to: 80, dur: 0.12, peak: 0.6 });
    },
  },
  /** Yer toplama: yükselen süpürme. */
  swish: {
    dur: 0.34,
    render: (ctx, out) => noise(ctx, out, 0, { dur: 0.32, a: 0.12, peak: 0.8, filter: 'bandpass', f: 700, to: 3200, q: 1.2 }),
  },
  /** Pişti: kalın vuruş ve kısa parlak akor. */
  slam: {
    dur: 0.7,
    render: (ctx, out) => {
      tone(ctx, out, 0, { f: 130, to: 38, dur: 0.45, peak: 1, a: 0.002 });
      noise(ctx, out, 0, { dur: 0.1, a: 0.001, peak: 0.6, filter: 'lowpass', f: 1400 });
      for (const f of [523.25, 659.25, 783.99]) tone(ctx, out, 0.08, { type: 'triangle', f, dur: 0.55, peak: 0.28, a: 0.004 });
    },
  },
  /** Döküm sayacı. */
  tick: {
    dur: 0.05,
    render: (ctx, out) => tone(ctx, out, 0, { type: 'triangle', f: 1500, dur: 0.04, a: 0.001 }),
  },
};

const GAIN = { slide: 0.25, slap: 0.45, swish: 0.35, slam: 0.6, tick: 0.18 };
export type Sound = keyof typeof GAIN;

export function createSound(sdk: ScreenGame) {
  const bank = new SoundBank(DEFS, { enabled: sdk.settings().sound, unlocked: sdk.audioUnlocked(), master: 0.6 });
  sdk.onSettings((s) => bank.setEnabled(s.sound));
  sdk.onAudioUnlock(() => bank.unlock());
  return (name: Sound) => bank.play(name, { gain: GAIN[name] });
}
