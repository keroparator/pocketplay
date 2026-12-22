// Bağlantı katmanı. Sıra: P2P (WebRTC, aynı ağ ya da STUN ile internet) → WebSocket aktarımı.
// P2P kurulana kadar ve kurulamazsa her şey eşleştirme sunucusu üzerinden aktarılır.
// TURN eklemek için ICE listesine bir sunucu eklemek yeterli.

import { KEEPALIVE_MS, KEEPALIVE_PING, type CtrlMsg, type HostMsg, type LinkKind, type SigData } from '@pocketplay/protocol';

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] },
];

const P2P_TIMEOUT_MS = 7000;
const RELAY_FAST_INTERVAL_MS = 50; // aktarımda hızlı kanal en fazla 20 Hz

export function wsUrl(path: string): string {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}${path}`;
}

interface LinkOpts {
  initiator: boolean;
  sig(d: SigData): void;
  relay(m: unknown): void;
  msg(m: unknown): void;
  kind(k: LinkKind): void;
}

/** Tek bir host↔kumanda bağlantısı: iki veri kanalı + aktarım yedeği. */
export class Link {
  kind: LinkKind = 'connecting';
  private pc: RTCPeerConnection;
  private rel?: RTCDataChannel;
  private fast?: RTCDataChannel;
  private pending: RTCIceCandidateInit[] = [];
  private timer: ReturnType<typeof setTimeout>;
  private closed = false;

  constructor(private o: LinkOpts) {
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc.onicecandidate = (e) => {
      if (e.candidate) o.sig({ ice: e.candidate.toJSON() });
    };
    this.pc.onconnectionstatechange = () => {
      const s = this.pc.connectionState;
      if (s === 'failed' || s === 'closed' || s === 'disconnected') this.setKind('relay');
      else if (s === 'connected') this.checkOpen();
    };
    if (o.initiator) {
      this.bind(this.pc.createDataChannel('rel', { ordered: true }));
      this.bind(this.pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
      void this.offer();
    } else {
      this.pc.ondatachannel = (e) => this.bind(e.channel);
    }
    this.timer = setTimeout(() => {
      if (this.kind === 'connecting') this.setKind('relay');
    }, P2P_TIMEOUT_MS);
  }

  private bind(ch: RTCDataChannel) {
    if (ch.label === 'rel') this.rel = ch;
    else this.fast = ch;
    ch.onopen = () => this.checkOpen();
    ch.onclose = () => {
      if (this.kind === 'p2p') this.setKind('relay');
    };
    ch.onmessage = (e) => {
      try {
        this.o.msg(JSON.parse(e.data as string));
      } catch {
        /* bozuk paket */
      }
    };
  }

  private checkOpen() {
    if (this.rel?.readyState === 'open' && this.fast?.readyState === 'open') this.setKind('p2p');
  }

  private setKind(k: LinkKind) {
    if (this.closed || this.kind === k) return;
    this.kind = k;
    this.o.kind(k);
  }

  private async offer() {
    try {
      const off = await this.pc.createOffer();
      await this.pc.setLocalDescription(off);
      if (this.pc.localDescription) this.o.sig({ sdp: this.pc.localDescription.toJSON() });
    } catch (err) {
      // Teklif hazırlanırken bağlantı kapatıldıysa (ör. oda dolu) sorun değil.
      if (!this.closed) console.warn('[net] teklif oluşturulamadı', err);
    }
  }

  async handle(d: SigData) {
    try {
      if (d.sdp) {
        await this.pc.setRemoteDescription(d.sdp);
        for (const c of this.pending.splice(0)) await this.pc.addIceCandidate(c);
        if (d.sdp.type === 'offer') {
          const ans = await this.pc.createAnswer();
          await this.pc.setLocalDescription(ans);
          if (this.pc.localDescription) this.o.sig({ sdp: this.pc.localDescription.toJSON() });
        }
      } else if (d.ice) {
        if (this.pc.remoteDescription) await this.pc.addIceCandidate(d.ice);
        else this.pending.push(d.ice);
      }
    } catch (err) {
      console.warn('[net] sinyal işlenemedi', err);
    }
  }

  /** P2P açıksa veri kanalından, değilse aktarım üzerinden gönderir. */
  send(m: unknown, fast = false) {
    const ch = fast ? this.fast : this.rel;
    if (this.kind === 'p2p' && ch?.readyState === 'open') {
      try {
        ch.send(JSON.stringify(m));
        return;
      } catch {
        /* aktarıma düş */
      }
    }
    this.o.relay(m);
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.pc.close();
  }
}

// ---------------------------------------------------------------- Host

export type HostStatus = 'connecting' | 'open' | 'reconnecting';

export interface RoomInfo {
  code: string;
  key: string;
}

export interface HostHandlers {
  /** Oda hazır. resumed=true ise kopma sonrası aynı odaya dönüldü. */
  room(code: string, key: string, resumed: boolean): void;
  /** color: kumandanın kayıtlı renk tercihi (yoksa undefined). */
  join(pid: string, name: string, color?: string): void;
  leave(pid: string): void;
  msg(pid: string, m: CtrlMsg): void;
  link(pid: string, k: LinkKind): void;
  /** ms: yumuşatılmış gecikme (gösterim), raw: son ham ölçüm (grafik/jitter). */
  rtt(pid: string, ms: number, raw: number): void;
  /** Sunucu bağlantısının durumu (koparsa kendi kendine yeniden bağlanır). */
  status(s: HostStatus): void;
  /** Oda geri alınamadı (süre doldu); sayfa yeni oda açmalı. */
  lost(): void;
}

/**
 * Ana ekran ağı. Sunucu bağlantısı koparsa aynı odaya (kod + anahtar) geri bağlanır;
 * P2P kanalları bu sırada çalışmaya devam eder.
 */
export class HostNet {
  private ws?: WebSocket;
  private links = new Map<string, Link>();
  private names = new Map<string, string>();
  /** Sunucu bağlantısı kopmuş ama P2P'si süren kumandalar: P2P de düşene kadar ayrılmış sayılmaz. */
  private gone = new Set<string>();
  private rtts = new Map<string, number>();
  private room: RoomInfo | null;
  private retries = 0;
  private pingTimer: ReturnType<typeof setInterval>;
  private dead = false;

  constructor(
    private h: HostHandlers,
    resume: RoomInfo | null = null,
  ) {
    this.room = resume;
    this.connect();
    this.pingTimer = setInterval(() => this.ping(), 1000);
    setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(KEEPALIVE_PING);
    }, KEEPALIVE_MS);
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.ws?.readyState === WebSocket.CLOSED) this.reconnectNow();
      });
  }

  get code() {
    return this.room?.code ?? '';
  }

  /** Ping sıklığı (test modunda daha sık). */
  setPingInterval(ms: number) {
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => this.ping(), ms);
  }

  private connect() {
    if (this.dead) return;
    this.h.status(this.retries ? 'reconnecting' : 'connecting');
    const q = this.room ? `?${new URLSearchParams({ code: this.room.code, key: this.room.key })}` : '';
    const ws = new WebSocket(wsUrl(`/ws/host${q}`));
    this.ws = ws;
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      let m: any;
      try {
        m = JSON.parse(e.data as string);
      } catch {
        return; // 'pong'
      }
      this.onSignal(m);
    };
    ws.onclose = () => {
      if (ws !== this.ws || this.dead) return;
      this.retries++;
      this.h.status('reconnecting');
      setTimeout(() => {
        if (ws === this.ws) this.connect();
      }, Math.min(400 * this.retries, 3000));
    };
  }

  private reconnectNow() {
    this.retries = Math.max(1, this.retries);
    this.connect();
  }

  private onSignal(m: any) {
    if (m.ev === 'room') {
      this.retries = 0;
      this.room = { code: m.code, key: m.key };
      this.h.status('open');
      this.h.room(m.code, m.key, !!m.resumed);
      if (m.resumed) {
        // Sunucunun bildiği kumandalarla eşitle: kopukken gidenler ayrılır, gelenler katılır.
        const live = new Map<string, { name: string; color?: string }>((m.pids ?? []).map((x: any) => [x.pid, x]));
        for (const pid of [...this.links.keys()]) if (!live.has(pid)) this.lost(pid);
        for (const [pid, { name, color }] of live) {
          this.gone.delete(pid); // biz kopukken sunucuya geri dönmüş olabilir
          if (!this.links.has(pid)) this.add(pid, name, color);
          else if (this.links.get(pid)!.kind !== 'p2p') this.relink(pid);
        }
      }
    } else if (m.ev === 'noroom') {
      // Oda süresi dolmuş: yenisini açtır.
      this.dead = true;
      this.h.lost();
    } else if (m.ev === 'join') {
      this.add(m.pid, m.name, typeof m.color === 'string' ? m.color : undefined);
    } else if (m.ev === 'leave') {
      this.lost(m.pid);
    } else if (m.from) {
      if (m.sig) void this.links.get(m.from)?.handle(m.sig);
      if (m.m) this.onMsg(m.from, m.m);
    }
  }

  private newLink(pid: string) {
    this.links.get(pid)?.close();
    const link = new Link({
      initiator: true,
      sig: (d) => this.raw({ to: pid, sig: d }),
      relay: (x) => this.raw({ to: pid, m: x }),
      msg: (x) => this.onMsg(pid, x as CtrlMsg),
      kind: (k) => {
        if (k !== 'p2p' && this.gone.has(pid)) this.drop(pid);
        else this.h.link(pid, k);
      },
    });
    this.links.set(pid, link);
  }

  private add(pid: string, name: string, color?: string) {
    this.gone.delete(pid);
    this.newLink(pid);
    this.names.set(pid, name);
    this.h.join(pid, name, color);
  }

  /** Kumandanın sunucu bağlantısı gitti. P2P sürüyorsa oyun oradan devam eder, telefon arkada yeniden bağlanır. */
  private lost(pid: string) {
    if (this.links.get(pid)?.kind === 'p2p') this.gone.add(pid);
    else this.drop(pid);
  }

  private drop(pid: string) {
    this.gone.delete(pid);
    this.links.get(pid)?.close();
    this.links.delete(pid);
    this.rtts.delete(pid);
    this.names.delete(pid);
    this.h.leave(pid);
  }

  /** P2P'yi baştan kur (kumanda arka plandan dönünce vb.). */
  relink(pid: string) {
    if (!this.links.has(pid)) return;
    this.newLink(pid);
    this.h.link(pid, 'connecting');
  }

  /**
   * Oyuncuyu odadan çıkar. leave olayı gelmez; çağıran oyuncuyu kendisi siler.
   * full: oda dolu olduğu için alınmadı (telefon "Odadan çıkarıldın" yerine "Oda dolu" gösterir).
   */
  kick(pid: string, full = false) {
    this.raw({ kick: pid, full });
    this.gone.delete(pid);
    this.links.get(pid)?.close();
    this.links.delete(pid);
    this.rtts.delete(pid);
    this.names.delete(pid);
  }

  private onMsg(pid: string, m: CtrlMsg) {
    if (m.t === 'po') {
      const sample = performance.now() - m.ts;
      const prev = this.rtts.get(pid);
      const v = prev == null ? sample : prev * 0.7 + sample * 0.3;
      this.rtts.set(pid, v);
      this.h.rtt(pid, Math.round(v), Math.round(sample));
      return;
    }
    if (m.t === 'relink') {
      this.relink(pid);
      return;
    }
    this.h.msg(pid, m);
  }

  /** Son ölçülen ham olmayan (yumuşatılmış) gecikme. */
  rttOf(pid: string): number | null {
    const v = this.rtts.get(pid);
    return v == null ? null : Math.round(v);
  }

  linkOf(pid: string): LinkKind {
    return this.links.get(pid)?.kind ?? 'connecting';
  }

  send(pid: string, m: HostMsg, fast = false) {
    this.links.get(pid)?.send(m, fast);
  }

  private raw(o: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o));
  }

  private ping() {
    const ts = performance.now();
    for (const link of this.links.values()) link.send({ t: 'pi', ts } satisfies HostMsg, true);
  }
}

// ---------------------------------------------------------------- Kumanda

export type ControllerStatus =
  | 'connecting'
  | 'open'
  | 'reconnecting'
  /** Ana ekran koptu, geri dönmesi bekleniyor (oda açık). */
  | 'hostaway'
  | 'noroom'
  | 'closed'
  | 'kicked'
  | 'full'
  | 'nametaken';

export interface ControllerHandlers {
  msg(m: HostMsg): void;
  link(k: LinkKind): void;
  status(s: ControllerStatus): void;
}

/** Katılmadan önce oda/isim kontrolü. Ağ hatasında ok=true döner (asıl kontrol bağlanırken). */
export async function checkRoom(code: string, name = '', pid = ''): Promise<{ ok: boolean; nameTaken: boolean }> {
  try {
    const q = new URLSearchParams({ name, pid });
    const res = await fetch(`/api/room/${encodeURIComponent(code)}?${q}`, { cache: 'no-store' });
    if (!res.ok) return { ok: true, nameTaken: false };
    return (await res.json()) as { ok: boolean; nameTaken: boolean };
  } catch {
    return { ok: true, nameTaken: false };
  }
}

const FINAL: ControllerStatus[] = ['noroom', 'closed', 'kicked', 'full', 'nametaken'];

export class ControllerNet {
  kind: LinkKind = 'connecting';
  status: ControllerStatus = 'connecting';
  private ws?: WebSocket;
  private link?: Link;
  private dead = false;
  private retries = 0;
  private fastQueued = new Map<string, CtrlMsg>();
  private fastTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFast = 0;
  private p2pOk = typeof RTCPeerConnection !== 'undefined';
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private kaTimer: ReturnType<typeof setInterval>;
  private onVis = () => {
    if (document.visibilityState === 'visible') this.resume();
  };

  constructor(
    private code: string,
    private pid: string,
    private name: string,
    private h: ControllerHandlers,
    /** Kayıtlı renk tercihi (#rrggbb); her (yeniden) bağlanmada sunucu üzerinden host'a gider. */
    public color = '',
  ) {
    this.connect();
    this.kaTimer = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(KEEPALIVE_PING);
    }, KEEPALIVE_MS);
    document.addEventListener('visibilitychange', this.onVis);
    window.addEventListener('online', this.onVis);
    window.addEventListener('pageshow', this.onVis);
  }

  private setStatus(s: ControllerStatus) {
    this.status = s;
    this.h.status(s);
  }

  private connect() {
    if (this.dead) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.setStatus(this.retries ? 'reconnecting' : 'connecting');
    const q = new URLSearchParams({ pid: this.pid, name: this.name });
    if (this.color) q.set('color', this.color);
    const ws = new WebSocket(wsUrl(`/ws/c/${this.code}?${q}`));
    this.ws = ws;
    ws.onopen = () => {
      if (ws !== this.ws) return;
      this.retries = 0;
      this.setStatus('open');
      // WebRTC yoksa baştan aktarımdayız (rozet "Bağlanıyor"da kalmasın).
      if (!this.p2pOk) this.setKind('relay');
    };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      let m: any;
      try {
        m = JSON.parse(e.data as string);
      } catch {
        return; // 'pong'
      }
      if (m.ev) {
        if (m.ev === 'hostaway') this.setStatus('hostaway');
        else if (m.ev === 'hostback') this.setStatus('open');
        else if (FINAL.includes(m.ev)) this.finish(m.ev);
        return;
      }
      if (m.sig && this.p2pOk) {
        try {
          if (!this.link || m.sig.sdp?.type === 'offer') this.newLink();
          void this.link!.handle(m.sig);
        } catch {
          // WebRTC yok/engelli: aktarımda kal.
          this.p2pOk = false;
          this.setKind('relay');
        }
      }
      if (m.m) this.onMsg(m.m as HostMsg);
    };
    ws.onclose = () => {
      if (this.dead || ws !== this.ws) return;
      this.retries++;
      if (this.retries > 40 && this.kind !== 'p2p') {
        // Uzun süre bağlanamadı (P2P sürüyorsa oyun da sürer, denemeye devam); sayfa görünür olunca resume() yeniden dener.
        this.setStatus('closed');
        return;
      }
      this.setStatus('reconnecting');
      this.retryTimer = setTimeout(() => this.connect(), Math.min(500 * this.retries, 4000));
    };
  }

  private finish(s: ControllerStatus) {
    this.close();
    this.link = undefined;
    this.setStatus(s);
  }

  /**
   * Telefon arka plandan / ağ kesintisinden dönünce çağrılır (kendisi de dinler):
   * sunucu bağlantısı kapalıysa hemen yeniden bağlanır, P2P düşmüşse yeniden kurdurur.
   */
  resume() {
    if (this.dead) return;
    const ws = this.ws;
    if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
      this.retries = Math.max(1, Math.min(this.retries, 1));
      this.connect();
      return;
    }
    if (ws.readyState === WebSocket.OPEN && this.p2pOk && this.kind === 'relay') this.raw({ m: { t: 'relink' } satisfies CtrlMsg });
  }

  /** Bağlantıyı kalıcı kapat (sayfadan ayrılma). */
  close() {
    this.dead = true;
    clearInterval(this.kaTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    document.removeEventListener('visibilitychange', this.onVis);
    window.removeEventListener('online', this.onVis);
    window.removeEventListener('pageshow', this.onVis);
    this.link?.close();
    try {
      this.ws?.close();
    } catch {
      /* yoksay */
    }
  }

  private newLink() {
    this.link?.close();
    this.setKind('connecting');
    this.link = new Link({
      initiator: false,
      sig: (d) => this.raw({ sig: d }),
      relay: (x) => this.raw({ m: x }),
      msg: (x) => this.onMsg(x as HostMsg),
      kind: (k) => this.setKind(k),
    });
  }

  private setKind(k: LinkKind) {
    this.kind = k;
    this.h.link(k);
  }

  private onMsg(m: HostMsg) {
    if (m.t === 'pi') {
      this.send({ t: 'po', ts: m.ts }, true);
      return;
    }
    this.h.msg(m);
  }

  send(m: CtrlMsg, fast = false) {
    if (this.link && this.kind === 'p2p') {
      this.link.send(m, fast);
      return;
    }
    if (!fast) {
      this.raw({ m });
      return;
    }
    // Aktarımda hızlı mesajları birleştir: her tür için en yenisi kazanır, en fazla 20 Hz.
    // (Tür başına: pad paketi aynı pencereye düşen ping cevabını ya da tersini ezmesin.)
    const now = performance.now();
    if (now - this.lastFast >= RELAY_FAST_INTERVAL_MS && !this.fastTimer) {
      this.lastFast = now;
      this.raw({ m });
      return;
    }
    this.fastQueued.set(m.t, m);
    if (!this.fastTimer) {
      this.fastTimer = setTimeout(() => {
        this.fastTimer = null;
        this.lastFast = performance.now();
        for (const q of this.fastQueued.values()) this.raw({ m: q });
        this.fastQueued.clear();
      }, Math.max(0, RELAY_FAST_INTERVAL_MS - (now - this.lastFast)));
    }
  }

  private raw(o: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o));
  }
}
