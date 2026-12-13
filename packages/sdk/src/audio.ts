// Hafif ses motoru (Web Audio), platform ve oyunlar ortak kullanır: `@pocketplay/sdk/audio`.
//
// - Tek AudioContext; ses dosyası yok. Her ses küçük bir tariftir (osilatör, gürültü, zarf) ve
//   ilk gerektiğinde OfflineAudioContext'te bir kez buffer'a çizilir, sonra yalnız çalınır.
// - Kapalıyken (ayar) hiçbir şey üretilmez ve AudioContext açılmaz. Tarayıcı, kullanıcı sayfaya
//   dokunmadan sesi başlatmaz: `unlock()` ilk etkileşimde çağrılır (platform/SDK bunu bilir).
// - Aynı ses kısa aralıkta (`gap`) tekrar istenirse yeni ses açılmaz; çalan ses biraz yükselir
//   (8 araç aynı anda boost alınca tek, biraz daha güçlü boost sesi).

/** Bir sesi çizen tarif: `out`a bağlanan düğümleri kurar ve zamanlar (t = 0 başlangıç). */
export type SynthFn = (ctx: BaseAudioContext, out: AudioNode) => void;

export interface SoundDef {
  /** Süre (sn). Döngüde döngünün uzunluğu. */
  dur: number;
  /** Dikişsiz döngü. `tail` (sn) verilirse `dur`dan sonra çalan kuyruk başa katlanır (müzik); verilmezse sürekli kaynak sayılır. */
  loop?: boolean;
  tail?: number;
  /** Çizim sonrası tepe değeri (normalleştirme). Varsayılan 0.9. Göreli ses düzeyi çalarken verilir. */
  peak?: number;
  render: SynthFn;
}

/** Sentez örnekleme hızı: küçük bellek, efektler için yeterli bant. */
export const SYNTH_RATE = 32000;

type OfflineCtor = typeof OfflineAudioContext;
const Offline = (): OfflineCtor | undefined =>
  globalThis.OfflineAudioContext ?? (globalThis as unknown as { webkitOfflineAudioContext?: OfflineCtor }).webkitOfflineAudioContext;

/** Kuyruksuz döngüde baştaki geçici durum (süzgeç/LFO oturması) atlanır, dikiş çapraz geçişle örtülür. */
const LOOP_PRE = 0.25;
const LOOP_XF = 0.04;

/**
 * Tarifi buffer'a çizer (mono); tepe `peak`e normalleştirilir. Döngü iki türlü:
 * - `tail` verilmiş (müzik): `dur`dan sonra çalan kuyruk başa katlanır (notalar t = 0'dan dizili).
 * - `tail` yok (motor, gürültü gibi sürekli kaynak): `LOOP_PRE` sonrası pencere alınır, sondan
 *   başa kısa çapraz geçiş (tık olmasın).
 */
export async function renderSound(def: SoundDef, rate = SYNTH_RATE): Promise<AudioBuffer> {
  const O = Offline();
  if (!O) throw new Error('OfflineAudioContext yok');
  const loopLen = Math.round(def.dur * rate);
  const steady = !!def.loop && !def.tail;
  const pre = steady ? Math.round(LOOP_PRE * rate) : 0;
  const xf = steady ? Math.round(LOOP_XF * rate) : 0;
  const extra = def.loop ? (steady ? xf : Math.round((def.tail ?? 0) * rate)) : 0;
  const len = pre + loopLen + extra;
  const ctx = new O(1, Math.max(1, len), rate);
  def.render(ctx, ctx.destination);
  const full = await ctx.startRendering();
  const src = full.getChannelData(0);
  let out = full;
  if (def.loop) {
    out = new AudioBuffer({ length: loopLen, sampleRate: rate, numberOfChannels: 1 });
    const d = out.getChannelData(0);
    d.set(src.subarray(pre, pre + loopLen));
    if (steady) {
      // Başlangıç, sonun doğal devamından (src[pre+loopLen+i]) asıl sese doğru geçer.
      for (let i = 0; i < xf; i++) {
        const k = i / xf;
        d[i] = d[i] * k + src[pre + loopLen + i] * (1 - k);
      }
    } else for (let i = loopLen; i < len; i++) d[(i - loopLen) % loopLen] += src[i];
  }
  const d = out.getChannelData(0);
  let pk = 0;
  for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i]));
  if (pk > 0) {
    const k = (def.peak ?? 0.9) / pk;
    for (let i = 0; i < d.length; i++) d[i] *= k;
  }
  return out;
}

// ------------------------------------------------------------------ sentez yardımcıları

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
/** 2 sn beyaz gürültü (sabit tohum: aynı ses her seferinde aynı çıkar). */
export function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (b) return b;
  b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = b.getChannelData(0);
  let s = 0x2f6b3a1d;
  for (let i = 0; i < d.length; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    d[i] = ((s >>> 0) / 4294967296) * 2 - 1;
  }
  noiseCache.set(ctx, b);
  return b;
}

