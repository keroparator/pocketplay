// Bağlantı katmanı. Sıra: P2P (WebRTC, aynı ağ ya da STUN ile internet) → WebSocket aktarımı.
// P2P kurulana kadar ve kurulamazsa her şey eşleştirme sunucusu üzerinden aktarılır.
// TURN eklemek için ICE listesine bir sunucu eklemek yeterli.

import type { CtrlMsg, HostMsg, LinkKind, SigData } from '@pocketplay/protocol';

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
    const off = await this.pc.createOffer();
    await this.pc.setLocalDescription(off);
    if (this.pc.localDescription) this.o.sig({ sdp: this.pc.localDescription.toJSON() });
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

export interface HostHandlers {
  room(code: string): void;
  join(pid: string, name: string): void;
  leave(pid: string): void;
  msg(pid: string, m: CtrlMsg): void;
  link(pid: string, k: LinkKind): void;
  rtt(pid: string, ms: number): void;
  closed(): void;
}

export class HostNet {
  private ws!: WebSocket;
  private links = new Map<string, Link>();
  private rtts = new Map<string, number>();

  constructor(private h: HostHandlers) {
    this.ws = new WebSocket(wsUrl('/ws/host'));
    this.ws.onmessage = (e) => {
      try {
        this.onSignal(JSON.parse(e.data as string));
      } catch {
        /* yoksay */
      }
    };
    this.ws.onclose = () => this.h.closed();
    setInterval(() => this.ping(), 1000);
  }

  private onSignal(m: any) {
    if (m.ev === 'room') {
      this.h.room(m.code);
    } else if (m.ev === 'join') {
      const pid: string = m.pid;
      this.links.get(pid)?.close();
      const link = new Link({
        initiator: true,
        sig: (d) => this.raw({ to: pid, sig: d }),
        relay: (x) => this.raw({ to: pid, m: x }),
        msg: (x) => this.onMsg(pid, x as CtrlMsg),
        kind: (k) => this.h.link(pid, k),
      });
      this.links.set(pid, link);
      this.h.join(pid, m.name);
    } else if (m.ev === 'leave') {
      this.links.get(m.pid)?.close();
      this.links.delete(m.pid);
      this.rtts.delete(m.pid);
      this.h.leave(m.pid);
    } else if (m.from) {
      if (m.sig) void this.links.get(m.from)?.handle(m.sig);
      if (m.m) this.onMsg(m.from, m.m);
    }
  }

  private onMsg(pid: string, m: CtrlMsg) {
    if (m.t === 'po') {
      const sample = performance.now() - m.ts;
      const prev = this.rtts.get(pid);
      const v = prev == null ? sample : prev * 0.7 + sample * 0.3;
      this.rtts.set(pid, v);
      this.h.rtt(pid, Math.round(v));
      return;
    }
    this.h.msg(pid, m);
  }

  send(pid: string, m: HostMsg, fast = false) {
    this.links.get(pid)?.send(m, fast);
  }

  private raw(o: unknown) {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o));
  }

  private ping() {
    const ts = performance.now();
    for (const link of this.links.values()) link.send({ t: 'pi', ts } satisfies HostMsg, true);
  }
}

// ---------------------------------------------------------------- Kumanda

export type ControllerStatus = 'connecting' | 'open' | 'reconnecting' | 'noroom' | 'closed';

export interface ControllerHandlers {
  msg(m: HostMsg): void;
  link(k: LinkKind): void;
  status(s: ControllerStatus): void;
}

export class ControllerNet {
  kind: LinkKind = 'connecting';
  private ws?: WebSocket;
  private link?: Link;
  private dead = false;
  private retries = 0;
  private fastQueued: unknown = null;
  private fastTimer: ReturnType<typeof setTimeout> | null = null;
  private lastFast = 0;
  private p2pOk = typeof RTCPeerConnection !== 'undefined';

  constructor(
    private code: string,
    private pid: string,
    private name: string,
    private h: ControllerHandlers,
  ) {
    this.connect();
  }

  private connect() {
    this.h.status(this.retries ? 'reconnecting' : 'connecting');
    const q = new URLSearchParams({ pid: this.pid, name: this.name });
    const ws = new WebSocket(wsUrl(`/ws/c/${this.code}?${q}`));
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
      this.h.status('open');
    };
    ws.onmessage = (e) => {
      let m: any;
      try {
        m = JSON.parse(e.data as string);
      } catch {
        return;
      }
      if (m.ev === 'noroom' || m.ev === 'closed') {
        this.dead = true;
        this.h.status(m.ev);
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
      if (this.retries > 30) {
        this.h.status('closed');
        return;
      }
      setTimeout(() => this.connect(), Math.min(500 * this.retries, 4000));
    };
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
    // Aktarımda hızlı mesajları birleştir: en yenisi kazanır, en fazla 20 Hz.
    const now = performance.now();
    if (now - this.lastFast >= RELAY_FAST_INTERVAL_MS && !this.fastTimer) {
      this.lastFast = now;
      this.raw({ m });
      return;
    }
    this.fastQueued = m;
    if (!this.fastTimer) {
      this.fastTimer = setTimeout(() => {
        this.fastTimer = null;
        this.lastFast = performance.now();
        if (this.fastQueued) this.raw({ m: this.fastQueued });
        this.fastQueued = null;
      }, RELAY_FAST_INTERVAL_MS);
    }
  }

  private raw(o: unknown) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(o));
  }
}
