// Keenable Monitors (#70): standing web searches that bring new tenders between full searches. docs/monitors.md.
// Each paid org gets up to 3 monitors, one per topic in the `monitors:` list of its search-terms.md (written by the
// org agent's search). New pages arrive on POST /webhooks/keenable/<monitor row id>, or by polling when this server
// has no public https address. Every few minutes the new pages of an org go to the org agent's `triage` job.
//
// Feature flag: KEENABLE_MONITORS, on unless 0 / off / false, and always off without KEENABLE_API_KEY. Off: the
// monitors are paused (not deleted), deliveries are answered 204 and dropped, nothing reaches the agent.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import * as db from "./db.ts";

const env = process.env;
const log = (o: object) => console.log(JSON.stringify({ t: new Date().toISOString(), ...o }));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const MAX_PER_ORG = 3;
const EVENTS = ["monitor.result.found", "monitor.disabled"];
const TICK_MS = 15 * 60_000, DISPATCH_DELAY_MS = 60_000, PAGES_PER_RUN = 20;

/** The feature flag, and why it is off. */
export function flag(): { on: boolean; why?: string } {
  if (/^(0|off|false|no)$/i.test(env.KEENABLE_MONITORS ?? "")) return { on: false, why: "KEENABLE_MONITORS=0" };
  if (!env.KEENABLE_API_KEY) return { on: false, why: "no KEENABLE_API_KEY" };
  return { on: true };
}

/** Where Keenable can reach this server: the first https one of PUBLIC_API_URL and APP_URL (the app mounts the API). */
function webhookBase(): string | undefined {
  return [env.PUBLIC_API_URL, env.APP_URL].find((u) => u?.startsWith("https://"))?.replace(/\/+$/, "");
}
const hookFor = (row: db.Row) => { const base = webhookBase(); return base && { url: `${base}/webhooks/keenable/${row.id}`, events: EVENTS }; };