/** Zarf: `a` sn'de `peak`e çıkar, `hold` bekler, `dur` sonuna kadar üstel söner. */
export function envelope(p: AudioParam, t: number, dur: number, peak = 1, a = 0.005, hold = 0) {
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(peak, t + a);
  if (hold > 0) p.setValueAtTime(peak, t + a + hold);
  p.exponentialRampToValueAtTime(0.0001, t + Math.max(a + hold + 0.01, dur));
  p.setValueAtTime(0, t + dur);
}

export interface ToneOpts {
  type?: OscillatorType;
  /** Başlangıç frekansı (Hz) ve isteğe bağlı bitiş frekansı (üstel kayma). */
  f: number;
  to?: number;
  dur: number;
  a?: number;
  hold?: number;
  peak?: number;
  detune?: number;
  /** Alçak geçiren süzgeç (Hz); sert dalgaları yumuşatır. */
  lp?: number;
}

/** Tek nota/ton: osilatör + zarf (+ isteğe bağlı süzgeç). */
export function tone(ctx: BaseAudioContext, out: AudioNode, t: number, o: ToneOpts) {
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, t);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
  if (o.detune) osc.detune.value = o.detune;
  const g = ctx.createGain();
  envelope(g.gain, t, o.dur, o.peak ?? 1, o.a ?? 0.005, o.hold ?? 0);
  let node: AudioNode = osc;
  if (o.lp) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = o.lp;
    osc.connect(f);
    node = f;
  }
  node.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + o.dur + 0.02);
}

export interface NoiseOpts {
  dur: number;
  a?: number;
  hold?: number;
  peak?: number;
  filter?: BiquadFilterType;
  /** Süzgeç frekansı ve isteğe bağlı bitiş (üstel kayma). */
  f?: number;
  to?: number;
  q?: number;
  /** Gürültü buffer'ında başlangıç noktası (aynı anda iki gürültü birbirinin kopyası olmasın). */
  offset?: number;
}

/** Süzülmüş gürültü patlaması (rüzgâr, patlama, kayma, hışırtı). */
export function noise(ctx: BaseAudioContext, out: AudioNode, t: number, o: NoiseOpts) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  src.loop = true;
  const g = ctx.createGain();
  envelope(g.gain, t, o.dur, o.peak ?? 1, o.a ?? 0.005, o.hold ?? 0);
  let node: AudioNode = src;
  if (o.filter) {
    const f = ctx.createBiquadFilter();
    f.type = o.filter;
    f.frequency.setValueAtTime(o.f ?? 1000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t + o.dur);
    f.Q.value = o.q ?? 1;
    src.connect(f);
    node = f;
  }
  node.connect(g).connect(out);
  src.start(t, o.offset ?? 0);
  src.stop(t + o.dur + 0.02);
}

/** Müzik notası: MIDI numarası → Hz. */
export const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// ------------------------------------------------------------------ ses bankası (çalma)

export interface PlayOpts {
  /** Göreli ses düzeyi (1 = tarifin normal düzeyi). */
  gain?: number;
  rate?: number;
  /** Bu kadar sn içinde aynı ses tekrar istenirse yeni ses açılmaz, çalan biraz yükselir. */
  gap?: number;
  /** Aynı anda en fazla bu kadar örnek; fazlası en eskisini keser. */
  voices?: number;
  bus?: 'sfx' | 'music';
}

export interface LoopHandle {
  /** Hedef ses düzeyi (0 susar); `tc` geçiş zaman sabiti (sn). */
  level(g: number, tc?: number): void;
  /** Çalma hızı (perde). */
  rate(r: number, tc?: number): void;
  /** Baştan başlat (müzik). */
  restart(): void;
  readonly target: number;
}

interface Voice {
  src: AudioBufferSourceNode;
  g: GainNode;
  base: number;
  at: number;
}

interface LoopState {
  name: string;
  bus: 'sfx' | 'music';
  gain: number;
  rate: number;
  src: AudioBufferSourceNode | null;
  g: GainNode | null;
}

export interface SoundLogEntry {
  name: string;
  /** performance.now() / 1000 */
  t: number;
  /** Yeni ses açılmadı, çalana eklendi. */
  merged?: boolean;
}

/**
 * Bir oyunun ya da platformun sesleri. `enabled` (ayar) ve `unlocked` (kullanıcı etkileşimi)
 * ikisi de doğru olunca AudioContext açılır ve tarifler çizilir; öncesinde hiçbir şey üretilmez.
 */
