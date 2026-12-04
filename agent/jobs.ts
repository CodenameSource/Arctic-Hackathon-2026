// What the HTTP API runs: chat turns that keep a thread per sender, and background runs (tender search, triage of new pages, applications, submissions).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { FileApiError, fileApi } from "./files.ts";
import type { FileApi } from "./files.ts";
import { applyPrompt, searchPrompt, submitPrompt, triagePrompt } from "./prompts.ts";
import type { Page } from "./prompts.ts";
import { STATE_DIR, runAgent } from "./runtime.ts";
import type { RunResult } from "./runtime.ts";
import { Submit } from "./submit.ts";
import type { Question } from "./submit.ts";
import { frontMatter, readOnly } from "./tools.ts";
import { researchBuyer } from "./buyer-research.ts";
import { checkSubmission, submissionFiles, type SubmissionPlan } from "./submission-readiness.ts";
import { emit } from "./events.ts";
import { textUser } from "./whatsapp.ts";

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

/** One chat turn. `turn` names its live events (events.ts), so the caller can show the agent at work. */
export function chat(org: string, session: string, text: string, turn: string = randomUUID()): Promise<string> {
  const key = `${org}:${session}`;
  const channel = /^\d{6,20}$/.test(session) ? " · WhatsApp" : ""; // the bridge's session is the sender's phone
  const prompt = `[${new Date().toISOString().slice(0, 10)}${channel}] ${text}`;
  if (queues.has(key)) emit({ org, turn, kind: "step", text: "Waiting for your previous question to finish" });
  let ended = false;
  return serial(key, async () => {
    const live = { turn };
    emit({ org, turn, kind: "status", text: "running" });
    let res = await runAgent({ org, prompt, resume: threads[key], effort: "low", live });
    // A lost transcript (new machine, wiped volume) must not brick the thread: start fresh.
    // Not when tools failed to load: that is an outage, and the thread is fine.
    const outage = res.errors.some((e) => e.startsWith("tools did not load"));
    if (!res.ok && res.turns === 0 && !outage && threads[key]) res = await runAgent({ org, prompt, effort: "low", live });
    if (res.ok) {
      threads[key] = res.sessionId;
      writeFileSync(SESSIONS_FILE, JSON.stringify(threads, null, 2));
    }
    log({ chat: key, ok: res.ok, turns: res.turns, cost: res.costUsd, errors: res.errors });
    // The answer as a live event too: a page reloaded during the turn, or another tab, gets it from the stream.
    emit({ org, turn, kind: "reply", text: res.ok ? res.text || "Done." : "The agent stopped before it answered. Try again in a minute." });
    emit({ org, turn, kind: "status", text: res.ok ? "done" : "failed" });
    ended = true;
    if (!res.ok) throw new Error(res.errors.join("; "));
    return res.text;
  }).catch((e) => {
    // Failed before an answer (the agent crashed): the stream still hears that the turn ended.
    if (!ended) emit({ org, turn, kind: "status", text: "failed" });
    throw e;
  });
}

// ── background runs ──
export type Job = "search" | "triage" | "apply" | "submit" | "research";
export type Run = {
  id: string; org: string; job: Job; tender?: string; pages?: Page[]; status: "running" | "waiting" | "done" | "failed"; started: string; ended?: string;
  summary?: string; errors?: string[]; costUsd?: number; turns?: number; files: string[]; retries?: number;
  question?: Question; log?: string[]; // submit runs: the open question (while waiting) and public progress lines
};
const runs = new Map<string, Run>();
// Kept in AGENT_STATE_DIR/runs.json once the server calls restoreRuns, so a restart neither loses a run nor its id.
// Imported elsewhere (the self-check), runs stay in memory and nothing on disk is read or written.
let runsFile: string | undefined;
const KEEP_RUNS_MS = 7 * 86_400_000;
function saveRuns() {
  if (!runsFile) return;
  const cutoff = Date.now() - KEEP_RUNS_MS;
  for (const [id, r] of runs) if (r.ended && Date.parse(r.ended) < cutoff) runs.delete(id);
  writeFileSync(`${runsFile}.tmp`, JSON.stringify([...runs.values()]));
  renameSync(`${runsFile}.tmp`, runsFile);
}
// The live side of a submit run: its browser, open question and secrets. Never part of the Run that GET returns.
const submits = new Map<string, Submit>();
// A run that failed before the agent did anything (tools did not load, file API down) is tried again after these
// waits. The first search runs once per org, so giving up would leave a new org without tenders; an apply run
// is started once per press of Apply. A submit run is not retried: the user is watching it.
const RETRY_MINUTES = (process.env.AGENT_RETRY_MINUTES ?? "1,5,15").split(",").filter(Boolean).map(Number);

export const getRun = (id: string) => runs.get(id);

