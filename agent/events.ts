// Live events: what a run or a chat turn is doing right now (steps, thinking, files written), for the app and WhatsApp.
// Each goes to in-process listeners (a chat turn streamed over HTTP) and, with REDIS_URL, to Redis: XADD to the org's
// stream (the last 500, kept a day, so a page opened later still sees a run's story) and PUBLISH for the API's WebSocket.
// Best effort: without Redis, or with Redis down, runs go on and the app falls back to polling.
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { Redis } from "./redis.ts";

export type LiveKind = "status" | "step" | "thinking" | "text" | "log" | "reply";
export type Live = {
  org: string;
  run?: string; // a background run's id
  turn?: string; // a chat turn's id, chosen by the caller
  kind: LiveKind;
  text: string;
  block?: string; // thinking and text come in chunks: those of one block join up
  job?: string; tender?: string; // status events of a run: what it is, so a list can name it
  file?: string; // a step that writes a file: its path, so the app can link it
  at: string;
  id?: string; // the Redis stream id, once stored
};

export const streamKey = (org: string) => `ct:live:${org}`;
export const STREAM_MAX = 500;

const url = process.env.REDIS_URL;
const redis = url ? new Redis(url) : undefined;
let warned = 0;

const listeners = new Set<(e: Live) => void>();
/** Calls `fn` for each event of this process until the returned function is called. */
export function listen(fn: (e: Live) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emit(e: Omit<Live, "at">): void {
  const ev: Live = { ...e, text: e.text.slice(0, e.kind === "reply" ? 20_000 : 2000), at: new Date().toISOString() };
  for (const fn of listeners) try { fn(ev); } catch { /* a listener's bug is not the run's */ }
  if (!redis) return;
  const key = streamKey(ev.org);
  redis.command("XADD", key, "MAXLEN", "~", STREAM_MAX, "*", "e", JSON.stringify(ev))
    .then((id) => {
      void redis.command("EXPIRE", key, 86_400).catch(() => {});
      return redis.command("PUBLISH", key, JSON.stringify({ ...ev, id }));
    })
    .catch((err) => {
      if (Date.now() - warned > 60_000) { warned = Date.now(); console.log(JSON.stringify({ t: ev.at, redis: String(err) })); }
    });
}

const host = (u: unknown) => { try { return new URL(String(u)).hostname.replace(/^www\./, ""); } catch { return String(u ?? "").slice(0, 80); } };
const quote = (s: unknown, n = 90) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? `${t.slice(0, n)}…` : t; };

/** An org file as the user knows it: a tender's file by its own path, an uploaded document by its name. */
export function shortPath(p: unknown): string {
  const path = String(p ?? "");
  return path.replace(/^tenders\/[^/]+\/?/, "").replace(/^documents\/[^/]+\/(.+)$/, "$1") || "the tender's folder";
}

/** One tool call as a line the user reads: what the agent does, never the content it writes. Undefined: not worth a line. */
export function describeTool(name: string, input: Record<string, unknown> = {}): string | undefined {
  const tool = name.replace(/^mcp__[^_]+__/, "");
  switch (tool) {
    case "search_web_pages": return `Searching the web: ${quote(input.query)}${input.site ? ` on ${host(`https://${input.site}`)}` : ""}`;
    case "fetch_page_content": {
      const urls = Array.isArray(input.urls) ? input.urls : [input.url ?? input.urls];
      const hosts = [...new Set(urls.filter(Boolean).map(host))];
      return `Reading ${hosts.slice(0, 3).join(", ")}${hosts.length > 3 ? ` and ${hosts.length - 3} more` : ""}`;
    }
    case "read_file": return `Reading ${shortPath(input.path)}`;
    case "write_file": return `Writing ${shortPath(input.path)}`;
    case "list_files": return /^documents\/?$/.test(String(input.prefix ?? "")) ? "Looking through your documents"
      : input.prefix ? `Looking through ${shortPath(input.prefix)}` : "Looking through your files";
    case "list_tenders": return "Checking the tenders you already have";
    case "create_tender": return `Saving a new tender: ${quote(input.title)}`;
    case "send_whatsapp": return "Texting you on WhatsApp";
    case "send_whatsapp_visual": return "Sending you a picture on WhatsApp";
    case "navigate": return `Opening ${host(input.url)}`;
    case "snapshot": return "Reading the page";
    case "click": return input.final ? "Sending the bid" : "Clicking";
    case "type": return "Filling in a field";
    case "type_secret": return "Typing what you gave";
    case "select": return "Choosing an option";
    case "upload": return `Uploading ${(Array.isArray(input.files) ? input.files : []).map((f) => shortPath(f).split("/").pop()).join(", ")}`;
    case "screenshot": return "Taking a screenshot";
    default: return undefined; // ask_user and progress have their own events
  }
}

/**
 * Turns one agent session's SDK messages into live events: each tool call as a step, and the thinking and text as
 * they stream (chunks of ~250 ms per block). `scrub` runs on every text first (a submit run's secrets).
 */
export class Narrator {
  #buf = "";
  #kind: "thinking" | "text" = "text";
  #block?: string;
  #message = "";
  #timer?: NodeJS.Timeout;
  #base: { org: string; run?: string; turn?: string };
  #scrub: (s: string) => string;
  constructor(base: { org: string; run?: string; turn?: string }, scrub: (s: string) => string = (s) => s) {
    this.#base = base;
    this.#scrub = scrub;
  }

  #send(kind: LiveKind, text: string, extra: { block?: string; file?: string } = {}) {
    emit({ ...this.#base, kind, text: this.#scrub(text), ...(extra.block ? { block: extra.block } : {}), ...(extra.file ? { file: extra.file } : {}) });
  }

  flush() {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = undefined;
    if (this.#buf && this.#block) this.#send(this.#kind, this.#buf, { block: this.#block });
    this.#buf = "";
  }

  on(m: SDKMessage) {
    if ("parent_tool_use_id" in m && m.parent_tool_use_id) return; // subagents: none today
    if (m.type === "stream_event") {
      const e = m.event;
      if (e.type === "message_start") this.#message = e.message.id;
      else if (e.type === "content_block_start" && (e.content_block.type === "thinking" || e.content_block.type === "text")) {
        this.flush();
        this.#kind = e.content_block.type;
        this.#block = `${this.#message}:${e.index}`;
      } else if (e.type === "content_block_delta" && (e.delta.type === "thinking_delta" || e.delta.type === "text_delta")) {
        this.#buf += e.delta.type === "thinking_delta" ? e.delta.thinking : e.delta.text;
        this.#timer ??= setTimeout(() => this.flush(), 250);
      } else if (e.type === "content_block_stop") this.flush();
      return;
    }
    if (m.type === "assistant") {
      this.flush();
      for (const b of m.message.content)
        if (b.type === "tool_use") {
          const input = b.input as Record<string, unknown>, line = describeTool(b.name, input);
          const file = b.name === "mcp__tendora__write_file" && typeof input.path === "string" ? input.path : undefined;
          if (line) this.#send("step", line, { file });
        }
    }
  }
}
