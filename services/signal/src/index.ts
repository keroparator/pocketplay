// Eşleştirme + aktarım sunucusu. Her oda bir Durable Object.
// - Host (yeni oda):   /ws/host                → 4 haneli PIN + gizli anahtar alır.
// - Host (geri dönüş): /ws/host?code=1234&key=… → aynı odaya yeniden bağlanır.
// - Kumanda:           /ws/c/1234?pid=..&name=..&color=%23rrggbb  (color: kayıtlı renk tercihi, isteğe bağlı)
// - Kontrol:           /api/room/1234?name=..&pid=..  → { ok, nameTaken }
// Mesajlar: WebRTC sinyali (sig) ve P2P yokken oyun/platform mesajları (m) aynen iletilir.
// Host koparsa oda HOST_GRACE_MS boyunca açık kalır; kumandalar bağlı bekler.
// Bağlantıyı canlı tutmak için istemciler 'ping' yollar, DO uyanmadan 'pong' döner
// (Cloudflare boşta duran WebSocket'i ~100 sn'de kesiyordu).
// Statik dosyalar (platform + oyunlar) aynı Worker'dan servis edilir; dosyası olan yol Worker'a
// hiç gelmez (version.json dahil; varsayılan başlık max-age=0, must-revalidate).

import { DurableObject } from 'cloudflare:workers';

export interface Env {
  ROOM: DurableObjectNamespace<Room>;
  ASSETS?: Fetcher;
}

const HOST_GRACE_MS = 60_000;
const CODE = /^\d{4}$/;

const randomCode = () => String(Math.floor(Math.random() * 10_000)).padStart(4, '0');
const randomKey = () => crypto.randomUUID().replace(/-/g, '');
const nameKey = (s: string) => s.trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ');

const roomStub = (env: Env, code: string) => env.ROOM.get(env.ROOM.idFromName(code));

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === '/ws/host') {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket bekleniyor', { status: 426 });
      const resumeCode = url.searchParams.get('code') ?? '';
      if (CODE.test(resumeCode) && url.searchParams.get('key')) {
        const u = new URL(req.url);
        u.searchParams.set('role', 'host');
        return roomStub(env, resumeCode).fetch(new Request(u, req));
      }
      for (let i = 0; i < 12; i++) {
        const code = randomCode();
        const u = new URL(req.url);
        u.searchParams.set('role', 'host');
        u.searchParams.set('code', code);
        u.searchParams.delete('key');
        const res = await roomStub(env, code).fetch(new Request(u, req));
        if (res.status === 101) return res;
      }
      return new Response('oda açılamadı', { status: 503 });
    }

    const c = url.pathname.match(/^\/ws\/c\/(\d{4})$/);
    if (c) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket bekleniyor', { status: 426 });
      const u = new URL(req.url);
      u.searchParams.set('role', 'c');
      return roomStub(env, c[1]).fetch(new Request(u, req));
    }

    const chk = url.pathname.match(/^\/api\/room\/(\d{4})$/);
    if (chk) {
      const u = new URL(req.url);
      u.searchParams.set('role', 'check');
      return roomStub(env, chk[1]).fetch(new Request(u));
    }
    if (url.pathname.startsWith('/api/room/')) return json({ ok: false, nameTaken: false });

    if (env.ASSETS) {
      if (url.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', url), req));
      if (url.pathname === '/play' || url.pathname === '/play/')
        return env.ASSETS.fetch(new Request(new URL('/play.html', url), req));
      return env.ASSETS.fetch(req);
    }
    return new Response('bulunamadı', { status: 404 });
  },
};

interface Attachment {
  role: 'host' | 'c';
  pid?: string;
  name?: string;
  /** Kumandanın kayıtlı renk tercihi (host en yakın boş rengi verir). */
  color?: string;
  replaced?: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;

const clean = (s: string | null, max: number) =>
  (s ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);

export class Room extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  /** Şu an geçerli host bağlantısı (yerine yenisi gelenler hariç). */
  private host(): WebSocket | undefined {
    return this.ctx
      .getWebSockets('host')
      .find((ws) => !(ws.deserializeAttachment() as Attachment).replaced);
  }

  /** Yaşayan (yerine yenisi gelmemiş) kumanda bağlantıları. */
  private live(): { ws: WebSocket; a: Attachment }[] {
    return this.ctx
      .getWebSockets('c')
      .map((ws) => ({ ws, a: ws.deserializeAttachment() as Attachment }))
      .filter(({ a }) => !a.replaced && a.pid);
  }

  private nameTaken(name: string, pid: string): boolean {
    const k = nameKey(name);
    return this.live().some(({ a }) => a.pid !== pid && nameKey(a.name ?? '') === k);
  }

  private reject(server: WebSocket, client: WebSocket, ev: string, code: number) {
    this.ctx.acceptWebSocket(server, ['dead']);
    server.serializeAttachment({ role: 'c', replaced: true } satisfies Attachment);
    server.send(JSON.stringify({ ev }));
    server.close(code, ev);
    return new Response(null, { status: 101, webSocket: client });
  }

