// GET /v1/stream (WebSocket): the org agent's live events for the caller's org. The agent puts them in Redis
// (agent/events.ts); one subscriber here fans them out to every open socket of that org. No dependency: the WebSocket
// part is RFC 6455's handshake and frames, server side only, text messages up to 16 KB from the client.
//
// Protocol. The browser can't send headers, so the first message authenticates: {"type":"auth","token":"<bearer>"}
// (an API key or the session token; agents can send Authorization instead). Then the server sends {"type":"ready"},
// the org's recent events (the last 300, at most a day old, marked replay) and each new one as {"type":"event", ...}.
import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { Redis } from "../agent/redis.ts";

export type Authenticate = (token: string, orgHeader?: string) => Promise<{ id: string }>;
type Client = { org: string; send: (o: object) => void; close: (code: number, reason: string) => void };

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const MAX_MESSAGE = 16 * 1024, HISTORY = 300, PING_MS = 25_000;
const streamKey = (org: string) => `ct:live:${org}`;

/** One WebSocket frame, server to client: never masked. */
function frame(opcode: number, payload: Buffer): Buffer {
  const n = payload.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n])
    : n < 65_536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255])
    : Buffer.concat([Buffer.from([0x80 | opcode, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n)); return b; })()]);
  return Buffer.concat([head, payload]);
}

/** Client frames from `buf`: complete ones, unmasked, and the bytes left over. Null when the client breaks the protocol. */
export function readFrames(buf: Buffer): { frames: { opcode: number; payload: Buffer }[]; rest: Buffer } | null {
  const frames: { opcode: number; payload: Buffer }[] = [];
  let at = 0;
  while (buf.length - at >= 2) {
    const b0 = buf[at], b1 = buf[at + 1];
    if (!(b0 & 0x80) || !(b1 & 0x80)) return null; // fragmented, or unmasked from a client: not supported / not allowed
    let len = b1 & 127, pos = at + 2;
    if (len === 126) { if (buf.length < pos + 2) break; len = buf.readUInt16BE(pos); pos += 2; }
    else if (len === 127) { if (buf.length < pos + 8) break; const big = buf.readBigUInt64BE(pos); if (big > BigInt(MAX_MESSAGE)) return null; len = Number(big); pos += 8; }
    if (len > MAX_MESSAGE) return null;
    if (buf.length < pos + 4 + len) break;
    const mask = buf.subarray(pos, pos + 4), payload = Buffer.from(buf.subarray(pos + 4, pos + 4 + len));
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    frames.push({ opcode: b0 & 15, payload });
    at = pos + 4 + len;
  }
  return { frames, rest: buf.subarray(at) };
}

const clients = new Map<string, Set<Client>>();
let redis: Redis | undefined, subscriber: Redis | undefined;

/** The shared subscriber: every org's channel, each message to that org's sockets. */
function hub(url: string) {
  if (subscriber) return;
  redis = new Redis(url);
  subscriber = new Redis(url);
  subscriber.psubscribe("ct:live:*", (channel, message) => {
    const org = channel.slice("ct:live:".length), set = clients.get(org);
    if (!set?.size) return;
    let e: Record<string, unknown>;
    try { e = JSON.parse(message); } catch { return; }
    delete e.org;
    for (const c of set) c.send({ type: "event", ...e });
  }).catch((e) => console.log(JSON.stringify({ t: new Date().toISOString(), live: `redis: ${e}` })));
}

/** The org's recent events, oldest first. */
async function history(org: string): Promise<object[]> {
  const rows = await redis!.command("XREVRANGE", streamKey(org), "+", "-", "COUNT", HISTORY).catch(() => []);
  const day = Date.now() - 86_400_000;
  return (Array.isArray(rows) ? rows : []).reverse().flatMap((row) => {
    const [id, fields] = row as [string, string[]];
    try {
      const { org: _, ...e } = JSON.parse(fields[1]);
      return Date.parse(e.at) > day ? [{ type: "event", ...e, id, replay: true }] : [];
    } catch { return []; }
  });
}

/** The `upgrade` handler of the HTTP server: takes /v1/stream, leaves other paths (Vite's HMR) alone. */
export function liveUpgrade(authenticate: Authenticate, url = process.env.REDIS_URL) {
  return (req: IncomingMessage, socket: Duplex, head: Buffer): boolean => {
    if (new URL(req.url ?? "/", "http://x").pathname !== "/v1/stream") return false;
    const key = req.headers["sec-websocket-key"];
    if (!url || req.headers.upgrade?.toLowerCase() !== "websocket" || typeof key !== "string") {
      socket.end(`HTTP/1.1 ${url ? "400 Bad Request" : "503 Service Unavailable"}\r\nconnection: close\r\n\r\n`);
      return true;
    }
    hub(url);
    const accept = createHash("sha1").update(key + GUID).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${accept}\r\n\r\n`);

    let client: Client | undefined, buf: Buffer = Buffer.alloc(0), alive = true, authing = false;
    const raw = (opcode: number, payload: Buffer) => { if (!socket.destroyed) socket.write(frame(opcode, payload)); };
    const send = (o: object) => raw(1, Buffer.from(JSON.stringify(o)));
    const close = (code: number, reason: string) => {
      const p = Buffer.alloc(2 + Buffer.byteLength(reason)); p.writeUInt16BE(code); p.write(reason, 2);
      raw(8, p);
      socket.end();
    };
    const join = async (token: string, orgHeader?: string) => {
      authing = true;
      try {
        const org = (await authenticate(token, orgHeader)).id;
        if (socket.destroyed) return;
        client = { org, send, close };
        if (!clients.has(org)) clients.set(org, new Set());
        clients.get(org)!.add(client);
        send({ type: "ready" });
        for (const e of await history(org)) send(e);
      } catch (e) {
        send({ type: "error", message: e instanceof Error ? e.message : "unauthorized" });
        close(4401, "unauthorized");
      }
    };
    const header = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    if (header) void join(header, req.headers["x-org-id"] as string | undefined);
    const auth = setTimeout(() => !client && !authing && close(4401, "auth expected"), 10_000);
    const ping = setInterval(() => {
      if (!alive) return socket.destroy();
      alive = false;
      raw(9, Buffer.alloc(0));
    }, PING_MS);

    const onData = (d: Buffer) => {
      const r = readFrames(buf.length ? Buffer.concat([buf, d]) : d);
      if (!r) return close(1002, "protocol error");
      buf = r.rest;
      for (const f of r.frames) {
        alive = true;
        if (f.opcode === 8) return close(1000, "");
        if (f.opcode === 9) raw(10, f.payload);
        if (f.opcode !== 1 || client || authing) continue;
        let m: { type?: unknown; token?: unknown };
        try { m = JSON.parse(f.payload.toString("utf8")); } catch { m = {}; }
        if (m.type === "auth" && typeof m.token === "string") void join(m.token);
        else close(4400, "send auth first");
      }
    };
    socket.on("data", onData);
    if (head.length) onData(head);
    socket.on("error", () => socket.destroy());
    socket.on("close", () => {
      clearTimeout(auth);
      clearInterval(ping);
      if (client) clients.get(client.org)?.delete(client);
    });
    return true;
  };
}