/** The topics in the `monitors:` list of search-terms.md's front matter, at most MAX_PER_ORG. */
export function monitorQueries(md: string): string[] {
  const front = md.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? "";
  const list = front.match(/^monitors:[ \t]*\r?\n((?:[ \t]+-.*(?:\r?\n|$))+)/m)?.[1] ?? "";
  const topics = list.split(/\r?\n/).map((l) => l.replace(/^\s*-\s*/, "").trim().replace(/^(["'])(.*)\1$/, "$2").trim());
  return [...new Set(topics.filter((t) => t.length >= 10 && t.length <= 300))].slice(0, MAX_PER_ORG);
}

async function keenable(method: string, path: string, body?: object, idempotencyKey?: string): Promise<db.Row> {
  const r = await fetch(`${env.KEENABLE_API_URL ?? "https://api.keenable.ai"}${path}`, {
    method, signal: AbortSignal.timeout(15_000), body: body && JSON.stringify(body),
    headers: { "x-api-key": env.KEENABLE_API_KEY ?? "", "content-type": "application/json", ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}) },
  });
  if (method === "DELETE" && r.status === 404) return {}; // already gone
  if (!r.ok) throw new Error(`keenable ${method} ${path.split("?")[0]}: ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.status === 204 ? {} : r.json().catch(() => ({}));
}

// ── one monitor ──
async function create(org: string, query: string) {
  const row = await db.insert("monitors", { org_id: org, query });
  try {
    const hook = hookFor(row);
    const m = await keenable("POST", "/v1/monitors", {
      name: `crispy-tenders ${org.slice(0, 8)}: ${query}`.slice(0, 200),
      search: { query, max_results: 10 },
      metadata: { org, monitor: row.id },
      ...(hook ? { webhook: hook } : {}),
    }, row.id); // a retried create returns the same monitor
    await db.update("monitors", `id=eq.${row.id}`, { keenable_id: m.id, secret: m.webhook?.secret ?? null });
    log({ org, monitor: row.id, created: m.id, webhook: !!hook });
  } catch (e) {
    await db.remove("monitors", `id=eq.${row.id}`);
    throw e;
  }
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

// ── the org ──
/** The org's monitors follow its search-terms.md: new topics are created, dropped ones deleted, paused ones resumed. */
async function sync(org: string, rows: db.Row[]) {
  const want = monitorQueries((await db.readFile(org, "search-terms.md")) ?? "");
  for (const row of rows) {
    if (!row.keenable_id) await db.remove("monitors", `id=eq.${row.id}`); // a create that never finished
    else if (!want.includes(row.query)) await drop(row);
    else await keep(row);
  }
  for (const query of want) if (!rows.some((r) => r.keenable_id && r.query === query)) await create(org, query);
}

/** Hands the org's new pages to its agent's triage job. Hits stay `new` while the agent is unset or down. */
export async function dispatch(org: string) {
  if (!flag().on || !env.AGENT_API_URL) return;
  const [o] = await db.select("orgs", `id=eq.${org}&select=plan_status`);
  if (!paid.has(o?.plan_status)) return;
  const hits = await db.select("monitor_hits", `org_id=eq.${org}&state=eq.new&order=importance.desc.nullslast,created_at.asc&limit=${PAGES_PER_RUN}&select=id,url,title,summary`);
  if (!hits.length) return;
  const r = await fetch(`${env.AGENT_API_URL}/agent/runs`, {
    method: "POST", signal: AbortSignal.timeout(15_000),
    headers: { "content-type": "application/json", ...(env.AGENT_API_KEY ? { authorization: `Bearer ${env.AGENT_API_KEY}` } : {}) },
    body: JSON.stringify({ org, job: "triage", pages: hits.map(({ url, title, summary }) => ({ url, title, summary })) }),
  }).catch((e) => e as Error);
  const out: db.Row = r instanceof Error ? {} : await r.json().catch(() => ({}));
  log({ org, triage: hits.length, agent: r instanceof Error ? String(r) : r.status, run: out.id ?? out.error });
  if (r instanceof Error || r.status >= 500) return; // tried again on the next tick
  const ids = `id=in.(${hits.map((h) => h.id).join(",")})`;
  await db.update("monitor_hits", ids, r.ok && typeof out.id === "string" ? { state: "sent", run: out.id } : { state: "failed" });
}

const soon = new Map<string, NodeJS.Timeout>();
/** A delivery wakes the org's triage within a minute, so pages arriving together go in one run. */
function dispatchSoon(org: string) {
  if (soon.has(org)) return;
  soon.set(org, setTimeout(() => {
    soon.delete(org);
    dispatch(org).catch((e) => log({ org, triage: String(e) }));
  }, DISPATCH_DELAY_MS).unref());
}

// ── the loop ──
let paid = new Set<string>(), busy = false, timer: NodeJS.Timeout | undefined;

/** One pass over every org. Each step fails on its own: one org's error is logged and the others go on. */
export async function tick() {
  if (busy || !env.KEENABLE_API_KEY) return; // no key: nothing to pause or watch, and the tables may not exist here
  busy = true;
  const step = (what: object, p: Promise<unknown>) => p.catch((e) => log({ monitors: String(e).slice(0, 500), ...what }));
  try {
    const rows = await db.select("monitors", "select=*");
    const f = flag();
    if (!f.on) {
      for (const row of rows) await step({ monitor: row.id }, pause(row, f.why!));
      return;
    }
    const orgs = (await db.select("orgs", `plan_status=in.(${[...paid].join(",")})&select=id`)).map((o) => o.id as string);
    for (const org of orgs) await step({ org }, sync(org, rows.filter((r) => r.org_id === org)));
    for (const row of rows) if (!orgs.includes(row.org_id)) await step({ monitor: row.id }, pause(row, "plan lapsed"));
    // No webhook (no public https address when it was created, or a local server): read the results instead.
    for (const row of await db.select("monitors", "status=eq.active&secret=is.null&keenable_id=not.is.null&select=*"))
      await step({ monitor: row.id }, keenable("GET", `/v1/monitors/${row.keenable_id}/results?limit=20`).then((r) => saveHits(row, r.data ?? [])));
    for (const org of orgs) await step({ org }, dispatch(org));
  } finally { busy = false; }
}

/** Runs the loop every 15 minutes (first pass after a minute). `paidStatuses`: the plan statuses that get monitors. */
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
    await db.update("monitors", `id=eq.${row.id}`, { status: "disabled" }); // the next tick turns it back on
    log({ org: row.org_id, monitor: row.id, disabled: event.data ?? null });
  }
  return 204;
}