// ── WhatsApp nudges: the user may not be watching the page while a run works for minutes ──
const appLink = (tender: string) => process.env.APP_URL ? ` ${process.env.APP_URL.replace(/\/$/, "")}/#/tenders/${tender}/application` : "";
async function tenderTitle(org: string, tender: string): Promise<string> {
  const md = await fileApi(org).read(`tenders/${tender}/tender.md`).catch(() => "");
  return frontMatter(md).match(/^title:\s*["']?(.+?)["']?\s*$/m)?.[1] ?? "your tender";
}
async function nudge(run: Run, text: (title: string) => string) {
  const sent = await textUser(run.org, text(await tenderTitle(run.org, run.tender!)) + appLink(run.tender!)).catch(() => false);
  log({ run: run.id, whatsapp: sent ? "sent" : "not sent" });
}
/** A question still open after this long: the user isn't on the page, so ask them on WhatsApp to come back. */
const NUDGE_MS = Number(process.env.AGENT_NUDGE_SECONDS ?? 60) * 1000;
function nudgeLater(run: Run) {
  const q = run.question?.id;
  if (!q) return;
  setTimeout(() => {
    if (run.question?.id === q) void nudge(run, (t) => `The agent is submitting *${t}* and needs you to go on: ${run.question!.kind === "confirm" ? "your final yes" : "an answer"}. It waits 15 minutes.`);
  }, NUDGE_MS).unref();
}
function nudgeEnd(run: Run) {
  if (!run.tender || !process.env.WHATSAPP_URL) return;
  if (run.job === "apply" && run.status === "done" && run.files.includes(`tenders/${run.tender}/application.md`))
    void nudge(run, (t) => `Your application for *${t}* is drafted. Review and approve the drafts:`);
  if (run.job === "submit")
    void nudge(run, (t) => run.status === "done" ? `The agent is done on the buyer's portal for *${t}*. See the outcome:` : `The agent stopped submitting *${t}*. See why:`);
}

/** Tells live listeners (the app's WebSocket) the run's status changed, so they read it again at once. */
export const announce = (run: Run) =>
  emit({ org: run.org, run: run.id, kind: "status", text: run.status, job: run.job, ...(run.tender ? { tender: run.tender } : {}) });

/** The submit run of this tender that is still going, if any. */
export const activeSubmit = (org: string, tender: string) =>
  [...runs.values()].find((r) => r.org === org && r.job === "submit" && r.tender === tender && (r.status === "running" || r.status === "waiting"));

/** The user's answer to a submit run's open question. Never logged. */
export function answer(id: string, question: string, text: string): "ok" | "unknown run" | "not open" {
  if (!runs.has(id)) return "unknown run";
  return submits.get(id)?.answer(question, text) ? "ok" : "not open";
}

/** Load the runs kept in `file` and keep saving there from now on. A search or buyer research the restart cut off starts
 *  again under its id, so whoever polls it sees it go on (a triage keeps its pages, research skips a buyer map already written). An apply or submit run fails: its browser and drafts in progress are
 *  gone, and its user starts it again. */
export function restoreRuns(file = join(STATE_DIR, "runs.json")) {
  runsFile = file;
  let kept: Run[] = [];
  try { if (existsSync(file)) kept = JSON.parse(readFileSync(file, "utf8")); }
  catch (e) { log({ runsFile: file, unreadable: String(e) }); }
  const now = new Date().toISOString();
  for (const r of kept) {
    runs.set(r.id, r);
    if (r.status !== "running" && r.status !== "waiting") continue;
    if (r.job === "search" || r.job === "triage" || r.job === "research") { log({ run: r.id, org: r.org, restarted: r.job }); launch(r, true); continue; }
    delete r.question;
    Object.assign(r, { status: "failed", ended: now, errors: [`The agent restarted during this run. ${r.job === "apply" ? "Press Apply" : "Submit it"} again.`] });
  }
  saveRuns();
}

/** A background run; `tender` is the tender id for an apply or submit run, `pages` the new pages for a triage run.
 *  One run per org at a time. */
export function startRun(org: string, job: Job = "search", tender?: string, ifMissing = false, plan?: SubmissionPlan, pages?: Page[]): Run {
  if (job === "research") {
    const active = [...runs.values()].find((r) => r.org === org && r.job === job && r.tender === tender && r.status === "running");
    if (active) return active;
  }
  const run: Run = { id: randomUUID(), org, job, ...(tender ? { tender } : {}), ...(pages ? { pages } : {}), status: "running", started: new Date().toISOString(), files: [] };
  launch(run, ifMissing, plan);
  return run;
}

function launch(run: Run, ifMissing = false, plan?: SubmissionPlan): void {
  const { org } = run;
  runs.set(run.id, run);
  saveRuns();
  announce(run);
  // One run per org at a time: say so, or the page shows nothing until the one before ends.
  if (queues.has(org)) emit({ org, run: run.id, kind: "step", text: "Waiting for the agent to finish its current job first" });
  serial(org, async () => {
    for (let n = 0; ; n++) {
      const retry = await attempt(run, ifMissing, plan);
      saveRuns();
      if (!retry || n >= RETRY_MINUTES.length) return;
      log({ run: run.id, org, retryInMinutes: RETRY_MINUTES[n], errors: run.errors });
      Object.assign(run, { status: "running", retries: n + 1 });
      announce(run);
      await sleep(RETRY_MINUTES[n] * 60_000);
    }
  })
    .catch((e) => Object.assign(run, { status: "failed", errors: [String(e)] }))
    .finally(() => { run.ended = new Date().toISOString(); saveRuns(); announce(run); nudgeEnd(run); log({ run: run.id, org, status: run.status, cost: run.costUsd }); });
}

/** One attempt. True when it failed before the agent spent anything, so trying again is free. */
async function attempt(run: Run, ifMissing: boolean, plan?: SubmissionPlan): Promise<boolean> {
  const today = new Date().toISOString().slice(0, 10);
  if (run.job === "research") {
    if (ifMissing) {
      try {
        const stored = JSON.parse(await fileApi(run.org).read(`tenders/${run.tender}/buyer-map.json`));
        if (stored?.origin === "keenable") { run.status = "done"; return false; }
      } catch (e) {
        if (!(e instanceof FileApiError) || e.status !== 404) throw e;
      }
    }
    const result = await researchBuyer(run.org, run.tender!, today, { run: run.id });
    Object.assign(run, { status: result.ok ? "done" : "failed", costUsd: result.costUsd, turns: result.turns,
      errors: result.ok ? [] : ["Research did not finish. Check the notice or try again."],
      files: result.ok ? [`tenders/${run.tender}/buyer-map.json`] : [] });
    if (!result.ok) log({ run: run.id, researchErrors: result.errors });
    return false;
  }
  if (run.job === "submit" && !plan) throw new Error("Missing submission plan.");
  const prompt = run.job === "apply" ? applyPrompt(today, run.tender!) : plan ? submitPrompt(today, run.tender!, plan)
    : run.job === "triage" ? triagePrompt(today, run.pages!) : searchPrompt(today);
  const files = fileApi(run.org);
  const abort = new AbortController();
  const submission = plan && { plan, recheck: () => checkSubmission(run.tender!, submissionFiles(files), plan) };
  const submit = submission && new Submit(run, files, run.tender!, abort, undefined, submission);
  if (submit) submit.onChange = (line) => {
    if (line !== undefined) return emit({ org: run.org, run: run.id, kind: "log", text: line });
    announce(run);
    if (run.status === "waiting" && process.env.WHATSAPP_URL) nudgeLater(run);
  };
  if (submit) submits.set(run.id, submit);
  try {
    let res: RunResult;
    let before: Map<string, string | undefined>;
    try {
      before = new Map((await files.list()).map((f) => [f.path, f.updated]));
      await submission?.recheck();
      // All are long work where a skipped check costs a bad tender or a wrong bid.
      res = await runAgent({ org: run.org, prompt, effort: "high", portal: submit?.tools(), signal: abort.signal, search: run.job === "search" || run.job === "triage",
        live: { run: run.id, ...(submit ? { scrub: (s: string) => submit.redact(s) } : {}) } });
    } catch (e) {
      Object.assign(run, { status: "failed", errors: [submit?.failure ?? String(e)] });
      return !submit;
    }
    // Whatever is new or changed since the start is what the agent wrote. It can't write documents/ or deal.json,
    // so changes there are uploads or the app's own writes (the run id, approvals) made during the run.
    const changed = (await files.list()).filter((f) => !readOnly(f.path) && before.get(f.path) !== f.updated).map((f) => f.path);
    const failure = submit?.failure;
    Object.assign(run, { status: res.ok && !failure ? "done" : "failed", summary: res.text, errors: failure ? [failure] : res.errors, costUsd: res.costUsd, turns: res.turns, files: changed });
    return !submit && !res.ok && res.turns === 0 && !res.costUsd;
  } finally {
    if (submit) await endSubmit(run, submit, files);
  }
}

/** Scrub what the run shows, make sure submission.md exists, then drop the browser, the downloads and the secrets. */
async function endSubmit(run: Run, submit: Submit, files: FileApi): Promise<void> {
  try {
    if (run.summary) run.summary = submit.redact(run.summary);
    if (run.errors) run.errors = run.errors.map((e) => submit.redact(e));
    const path = `tenders/${run.tender}/submission.md`;
    if (!run.files.includes(path)) {
      // The agent ended without its report (no answer, budget, a crash): the app still needs one.
      const app = await files.read(`tenders/${run.tender}/application.md`).catch(() => "");
      const where = frontMatter(app).match(/^where:\s*(\S+)/m)?.[1] ?? "null";
      const why = run.errors?.join("; ") || "it ended without a report";
      await files.write(path, `---\nstatus: failed\nreference: null\nsubmitted_at: null\nportal: ${where}\n---\nThe agent stopped before it finished: ${why}.\nNothing is confirmed as sent. Check the portal before trying again, or submit by hand following application.md.\n`);
      run.files.push(path);
    }
  } catch (e) { log({ run: run.id, error: `submission.md: ${submit.redact(String(e))}` }); }
  finally {
    await submit.close();
    submits.delete(run.id);
  }
}
