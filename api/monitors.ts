// Keenable Monitors (#70): standing web searches that bring new tenders between full searches. docs/monitors.md.
// Each paid org gets up to 3 monitors, one per topic in the `monitors:` list of its search-terms.md (written by the
// org agent's search). A write of search-terms.md syncs the org's monitors a minute later; an hourly pass catches the
// rest. New pages arrive on POST /webhooks/keenable/<monitor row id>, or by polling when this server has no public
// https address, and go to the org agent's `triage` job, at most MONITOR_RUNS_PER_DAY runs per org a day.
//
// Feature flag: KEENABLE_MONITORS, on unless 0 / off / false, and always off without KEENABLE_API_KEY. Off: the
// monitors are paused (not deleted), deliveries are answered 204 and dropped, nothing reaches the agent.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import { MAX_TOPICS, cleanTopic, monitorQueries, topicsByUser, withTopics } from "../agent/monitor-topics.ts";
import * as db from "./db.ts";
import { configuredMode, planColumns, planStatus, modePlan } from "./creem-mode.ts";
import { subscriptionAccess } from "./creem-cancellation.ts";

export { MAX_TOPICS, cleanTopic, monitorQueries, withTopics };
const env = process.env;
const log = (o: object) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EVENTS = ["monitor.result.found", "monitor.disabled"];
const TICK_MS = 60 * 60_000, PAGES_PER_RUN = 20, POLL_PAGES = 5, DAY = 24 * 60 * 60_000;
/** Waits before a sync after search-terms.md changes (it may be written twice in a row) and before a triage after a
 *  delivery (pages of one crawl come together). The check shortens them. */
export const timing = { syncDelayMs: 60_000, dispatchDelayMs: 60_000 };

/** The feature flag, and why it is off. */
export function flag(): { on: boolean; why?: string } {
  if (/^(0|off|false|no)$/i.test(env.KEENABLE_MONITORS ?? "")) return { on: false, why: "KEENABLE_MONITORS=0" };
  if (!env.KEENABLE_API_KEY) return { on: false, why: "no KEENABLE_API_KEY" };
  return { on: true };
}

/** Triage runs an org may get in 24 hours: each is a full agent run and may text the user. */
const runsPerDay = () => { const n = Number(env.MONITOR_RUNS_PER_DAY); return Number.isInteger(n) && n >= 0 ? n : 3; };

/** Where Keenable can reach this server: the first https one of PUBLIC_API_URL and APP_URL (the app mounts the API). */
function webhookBase(): string | undefined {
  return [env.PUBLIC_API_URL, env.APP_URL].find((u) => u?.startsWith("https://"))?.replace(/\/+$/, "");
}
const hookFor = (row: db.Row) => { const base = webhookBase(); return base && { url: `${base}/webhooks/keenable/${row.id}`, events: EVENTS }; };

class KeenableError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

async function keenable(method: string, path: string, body?: object, idempotencyKey?: string): Promise<db.Row> {
  const r = await fetch(`${env.KEENABLE_API_URL ?? "https://api.keenable.ai"}${path}`, {
    method, signal: AbortSignal.timeout(15_000), body: body && JSON.stringify(body),
    headers: { "x-api-key": env.KEENABLE_API_KEY ?? "", "content-type": "application/json", ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}) },
  });
  if (method === "DELETE" && r.status === 404) return {}; // already gone
  if (!r.ok) throw new KeenableError(`keenable ${method} ${path.split("?")[0]}: ${r.status} ${(await r.text()).slice(0, 300)}`, r.status);
  return r.status === 204 ? {} : r.json().catch(() => ({}));
}

/** One sync or pass at a time, so two never create the same topic. */
let lock: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const p = lock.then(fn);
  lock = p.catch(() => {});
  return p;
}

// ── one monitor ──
/** Creates the monitor for a topic. The row comes first and its id is the idempotency key: a create that did not finish
 *  (a timeout, a restart) is finished by the next sync under the same key, and Keenable hands back the monitor it
 *  already made instead of a second one (keys last 24 hours). */