export class SoundBank {
  ctx: AudioContext | null = null;
  readonly buffers = new Map<string, AudioBuffer>();
  /** Test kancası: son istenen sesler (açıkken; kapalıyken boş kalır). */
  readonly log: SoundLogEntry[] = [];
  readonly counts: Record<string, number> = {};
  readonly merged: Record<string, number> = {};
  /** Çizim süresi (ms), test için. */
  renderMs = 0;
  private master: GainNode | null = null;
  private buses: Record<'sfx' | 'music', GainNode | null> = { sfx: null, music: null };
  private voices = new Map<string, Voice[]>();
  private lastAt = new Map<string, number>();
  private loops: LoopState[] = [];
  private rendering: Promise<void> | null = null;

  constructor(
    private defs: Record<string, SoundDef>,
    private opts: { enabled: boolean; unlocked: boolean; master?: number; music?: number; order?: string[] },
  ) {
    this.ensure();
  }

  get enabled() {
    return this.opts.enabled;
  }
  get unlocked() {
    return this.opts.unlocked;
  }
  /** 'off' (kapalı), 'none' (henüz açılmadı: etkileşim bekleniyor) ya da AudioContext durumu. */
  get state(): 'off' | 'none' | AudioContextState {
    if (!this.opts.enabled) return this.ctx ? 'off' : 'none';
    return this.ctx?.state ?? 'none';
  }
  /** Bütün tarifler çizildi mi. */
  get ready() {
    return this.buffers.size === Object.keys(this.defs).length;
  }

  setEnabled(on: boolean) {
    if (this.opts.enabled === on) return;
    this.opts.enabled = on;
    if (on) this.ensure();
    else {
      this.stopAll();
      void this.ctx?.suspend().catch(() => {});
    }
  }

  /** Kullanıcı etkileşimi oldu: ses açılabilir. */
  unlock() {
    this.opts.unlocked = true;
    this.ensure();
  }

  /** Müzik kanalının düzeyi (efektlere göre). */
  setMusic(g: number, tc = 0.3) {
    this.opts.music = g;
    const b = this.buses.music;
    if (b && this.ctx) b.gain.setTargetAtTime(g, this.ctx.currentTime, tc);
  }

