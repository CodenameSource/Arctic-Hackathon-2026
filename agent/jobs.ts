// What the HTTP API runs: chat turns that keep a thread per sender, and background runs (tender search, applications).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileApi } from "./files.ts";
import { applyPrompt, searchPrompt } from "./prompts.ts";
import { STATE_DIR, runAgent } from "./runtime.ts";
import type { RunResult } from "./runtime.ts";
import { readOnly } from "./tools.ts";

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
export type Job = "search" | "apply";
export type Run = {
  id: string; org: string; job: Job; tender?: string; status: "running" | "done" | "failed"; started: string; ended?: string;
  summary?: string; errors?: string[]; costUsd?: number; turns?: number; files: string[]; retries?: number;
};
const runs = new Map<string, Run>(); // in memory, lost on restart; fine while runs take minutes
// A run that failed before the agent did anything (tools did not load, file API down) is tried again after these
// waits. The first search runs once per org, so giving up would leave a new org without tenders; an apply run
// is started once per press of Apply.
const RETRY_MINUTES = (process.env.AGENT_RETRY_MINUTES ?? "1,5,15").split(",").filter(Boolean).map(Number);

export const getRun = (id: string) => runs.get(id);

/** A background run; `tender` is the tender id for an apply run. One run per org at a time. */
export function startRun(org: string, job: Job = "search", tender?: string): Run {
  const run: Run = { id: randomUUID(), org, job, ...(tender ? { tender } : {}), status: "running", started: new Date().toISOString(), files: [] };
  runs.set(run.id, run);
  serial(org, async () => {
    for (let attempt = 0; ; attempt++) {
      const retry = await attempt(run);
      if (!retry || attempt >= RETRY_MINUTES.length) return;
      log({ run: run.id, org, retryInMinutes: RETRY_MINUTES[attempt], errors: run.errors });
      Object.assign(run, { status: "running", retries: attempt + 1 });
      await sleep(RETRY_MINUTES[attempt] * 60_000);
    }
  })
    .catch((e) => Object.assign(run, { status: "failed", errors: [String(e)] }))
    .finally(() => { run.ended = new Date().toISOString(); log({ run: run.id, org, status: run.status, cost: run.costUsd }); });
  return run;
}

/** One attempt. True when it failed before the agent spent anything, so trying again is free. */
async function attempt(run: Run): Promise<boolean> {
  const today = new Date().toISOString().slice(0, 10);
  const prompt = run.job === "apply" ? applyPrompt(today, run.tender!) : searchPrompt(today);
  const files = fileApi(run.org);
  let res: RunResult;
  let before: Map<string, string | undefined>;
  try {
    before = new Map((await files.list()).map((f) => [f.path, f.updated]));
    // Both are long work where a skipped check costs a bad tender or a wrong bid.
    res = await runAgent({ org: run.org, prompt, effort: "high" });
  } catch (e) {
    Object.assign(run, { status: "failed", errors: [String(e)] });
    return true;
  }
  // Whatever is new or changed since the start is what the agent wrote. It can't write documents/ or deal.json,
  // so changes there are uploads or the app's own writes (the run id, approvals) made during the run.
  const changed = (await files.list()).filter((f) => !readOnly(f.path) && before.get(f.path) !== f.updated).map((f) => f.path);
  Object.assign(run, { status: res.ok ? "done" : "failed", summary: res.text, errors: res.errors, costUsd: res.costUsd, turns: res.turns, files: changed });
  return !res.ok && res.turns === 0 && !res.costUsd;
}
