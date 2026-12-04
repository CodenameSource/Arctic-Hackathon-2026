// A small Redis client (RESP2 over TCP or TLS), enough for live events: XADD, XRANGE, PUBLISH, PSUBSCRIBE.
// No dependency, so the API (api/) and the WhatsApp bridge can import it without an npm install.
import { connect } from "node:net";
import type { Socket } from "node:net";
import { connect as tls } from "node:tls";

export type Reply = string | number | null | Reply[];
type Waiter = { resolve: (r: Reply) => void; reject: (e: Error) => void };

/** One parsed reply and where the next starts, or undefined while the buffer holds only part of it. */
export function parse(buf: Buffer, at = 0): [Reply | Error, number] | undefined {
  const eol = buf.indexOf("\r\n", at);
  if (eol < 0) return;
  const head = buf.toString("utf8", at + 1, eol), next = eol + 2;
  switch (String.fromCharCode(buf[at])) {
    case "+": return [head, next];
    case "-": return [new Error(head), next];
    case ":": return [Number(head), next];
    case "$": {
      const n = Number(head);
      if (n < 0) return [null, next];
      if (buf.length < next + n + 2) return;
      return [buf.toString("utf8", next, next + n), next + n + 2];
    }
    case "*": {
      const n = Number(head);
      if (n < 0) return [null, next];
      const out: Reply[] = [];
      let pos = next;
      for (let i = 0; i < n; i++) {
        const r = parse(buf, pos);
        if (!r) return;
        if (r[0] instanceof Error) return [r[0], r[1]];
        out.push(r[0]);
        pos = r[1];
      }
      return [out, pos];
    }
    default: throw new Error(`redis: unexpected reply ${JSON.stringify(head.slice(0, 20))}`);
  }
}

const encode = (args: (string | number)[]) =>
  `*${args.length}\r\n${args.map((a) => { const s = String(a); return `$${Buffer.byteLength(s)}\r\n${s}\r\n`; }).join("")}`;

/**
 * One connection, opened on the first command and again after it drops. A command while Redis is down fails at once:
 * live events are best effort, never a reason for a run to wait.
 */
export class Redis {
  private sock?: Socket;
  private ready?: Promise<void>;
  private buf: Buffer = Buffer.alloc(0);
  private waiting: Waiter[] = [];
  private patterns = new Map<string, (channel: string, message: string) => void>();
  private closed = false;

  private url: string;
  constructor(url: string) { this.url = url; }

  private open(): Promise<void> {
    if (this.ready) return this.ready;
    const u = new URL(this.url);
    const port = Number(u.port || 6379), host = u.hostname;
    this.ready = new Promise<void>((resolve, reject) => {
      const s = u.protocol === "rediss:" ? tls({ host, port, servername: host }) : connect({ host, port });
      s.setNoDelay(true);
      s.setTimeout(5_000, () => s.destroy(new Error("redis: connect timeout")));
      s.once(u.protocol === "rediss:" ? "secureConnect" : "connect", () => { s.setTimeout(0); resolve(); });
      s.on("data", (d: Buffer) => this.read(d));
      s.on("error", (e) => reject(e));
      s.on("close", () => this.drop(new Error("redis: connection closed")));
      this.sock = s;
    }).then(async () => {
      const pass = decodeURIComponent(u.password), user = decodeURIComponent(u.username);
      if (pass) await this.send(user ? ["AUTH", user, pass] : ["AUTH", pass]);
      const db = u.pathname.slice(1);
      if (db) await this.send(["SELECT", db]);
      if (this.patterns.size) this.sock!.write(encode(["PSUBSCRIBE", ...this.patterns.keys()]));
    });
    this.ready.catch(() => this.drop(new Error("redis: unreachable")));
    return this.ready;
  }

  private drop(e: Error) {
    const had = !!this.sock;
    this.sock?.destroy();
    this.sock = undefined;
    this.ready = undefined;
    this.buf = Buffer.alloc(0);
    for (const w of this.waiting.splice(0)) w.reject(e);
    // A subscriber comes back by itself; a client opens again on its next command.
    if (had && this.patterns.size && !this.closed) setTimeout(() => !this.ready && !this.closed && this.open().catch(() => {}), 2_000).unref();
  }

  private read(d: Buffer) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, d]) : d;
    let at = 0;
    for (;;) {
      const r = parse(this.buf, at);
      if (!r) break;
      at = r[1];
      const [v] = r;
      if (Array.isArray(v) && v[0] === "pmessage") { this.patterns.get(String(v[1]))?.(String(v[2]), String(v[3])); continue; }
      if (Array.isArray(v) && v[0] === "psubscribe") continue; // one confirmation per pattern, no waiter
      const w = this.waiting.shift();
      if (v instanceof Error) w?.reject(v); else w?.resolve(v);
    }
    this.buf = this.buf.subarray(at);
  }

  private send(args: (string | number)[]): Promise<Reply> {
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      this.sock!.write(encode(args));
    });
  }

  async command(...args: (string | number)[]): Promise<Reply> {
    await this.open();
    return this.send(args);
  }

  /** Calls `fn` for each message on a channel matching `pattern`, also after a reconnect. Use a connection of its own. */
  async psubscribe(pattern: string, fn: (channel: string, message: string) => void): Promise<void> {
    const live = this.ready;
    this.patterns.set(pattern, fn);
    if (!live) return this.open(); // subscribes once connected
    await live;
    this.sock?.write(encode(["PSUBSCRIBE", pattern]));
  }

  close() { this.closed = true; this.sock?.end(); }
}