  private ensure() {
    if (!this.opts.enabled || !this.opts.unlocked) return;
    if (!this.ctx) {
      const AC = globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC({ latencyHint: 'interactive' });
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.opts.master ?? 0.8;
      // Tepe sınırlayıcı: üst üste binen seslerde cızırtı olmasın.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -8;
      comp.knee.value = 6;
      comp.ratio.value = 8;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      this.master.connect(comp).connect(ctx.destination);
      for (const b of ['sfx', 'music'] as const) {
        const g = ctx.createGain();
        g.gain.value = b === 'music' ? (this.opts.music ?? 0.3) : 1;
        g.connect(this.master);
        this.buses[b] = g;
      }
      this.renderAll();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  private renderAll() {
    if (this.rendering) return;
    const t0 = performance.now();
    const names = [...new Set([...(this.opts.order ?? []), ...Object.keys(this.defs)])];
    this.rendering = (async () => {
      for (const n of names) {
        try {
          this.buffers.set(n, await renderSound(this.defs[n]));
        } catch (e) {
          console.warn('ses çizilemedi', n, e);
        }
        // Döngü buffer'ı hazırsa bekleyen döngüyü başlat.
        for (const l of this.loops) if (l.name === n) this.attach(l);
      }
      this.renderMs = Math.round(performance.now() - t0);
    })();
  }

  /** Kısa ses çal. Kapalıyken hiçbir şey yapmaz; açılmayı beklerken yalnız kayda geçer. */
  play(name: string, o: PlayOpts = {}) {
    if (!this.opts.enabled) return;
    const now = performance.now() / 1000;
    const gap = o.gap ?? 0.06;
    const last = this.lastAt.get(name) ?? -1;
    const list = this.voices.get(name) ?? [];
    const merge = now - last < gap;
    this.counts[name] = (this.counts[name] ?? 0) + 1;
    this.log.push({ name, t: Math.round(now * 1000) / 1000, ...(merge ? { merged: true } : {}) });
    if (this.log.length > 400) this.log.shift();
    if (merge) {
      this.merged[name] = (this.merged[name] ?? 0) + 1;
      const v = list[list.length - 1];
      if (v && this.ctx) {
        // Birleştirme: yeni ses yok, çalan en fazla 1,6 katına çıkar.
        const g = Math.min(v.base * 1.6, v.g.gain.value * 1.2 + v.base * 0.1);
        v.g.gain.setTargetAtTime(g, this.ctx.currentTime, 0.01);
      }
      return;
    }
    this.lastAt.set(name, now);
    const ctx = this.ctx;
    const buf = this.buffers.get(name);
    const bus = this.buses[o.bus ?? 'sfx'];
    if (!ctx || !buf || !bus || ctx.state !== 'running') return;
    const max = o.voices ?? 3;
    while (list.length >= max) {
      const old = list.shift()!;
      try {
        old.g.gain.setTargetAtTime(0, ctx.currentTime, 0.01);
        old.src.stop(ctx.currentTime + 0.05);
      } catch {
        /* zaten bitti */
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const g = ctx.createGain();
    const base = o.gain ?? 1;
    g.gain.value = base;
    src.connect(g).connect(bus);
    const v: Voice = { src, g, base, at: now };
    list.push(v);
    this.voices.set(name, list);
    src.onended = () => {
      const i = list.indexOf(v);
      if (i >= 0) list.splice(i, 1);
      src.disconnect();
      g.disconnect();
    };
    src.start();
  }

  /** Sürekli ses (motor, kayma, müzik). Hemen döner; buffer hazır olunca çalmaya başlar. */
  loop(name: string, bus: 'sfx' | 'music' = 'sfx'): LoopHandle {
    const l: LoopState = { name, bus, gain: 0, rate: 1, src: null, g: null };
    this.loops.push(l);
    const self = this;
    return {
      get target() {
        return l.gain;
      },
      level(g, tc = 0.08) {
        if (g === l.gain) return;
        l.gain = g;
        if (g > 0 && !l.src) self.attach(l);
        if (l.g && self.ctx) l.g.gain.setTargetAtTime(g, self.ctx.currentTime, tc);
      },
      rate(r, tc = 0.08) {
        if (Math.abs(r - l.rate) < 0.002) return;
        l.rate = r;
        if (l.src && self.ctx) l.src.playbackRate.setTargetAtTime(r, self.ctx.currentTime, tc);
      },
      restart() {
        self.detach(l);
        if (l.gain > 0) self.attach(l);
      },
    };
  }

  private attach(l: LoopState) {
    const ctx = this.ctx;
    const buf = this.buffers.get(l.name);
    const bus = this.buses[l.bus];
    if (!ctx || !buf || !bus || l.src || l.gain <= 0) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = l.rate;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.setTargetAtTime(l.gain, ctx.currentTime, 0.05);
    src.connect(g).connect(bus);
    src.start();
    l.src = src;
    l.g = g;
  }

  private detach(l: LoopState) {
    if (!l.src || !l.g || !this.ctx) return;
    const { src, g } = l;
    g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    src.stop(this.ctx.currentTime + 0.15);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    l.src = l.g = null;
  }

  /** Bütün sesleri kes (kapatma, sayfa değişimi). Döngüler düzeyi 0'a iner. */
  stopAll() {
    for (const l of this.loops) {
      this.detach(l);
      l.gain = 0;
    }
    if (!this.ctx) return;
    for (const list of this.voices.values()) {
      for (const v of list) {
        try {
          v.src.stop();
        } catch {
          /* bitti */
        }
      }
      list.length = 0;
    }
  }
}

/**
 * Sayfadaki ilk kullanıcı etkileşimini bekler (tıklama, dokunma, tuş). Sayfa zaten etkileşim
 * görmüşse hemen çağırır. Dönüş: dinlemeyi bırak.
 */
export function onFirstGesture(fn: () => void): () => void {
  const ua = (navigator as unknown as { userActivation?: { hasBeenActive: boolean } }).userActivation;
  if (ua?.hasBeenActive) {
    queueMicrotask(fn);
    return () => {};
  }
  const evs = ['pointerdown', 'keydown', 'touchend', 'mousedown'] as const;
  let done = false;
  const h = () => {
    if (done) return;
    done = true;
    off();
    fn();
  };
  const off = () => evs.forEach((e) => removeEventListener(e, h, true));
  evs.forEach((e) => addEventListener(e, h, true));
  return off;
}

// ------------------------------------------------------------------ müzik parçaları (davul)

/** Yumuşak davul vuruşu (kick). */
export function kick(ctx: BaseAudioContext, out: AudioNode, t: number, peak = 1) {
  tone(ctx, out, t, { f: 150, to: 42, dur: 0.28, peak, a: 0.002 });
}
/** Hi-hat / shaker. */
export function hat(ctx: BaseAudioContext, out: AudioNode, t: number, peak = 0.3, dur = 0.05) {
  noise(ctx, out, t, { dur, peak, filter: 'highpass', f: 7000, a: 0.001, offset: (t * 7.31) % 1.5 });
}
/** Trampet. */
export function snare(ctx: BaseAudioContext, out: AudioNode, t: number, peak = 0.5) {
  noise(ctx, out, t, { dur: 0.18, peak, filter: 'bandpass', f: 1900, q: 0.7, a: 0.001, offset: (t * 3.17) % 1.5 });
  tone(ctx, out, t, { type: 'triangle', f: 230, to: 160, dur: 0.1, peak: peak * 0.6 });
}