  private trySend(ws: WebSocket, s: string) {
    try {
      ws.send(s);
    } catch {
      /* kapanıyor */
    }
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const role = url.searchParams.get('role');
    const key = (await this.ctx.storage.get<string>('key')) ?? null;

    if (role === 'check') {
      const name = clean(url.searchParams.get('name'), 16);
      const pid = clean(url.searchParams.get('pid'), 40);
      return json({ ok: !!key, nameTaken: !!key && !!name && this.nameTaken(name, pid) });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    if (role === 'host') {
      const code = url.searchParams.get('code') ?? '';
      const resumeKey = url.searchParams.get('key');
      if (resumeKey) {
        if (!key || resumeKey !== key) {
          this.ctx.acceptWebSocket(server, ['dead']);
          server.serializeAttachment({ role: 'host', replaced: true } satisfies Attachment);
          server.send('{"ev":"noroom"}');
          server.close(4004, 'noroom');
          return new Response(null, { status: 101, webSocket: client });
        }
        // Anahtar sahipliği kanıtlar: varsa eski (kopuk sanılan) host bağlantısını devral.
        for (const old of this.ctx.getWebSockets('host')) {
          old.serializeAttachment({ role: 'host', replaced: true } satisfies Attachment);
          try {
            old.close(4000, 'replaced');
          } catch {
            /* yoksay */
          }
        }
        await this.ctx.storage.deleteAlarm();
        this.ctx.acceptWebSocket(server, ['host']);
        server.serializeAttachment({ role: 'host' } satisfies Attachment);
        const pids = this.live().map(({ a }) => ({ pid: a.pid!, name: a.name ?? 'Oyuncu', color: a.color }));
        server.send(JSON.stringify({ ev: 'room', code, key, resumed: true, pids }));
        for (const { ws } of this.live()) this.trySend(ws, '{"ev":"hostback"}');
        return new Response(null, { status: 101, webSocket: client });
      }
      // Yeni oda: kod boş olmalı. Host'u ve bekleyen alarmı olmayan anahtar sahipsiz kalmıştır.
      if (this.host()) return new Response('dolu', { status: 409 });
      if (key) {
        if ((await this.ctx.storage.getAlarm()) != null) return new Response('dolu', { status: 409 });
        await this.ctx.storage.deleteAll();
      }
      const newKey = randomKey();
      await this.ctx.storage.put('key', newKey);
      this.ctx.acceptWebSocket(server, ['host']);
      server.serializeAttachment({ role: 'host' } satisfies Attachment);
      server.send(JSON.stringify({ ev: 'room', code, key: newKey, resumed: false, pids: [] }));
      return new Response(null, { status: 101, webSocket: client });
    }

    const pid = clean(url.searchParams.get('pid'), 40);
    const name = clean(url.searchParams.get('name'), 16) || 'Oyuncu';
    const pc = url.searchParams.get('color') ?? '';
    const color = HEX.test(pc) ? pc.toLowerCase() : undefined;
    if (!key || !pid) return this.reject(server, client, 'noroom', 4004);
    if (this.nameTaken(name, pid)) return this.reject(server, client, 'nametaken', 4009);

    this.ctx.acceptWebSocket(server, ['c', `c:${pid}`]);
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
    server.serializeAttachment({ role: 'c', pid, name, color } satisfies Attachment);
    const host = this.host();
    if (host) this.trySend(host, JSON.stringify({ ev: 'join', pid, name, color }));
    else server.send('{"ev":"hostaway"}');
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string' || data[0] !== '{') return;
    const a = ws.deserializeAttachment() as Attachment;
    if (a.replaced) return;
    if (a.role === 'host') {
      let msg: { to?: string; kick?: string; full?: boolean };
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (typeof msg.kick === 'string') {
        // full: oda dolu, host oyuncuyu almadı.
        const ev = msg.full ? 'full' : 'kicked';
        for (const t of this.ctx.getWebSockets(`c:${msg.kick}`)) {
          t.serializeAttachment({ ...(t.deserializeAttachment() as Attachment), replaced: true });
          this.trySend(t, JSON.stringify({ ev }));
          try {
            t.close(4003, ev);
          } catch {
            /* yoksay */
          }
        }
        return;
      }
      const to = msg.to;
      delete msg.to;
      const out = JSON.stringify(msg);
      const targets = to === '*' ? this.ctx.getWebSockets('c') : this.ctx.getWebSockets(`c:${to}`);
      for (const t of targets) {
        if ((t.deserializeAttachment() as Attachment).replaced) continue;
        this.trySend(t, out);
      }
    } else if (a.pid) {
      const host = this.host();
      // {"from":"pid", ...gelen alanlar}
      if (host) this.trySend(host, `{"from":${JSON.stringify(a.pid)},${data.slice(1)}`);
    }
  }

  async webSocketClose(ws: WebSocket, code: number) {
    await this.gone(ws);
    try {
      ws.close(code === 1005 ? 1000 : code, 'bye');
    } catch {
      /* zaten kapalı */
    }
  }

  async webSocketError(ws: WebSocket) {
    await this.gone(ws);
  }

  async alarm() {
    if (this.host()) return;
    for (const c of this.ctx.getWebSockets('c')) {
      this.trySend(c, '{"ev":"closed"}');
      try {
        c.close(4001, 'host gone');
      } catch {
        /* yoksay */
      }
    }
    await this.ctx.storage.deleteAll();
  }

  private async gone(ws: WebSocket) {
    const a = ws.deserializeAttachment() as Attachment;
    if (a.replaced) return;
    a.replaced = true;
    ws.serializeAttachment(a);
    if (a.role === 'host') {
      for (const { ws: c } of this.live()) this.trySend(c, '{"ev":"hostaway"}');
      await this.ctx.storage.setAlarm(Date.now() + HOST_GRACE_MS);
    } else if (a.pid) {
      const host = this.host();
      if (host) this.trySend(host, JSON.stringify({ ev: 'leave', pid: a.pid }));
    }
  }
}