async function create(org: string, query: string, pending?: db.Row): Promise<db.Row> {
  const row = pending ?? await db.insert("monitors", { org_id: org, query });
  const hook = hookFor(row);
  const m = await keenable("POST", "/v1/monitors", {
    name: `crispy-tenders ${org.slice(0, 8)}: ${query}`.slice(0, 200),
    search: { query, max_results: 10 },
    metadata: { org, monitor: row.id },
    ...(hook ? { webhook: hook } : {}),
  }, row.id);
  const [saved] = await db.update("monitors", `id=eq.${row.id}`, { keenable_id: m.id, secret: m.webhook?.secret ?? null });
  log({ org, monitor: row.id, created: m.id, webhook: !!hook, ...(pending ? { retried: true } : {}) });
  return saved ?? { ...row, keenable_id: m.id };
}

/** Active, and on the webhook once this server has a public https address. */
async function keep(row: db.Row) {
  const hook = !row.secret && hookFor(row);
  if (row.status === "active" && !hook) return;
  const m = await keenable("PATCH", `/v1/monitors/${row.keenable_id}`, { status: "active", ...(hook ? { webhook: hook } : {}) });
  await db.update("monitors", `id=eq.${row.id}`, { status: "active", ...(hook && m.webhook?.secret ? { secret: m.webhook.secret } : {}) });
  log({ org: row.org_id, monitor: row.id, resumed: row.status !== "active", webhook: !!(hook && m.webhook?.secret) });
}

async function pause(row: db.Row, why: string) {
  if (row.status !== "active" || !row.keenable_id) return;
  await keenable("PATCH", `/v1/monitors/${row.keenable_id}`, { status: "paused" });
  await db.update("monitors", `id=eq.${row.id}`, { status: "paused" });
  log({ org: row.org_id, monitor: row.id, paused: why });
}

async function drop(row: db.Row) {
  if (row.keenable_id) await keenable("DELETE", `/v1/monitors/${row.keenable_id}`);
  await db.remove("monitors", `id=eq.${row.id}`);
  log({ org: row.org_id, monitor: row.id, deleted: row.query });
}

/** Stores new pages; a page seen before is skipped. Returns how many were new. */
async function saveHits(row: db.Row, results: db.Row[]): Promise<number> {
  const hits = results.filter((r) => typeof r?.url === "string" && /^https?:\/\//.test(r.url)).map((r) => ({
    org_id: row.org_id, monitor_id: row.id, url: r.url.slice(0, 2000), title: r.title?.slice?.(0, 300) ?? null,
    summary: r.summary?.slice?.(0, 1000) ?? null, importance: Number.isInteger(r.importance) ? r.importance : null, published_at: r.published_at ?? null,
  }));
  return hits.length ? (await db.insertNew("monitor_hits", hits, "monitor_id,url")).length : 0;
}

/** No webhook (no public https address when it was created, or a local server): read its results, newest first,
 *  until a page brings nothing new. */
