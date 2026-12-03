// Org agent over HTTP: `node agent/server.ts`. Chat for the WhatsApp bridge (#17), background runs for the platform.
//   POST /agent/chat  {org, session, text} → {reply}
//   POST /agent/runs  {org, job: "search"} → 202 {id}
//   GET  /agent/runs/:id                  → run status
//   GET  /healthz
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { join } from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { FileError, orgFiles } from "./files.ts";
import { STATE_DIR, checkOrg, runAgent } from "./runtime.ts";
import { searchPrompt } from "./prompts.ts";

const env = process.env;
const PORT = Number(env.PORT ?? 8788);
const KEY = env.AGENT_API_KEY ?? "";
if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set: org files live in Supabase");
// No key → only this machine may call us.
const HOST = env.HOST ?? (KEY ? "0.0.0.0" : "127.0.0.1");

// ── chat sessions: (org, session) → SDK session id, so each sender keeps a thread ──
const SESSIONS_FILE = join(STATE_DIR, "sessions.json");
mkdirSync(STATE_DIR, { recursive: true });
const sessions: Record<string, string> = existsSync(SESSIONS_FILE) ? JSON.parse(readFileSync(SESSIONS_FILE, "utf8")) : {};
const saveSessions = () => writeFileSync(SESSIONS_FILE, JSON.stringify(sessions, null, 2));

// One turn at a time per key: a second message waits instead of forking the thread.
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
  queues.set(key, next);
  next.finally(() => queues.get(key) === next && queues.delete(key)).catch(() => {});
  return next;
}

async function chat(org: string, session: string, text: string): Promise<string> {
  const key = `${org}:${session}`;
  return serial(key, async () => {
    let res = await runAgent({ org, prompt: chatPrompt(text), resume: sessions[key], effort: "low" });
    // A lost transcript (new machine, wiped volume) must not brick the thread: start fresh.
    // Not when tools failed to load: that is an outage, and the thread is fine.
    const toolsDown = res.errors.some((e) => e.startsWith("tools did not load"));
    if (!res.ok && res.turns === 0 && !toolsDown && sessions[key]) res = await runAgent({ org, prompt: chatPrompt(text), effort: "low" });
    if (res.ok && res.sessionId) (sessions[key] = res.sessionId), saveSessions();
    log({ chat: key, ok: res.ok, turns: res.turns, cost: res.costUsd, errors: res.errors });
    if (!res.ok) throw new Error(res.errors.join("; "));
    return res.text;
  });
}

const chatPrompt = (text: string) => `[${new Date().toISOString().slice(0, 10)}] ${text}`;

// ── background runs ──
type Run = {
  id: string; org: string; job: "search"; status: "running" | "done" | "failed";
  started: string; ended?: string; summary?: string; errors?: string[]; costUsd?: number; turns?: number; files: string[];
};
const runs = new Map<string, Run>(); // ponytail: in memory, lost on restart; fine while runs are minutes long

function startRun(org: string, job: "search"): Run {
  const run: Run = { id: randomUUID(), org, job, status: "running", started: new Date().toISOString(), files: [] };
  runs.set(run.id, run);
  const wrote = (path: unknown) => typeof path === "string" && !run.files.includes(path) && run.files.push(path);
  const onMessage = (m: SDKMessage) => {
    // write_file names its path up front; create_tender's path comes back in its result
    if (m.type === "assistant")
      for (const b of m.message.content)
        if (b.type === "tool_use" && b.name === "mcp__tendora__write_file") wrote((b.input as { path?: string }).path);
    if (m.type === "user" && Array.isArray(m.message.content))
      for (const b of m.message.content)
        if (b.type === "tool_result" && !b.is_error && Array.isArray(b.content))
          for (const c of b.content)
            if (c.type === "text" && c.text.startsWith("{\"id\"")) try { wrote(JSON.parse(c.text).path); } catch {}
  };
  serial(org, () => runAgent({ org, prompt: searchPrompt(run.started.slice(0, 10)), effort: "high", onMessage }))
    .then((res) => Object.assign(run, { status: res.ok ? "done" : "failed", summary: res.text, errors: res.errors, costUsd: res.costUsd, turns: res.turns }))
    .catch((e) => Object.assign(run, { status: "failed", errors: [String(e)] }))
    .finally(() => { run.ended = new Date().toISOString(); log({ run: run.id, org, status: run.status, cost: run.costUsd }); });
  return run;
}

// ── http ──
const log = (o: object) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));

function authorized(req: IncomingMessage): boolean {
  if (!KEY) return true;
  const given = Buffer.from(req.headers.authorization ?? "");
  const want = Buffer.from(`Bearer ${KEY}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) if ((size += c.length) > 64_000) throw new HttpError(413, "body too large"); else chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { throw new HttpError(400, "invalid JSON"); }
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

/** The org must exist and have a profile: two cheap Supabase reads before spending on the agent. */
async function knownOrg(org: unknown): Promise<string> {
  if (typeof org !== "string") throw new HttpError(400, "org required");
  try { checkOrg(org); } catch { throw new HttpError(400, "bad org: an orgs uuid"); }
  const files = orgFiles(org);
  if (!(await files.exists())) throw new HttpError(404, `unknown org ${org}`);
  try { await files.read("profile.md"); } catch (e) {
    if (e instanceof FileError && e.status === 404) throw new HttpError(404, `org ${org} has no profile.md yet`);
    throw e;
  }
  return org;
}

async function route(req: IncomingMessage): Promise<[number, unknown]> {
  const url = new URL(req.url ?? "/", "http://x");
  if (req.method === "GET" && url.pathname === "/healthz") return [200, { ok: true }];
  if (!authorized(req)) return [401, { error: "unauthorized" }];

  if (req.method === "POST" && url.pathname === "/agent/chat") {
    const b = await body(req);
    const org = await knownOrg(b.org);
    if (typeof b.session !== "string" || !b.session || typeof b.text !== "string" || !b.text.trim())
      throw new HttpError(400, "session and text required");
    return [200, { reply: await chat(org, b.session, b.text) }];
  }
  if (req.method === "POST" && url.pathname === "/agent/runs") {
    const b = await body(req);
    const org = await knownOrg(b.org);
    if ((b.job ?? "search") !== "search") throw new HttpError(400, "job must be search");
    return [202, startRun(org, "search")];
  }
  const m = url.pathname.match(/^\/agent\/runs\/([\w-]+)$/);
  if (req.method === "GET" && m) {
    const run = runs.get(m[1]);
    return run ? [200, run] : [404, { error: "unknown run" }];
  }
  return [404, { error: "not found" }];
}

function send(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
}

createServer((req, res) => {
  route(req)
    .then(([status, data]) => send(res, status, data))
    .catch((e) => {
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) log({ error: String(e), path: req.url });
      send(res, status, { error: status === 500 ? "agent failed" : e.message });
    });
}).listen(PORT, HOST, () => log({ listening: `${HOST}:${PORT}`, supabase: env.SUPABASE_URL, auth: KEY ? "bearer" : "none (localhost only)" }));
