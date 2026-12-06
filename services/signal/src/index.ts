// Eşleştirme + aktarım sunucusu. Her oda bir Durable Object.
// - Host: /ws/host  → yeni oda kodu alır.
// - Kumanda: /ws/c/KOD?pid=..&name=..
// Mesajlar: WebRTC sinyali (sig) ve P2P yokken oyun/platform mesajları (m) aynen iletilir.
// Statik dosyalar (platform + oyunlar) aynı Worker'dan servis edilir.

import { DurableObject } from 'cloudflare:workers';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  ASSETS?: Fetcher;
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const randomCode = () =>
  Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === '/ws/host') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket bekleniyor', { status: 426 });
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        const u = new URL(req.url);
        u.searchParams.set('role', 'host');
        u.searchParams.set('code', code);
        const res = await env.ROOM.get(env.ROOM.idFromName(code)).fetch(new Request(u, req));
        if (res.status === 101) return res;
      }
      return new Response('oda açılamadı', { status: 503 });
    }

    const m = url.pathname.match(/^\/ws\/c\/([A-Z]{4})$/);
    if (m) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket bekleniyor', { status: 426 });
      const u = new URL(req.url);
      u.searchParams.set('role', 'c');
      return env.ROOM.get(env.ROOM.idFromName(m[1])).fetch(new Request(u, req));
    }

    if (env.ASSETS) {
      if (url.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', url), req));
      return env.ASSETS.fetch(req);
    }
    return new Response('bulunamadı', { status: 404 });
  },
};

interface Attachment {
  role: 'host' | 'c';
  pid?: string;
  name?: string;
  replaced?: boolean;
}

const clean = (s: string | null, max: number) =>
  (s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

export class Room extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const role = url.searchParams.get('role');
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (role === 'host') {
      if (this.ctx.getWebSockets('host').length) return new Response('dolu', { status: 409 });
      this.ctx.acceptWebSocket(server, ['host']);
      server.serializeAttachment({ role: 'host' } satisfies Attachment);
      server.send(JSON.stringify({ ev: 'room', code: url.searchParams.get('code') }));
      return new Response(null, { status: 101, webSocket: client });
    }

    const pid = clean(url.searchParams.get('pid'), 40);
    const name = clean(url.searchParams.get('name'), 16) || 'Oyuncu';
    const host = this.ctx.getWebSockets('host')[0];
    this.ctx.acceptWebSocket(server, ['c', `c:${pid}`]);
    if (!host || !pid) {
      server.serializeAttachment({ role: 'c', replaced: true } satisfies Attachment);
      server.send(JSON.stringify({ ev: 'noroom' }));
      server.close(4004, 'noroom');
      return new Response(null, { status: 101, webSocket: client });
    }
    // Aynı oyuncu yeniden bağlanıyorsa eski bağlantıyı kapat.
    for (const old of this.ctx.getWebSockets(`c:${pid}`)) {
      if (old === server) continue;
      old.serializeAttachment({ ...(old.deserializeAttachment() as Attachment), replaced: true });
      try {
        old.close(4000, 'replaced');
      } catch {
        /* zaten kapalı */
      }
    }
    server.serializeAttachment({ role: 'c', pid, name } satisfies Attachment);
    host.send(JSON.stringify({ ev: 'join', pid, name }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string' || data[0] !== '{') return;
    const a = ws.deserializeAttachment() as Attachment;
    if (a.role === 'host') {
      let msg: { to?: string };
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      const to = msg.to;
      delete msg.to;
      const out = JSON.stringify(msg);
      const targets = to === '*' ? this.ctx.getWebSockets('c') : this.ctx.getWebSockets(`c:${to}`);
      for (const t of targets) {
        if ((t.deserializeAttachment() as Attachment).replaced) continue;
        try {
          t.send(out);
        } catch {
          /* kapanıyor */
        }
      }
    } else if (!a.replaced && a.pid) {
      const host = this.ctx.getWebSockets('host')[0];
      // {"from":"pid", ...gelen alanlar}
      host?.send(`{"from":${JSON.stringify(a.pid)},${data.slice(1)}`);
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    this.gone(ws);
    try {
      ws.close(code === 1005 ? 1000 : code, 'bye');
    } catch {
      /* zaten kapalı */
    }
  }

  async webSocketError(ws: WebSocket) {
    this.gone(ws);
  }

  private gone(ws: WebSocket) {
    const a = ws.deserializeAttachment() as Attachment;
    if (a.role === 'host') {
      for (const c of this.ctx.getWebSockets('c')) {
        try {
          c.send(JSON.stringify({ ev: 'closed' }));
          c.close(4001, 'host gone');
        } catch {
          /* yoksay */
        }
      }
    } else if (!a.replaced && a.pid) {
      a.replaced = true;
      ws.serializeAttachment(a);
      this.ctx.getWebSockets('host')[0]?.send(JSON.stringify({ ev: 'leave', pid: a.pid }));
    }
  }
}
