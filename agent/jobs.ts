// What the HTTP API runs: chat turns that keep a thread per sender, and background tender searches.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { fileApi } from "./files.ts";
import { searchPrompt } from "./prompts.ts";
import { STATE_DIR, runAgent } from "./runtime.ts";

export const log = (o: object) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));

/** One job at a time per key: a second message waits instead of forking the thread. */
const queues = new Map<string, Promise<unknown>>();
function serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).catch(() => {}).then(fn);
  queues.set(key, next);
  next.finally(() => queues.get(key) === next && queues.delete(key)).catch(() => {});
  return next;
}

// ── chat: (org, session) → SDK session id, so each sender keeps a thread across restarts ──
const SESSIONS_FILE = join(STATE_DIR, "sessions.json");
mkdirSync(STATE_DIR, { recursive: true });
const threads: Record<string, string> = existsSync(SESSIONS_FILE) ? JSON.parse(readFileSync(SESSIONS_FILE, "utf8")) : {};

export function chat(org: string, session: string, text: string): Promise<string> {
  const key = `${org}:${session}`;
  const prompt = `[${new Date().toISOString().slice(0, 10)}] ${text}`;
  return serial(key, async () => {
    let res = await runAgent({ org, prompt, resume: threads[key], effort: "low" });
    // A lost transcript (new machine, wiped volume) must not brick the thread: start fresh.
    // Not when tools failed to load: that is an outage, and the thread is fine.
    const outage = res.errors.some((e) => e.startsWith("tools did not load"));
    if (!res.ok && res.turns === 0 && !outage && threads[key]) res = await runAgent({ org, prompt, effort: "low" });
    if (res.ok) {
      threads[key] = res.sessionId;
      writeFileSync(SESSIONS_FILE, JSON.stringify(threads, null, 2));
    }
    log({ chat: key, ok: res.ok, turns: res.turns, cost: res.costUsd, errors: res.errors });
    if (!res.ok) throw new Error(res.errors.join("; "));
    return res.text;
  });
}

// ── background runs ──
export type Run = {
  id: string; org: string; job: "search"; status: "running" | "done" | "failed"; started: string; ended?: string;
  summary?: string; errors?: string[]; costUsd?: number; turns?: number; files: string[];
};
const runs = new Map<string, Run>(); // in memory, lost on restart; fine while runs take minutes

export const getRun = (id: string) => runs.get(id);

export function startRun(org: string): Run {
  const run: Run = { id: randomUUID(), org, job: "search", status: "running", started: new Date().toISOString(), files: [] };
  runs.set(run.id, run);
  const files = fileApi(org);
  serial(org, async () => {
    const before = new Map((await files.list()).map((f) => [f.path, f.updated]));
    const res = await runAgent({ org, prompt: searchPrompt(run.started.slice(0, 10)), effort: "high" });
    // Whatever is new or changed since the start is what the agent wrote. It can't write documents/,
    // so changes there are uploads made during the run.
    const changed = (await files.list()).filter((f) => !f.path.startsWith("documents/") && before.get(f.path) !== f.updated).map((f) => f.path);
    Object.assign(run, { status: res.ok ? "done" : "failed", summary: res.text, errors: res.errors, costUsd: res.costUsd, turns: res.turns, files: changed });
  })
    .catch((e) => Object.assign(run, { status: "failed", errors: [String(e)] }))
    .finally(() => { run.ended = new Date().toISOString(); log({ run: run.id, org, status: run.status, cost: run.costUsd }); });
  return run;
}