async function poll(row: db.Row) {
  let cursor: string | undefined;
  for (let n = 0; n < POLL_PAGES; n++) {
    const r = await keenable("GET", `/v1/monitors/${row.keenable_id}/results?limit=20${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!(await saveHits(row, r.data ?? [])) || !r.has_more || typeof r.next_cursor !== "string") return;
    cursor = r.next_cursor;
  }
}

// ── the org ──
/** The org's monitors follow its search-terms.md: new topics are created, unfinished creates finished, dropped topics
 *  deleted, paused monitors resumed. Each monitor fails on its own. */
async function sync(org: string) {
  const rows = await db.select("monitors", `org_id=eq.${org}&select=*`);
  const want = monitorQueries((await db.readFile(org, "search-terms.md")) ?? "");
  const each = (monitor: string | undefined, p: () => Promise<unknown>) => p().catch((e) => log({ org, monitor, monitors: String(e).slice(0, 500) }));
  for (const row of rows) await each(row.id, async () => {
    if (row.keenable_id) return want.includes(row.query) ? keep(row) : drop(row);
    // A create that did not finish. Keenable may have made the monitor: ask again under the same key, so it is not lost.
    const made = await create(org, row.query, row).catch(async (e) => {
      if (want.includes(row.query) || !(e instanceof KeenableError && e.status < 500)) throw e;
      await db.remove("monitors", `id=eq.${row.id}`); // refused, and no longer wanted: nothing was made
    });
    if (made && !want.includes(row.query)) await drop(made);
  });
  for (const query of want) if (!rows.some((r) => r.query === query)) await each(undefined, () => create(org, query));
}

/** Paid, and not paused in Settings. */
const monitorPaid = (o:Record<string,unknown>) => configuredMode()==="live"
  ? subscriptionAccess(modePlan(o)).paid
  : paid.has(planStatus(o));
const isActive = async (org: string) => {
  const [o] = await db.select("orgs", `id=eq.${org}&select=${configuredMode()==="live"?planColumns("live"):"plan_status"},monitors_paused_at`);
  return !!o && monitorPaid(o) && !o.monitors_paused_at;
};

/** Syncs the org's monitors now (the user changed the topics in Settings). */
export async function syncNow(org: string) {
  if (flag().on && await isActive(org)) await exclusive(() => sync(org));
}

/** Pauses or resumes the org's watch (Settings), at once. Paused: its monitors are paused at Keenable, and pages that
 *  still arrive wait. Resumed: the monitors follow search-terms.md again and the waiting pages go to triage. */
export async function setPaused(org: string, paused: boolean) {
  await db.update("orgs", `id=eq.${org}`, { monitors_paused_at: paused ? new Date().toISOString() : null });
  log({ org, monitors: paused ? "paused by the org" : "resumed by the org" });
  if (!flag().on) return;
  if (paused) await exclusive(async () => {
    for (const row of await db.select("monitors", `org_id=eq.${org}&select=*`))
      await pause(row, "paused by the org").catch((e) => log({ org, monitor: row.id, monitors: String(e).slice(0, 500) })); // the next pass tries again
  });
  else { await syncNow(org); void dispatch(org).catch((e) => log({ org, triage: String(e) })); }
}

const syncs = new Map<string, NodeJS.Timeout>();
/** search-terms.md changed (the search wrote it, or someone edited it): sync the org's monitors a minute later. */
export function syncSoon(org: string) {
  if (!flag().on) return;
  clearTimeout(syncs.get(org));
  syncs.set(org, setTimeout(() => {
    syncs.delete(org);
    if (!flag().on) return;
    exclusive(async () => { if (await isActive(org)) await sync(org); }).catch((e) => log({ org, monitors: String(e).slice(0, 500) }));
  }, timing.syncDelayMs).unref());
}

const dispatching = new Map<string, Promise<void>>();
/** Hands the org's new pages to its agent's triage job. One at a time per org, so a page never goes to two runs.
 *  Hits stay `new` while the agent is unset or down, or the org had its MONITOR_RUNS_PER_DAY runs in the last 24 hours. */
export function dispatch(org: string): Promise<void> {
  const busy = dispatching.get(org);
  if (busy) return busy;
  const p = dispatchNow(org).finally(() => dispatching.delete(org));
  dispatching.set(org, p);
  return p;
}

async function dispatchNow(org: string) {
  if (!flag().on || !env.AGENT_API_URL || !(await isActive(org))) return;
  const hits = await db.select("monitor_hits", `org_id=eq.${org}&state=eq.new&order=importance.desc.nullslast,created_at.asc&limit=${PAGES_PER_RUN}&select=id,url,title,summary`);
  if (!hits.length) return;
  const since = new Date(Date.now() - DAY).toISOString();
  const recent = new Set((await db.select("monitor_hits", `org_id=eq.${org}&state=eq.sent&sent_at=gte.${since}&select=run`)).map((h) => h.run));
  if (recent.size >= runsPerDay()) return log({ org, triage: "waiting", runsToday: recent.size, waiting: hits.length });
  const r = await fetch(`${env.AGENT_API_URL}/agent/runs`, {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { "content-type": "application/json", ...(env.AGENT_API_KEY ? { authorization: `Bearer ${env.AGENT_API_KEY}` } : {}) },
    body: JSON.stringify({ org, job: "triage", pages: hits.map(({ url, title, summary }) => ({ url, title, summary })) }),
  }).catch((e) => e as Error);
  const out: db.Row = r instanceof Error ? {} : await r.json().catch(() => ({}));
  log({ org, triage: hits.length, agent: r instanceof Error ? String(r) : r.status, run: out.id ?? out.error });
  if (r instanceof Error || r.status >= 500) return; // tried again on the next pass
  const ids = `id=in.(${hits.map((h) => h.id).join(",")})`;
  await db.update("monitor_hits", ids, r.ok && typeof out.id === "string" ? { state: "sent", run: out.id, sent_at: new Date().toISOString() } : { state: "failed" });
}

const soon = new Map<string, NodeJS.Timeout>();
/** A delivery wakes the org's triage within a minute, so pages arriving together go in one run. */
function dispatchSoon(org: string) {
  if (soon.has(org)) return;
  soon.set(org, setTimeout(() => {
    soon.delete(org);
    dispatch(org).catch((e) => log({ org, triage: String(e) }));
  }, timing.dispatchDelayMs).unref());
}

// ── what the app shows (GET /v1/monitors) ──
/** The org's monitors as the app shows them: the topics and their state, the latest pages and what became of them,
 *  and the triage runs used in the last 24 hours. No secrets or Keenable ids. */
export async function view(org: string, o: Record<string,unknown>) {
  const since = new Date(Date.now() - DAY).toISOString();
  const [rows, hits, sent, terms] = await Promise.all([
    db.select("monitors", `org_id=eq.${org}&select=id,query,status,keenable_id,created_at&order=created_at`),
    db.select("monitor_hits", `org_id=eq.${org}&select=monitor_id,url,title,importance,state,run,created_at,sent_at&order=created_at.desc&limit=30`),
    db.select("monitor_hits", `org_id=eq.${org}&state=eq.sent&sent_at=gte.${since}&select=run`),
    db.readFile(org, "search-terms.md"),
  ]);
  const want = monitorQueries(terms ?? ""), byUser = topicsByUser(terms ?? ""), runsToday = new Set(sent.map((h) => h.run)).size, perDay = runsPerDay();
  const topics = [
    ...rows.map((r) => ({ query: r.query as string, since: r.created_at as string,
      status: !want.includes(r.query) ? "stopping" : !r.keenable_id ? "starting" : r.status as string })),
    ...want.filter((q) => !rows.some((r) => r.query === q)).map((query) => ({ query, since: null, status: "starting" })),
  ];
  return {
    state: !flag().on ? "off" : !monitorPaid(o) ? "no_plan" : o.monitors_paused_at ? "paused" : "on",
    paused_at: o.monitors_paused_at ?? null,
    topics, topics_by: byUser ? "user" : "agent", max_topics: MAX_TOPICS,
    pages: hits.map((h) => ({
      url: h.url, title: h.title, importance: h.importance, found_at: h.created_at, sent_at: h.sent_at, run: h.run,
      topic: rows.find((r) => r.id === h.monitor_id)?.query ?? null,
      state: h.state === "new" ? (runsToday >= perDay ? "queued" : "waiting") : h.state,
    })),
    runs: { today: runsToday, per_day: perDay },
  };
}

// ── the loop ──
let paid = new Set<string>(), busy = false, timer: NodeJS.Timeout | undefined;

/** One pass over every org: the safety net behind syncSoon and dispatchSoon (a lapsed plan, a monitor Keenable
 *  disabled, a create or triage that failed, polling). Each step fails on its own: one error is logged, the rest go on. */
export async function tick() {
  if (busy || !env.KEENABLE_API_KEY) return; // no key: nothing to pause or watch, and the tables may not exist here
  busy = true;
  const step = (what: object, p: Promise<unknown>) => p.catch((e) => log({ monitors: String(e).slice(0, 500), ...what }));
  try {
    await exclusive(async () => {
      const f = flag();
      if (!f.on) {
        for (const row of await db.select("monitors", "select=*")) await step({ monitor: row.id }, pause(row, f.why!));
        return;
      }
      const mode=configuredMode();
      if (!mode) return;
      const column=mode==="live"?"creem_live_status":"plan_status";
      const entitled=mode==="live"?[...paid,"canceled"]:[...paid];
      const columns=mode==="live"?`id,${planColumns(mode)}`:"id";
      const orgs = (await db.select("orgs", `${column}=in.(${entitled.join(",")})&monitors_paused_at=is.null&select=${columns}`))
        .filter((o)=>mode==="test"||monitorPaid(o)).map((o) => o.id as string);
      for (const org of orgs) await step({ org }, sync(org));
      for (const row of await db.select("monitors", "select=*")) if (!orgs.includes(row.org_id)) await step({ monitor: row.id }, pause(row, "plan lapsed, or paused by the org"));
      for (const row of await db.select("monitors", "status=eq.active&secret=is.null&keenable_id=not.is.null&select=*"))
        await step({ monitor: row.id }, poll(row));
      for (const org of orgs) await step({ org }, dispatch(org));
    });
  } finally { busy = false; }
}

/** Runs the loop every hour (first pass after a minute). `paidStatuses`: the plan statuses that get monitors. */
export function start(paidStatuses: Set<string>) {
  paid = paidStatuses;
  if (timer) return;
  const f = flag();
  log({ monitors: f.on ? `on, ${webhookBase() ? `webhooks to ${webhookBase()}` : "polling (no https PUBLIC_API_URL or APP_URL)"}` : `off: ${f.why}` });
  const run = () => void tick().catch((e) => log({ monitors: String(e) }));
  setTimeout(run, 60_000).unref();
  timer = setInterval(run, TICK_MS).unref();
}

// ── the webhook ──
/** Standard Webhooks: base64 HMAC-SHA256 of `<id>.<timestamp>.<raw body>`, keyed with the secret after `whsec_`. */
export function signed(secret: string, raw: Buffer, h: IncomingHttpHeaders, now = Date.now()): boolean {
  const id = String(h["webhook-id"] ?? ""), ts = String(h["webhook-timestamp"] ?? "");
  if (!id || !/^\d{1,12}$/.test(ts) || Math.abs(now / 1000 - Number(ts)) > 300) return false;
  const want = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${ts}.`).update(raw).digest();
  return String(h["webhook-signature"] ?? "").split(" ").some((entry) => {
    const [v, sig] = entry.split(",");
    const got = Buffer.from(sig ?? "", "base64");
    return v === "v1" && got.length === want.length && timingSafeEqual(got, want);
  });
}

/** One delivery for the monitor row `id`: 404 unknown monitor, 400 bad signature, else 204 (also when the flag is off). */
export async function webhook(id: string, raw: Buffer, headers: IncomingHttpHeaders): Promise<204 | 400 | 404> {
  const [row] = UUID.test(id) ? await db.select("monitors", `id=eq.${id}&select=*`) : [];
  if (!row?.secret) return 404;
  if (!signed(row.secret, raw, headers)) return 400;
  let event: db.Row;
  try { event = JSON.parse(raw.toString("utf8")); } catch { return 400; }
  if (!flag().on) { log({ monitor: row.id, dropped: event?.type, why: flag().why }); return 204; }
  if (event?.type === "monitor.result.found") {
    const added = await saveHits(row, [event.data?.result]);
    log({ org: row.org_id, monitor: row.id, event: event.id, hit: added ? "new" : "seen" });
    if (added) dispatchSoon(row.org_id);
  } else if (event?.type === "monitor.disabled") {
    await db.update("monitors", `id=eq.${row.id}`, { status: "disabled" }); // the next pass turns it back on
    log({ org: row.org_id, monitor: row.id, disabled: event.data ?? null });
  }
  return 204;
}
