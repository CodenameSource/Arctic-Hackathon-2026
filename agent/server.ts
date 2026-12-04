// Org agent over HTTP (Hono): `node agent/server.ts`. Chat for the WhatsApp bridge (#17), background runs for the platform.
import { serve } from "@hono/node-server";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { stream } from "hono/streaming";
import { listen } from "./events.ts";
import { z } from "zod";
import { FileApiError, cleanPath, fileApi } from "./files.ts";
import { runAgent } from "./runtime.ts";
import { tenderSupportsOfficialForm } from "./official-form-working-copy.ts";
import { classifyExplicitFormFill } from "./form-fill-intent.ts";
import { formReviewOutputSchema, structuredFormReply } from "./form-review-output.ts";
import { activeSubmit, answer, chat, getRun, log, restoreRuns, startRun } from "./jobs.ts";
import { prepareSubmission, SubmissionBlocked, submissionFiles } from "./submission-readiness.ts";

const env = process.env;
const KEY = env.AGENT_API_KEY ?? "";

/** The orgs uuid, lowercased the way storage keys use it. */
const org = z.uuid().transform((s) => s.toLowerCase());
const json = <T extends z.ZodType>(schema: T) =>
  zValidator("json", schema, (r, c) => {
    if (!r.success) return c.json({ error: r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 400);
  });

/** A tender id: one path segment (the API's uuids). */
const tender = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "not a tender id");

/** A file of the org, or undefined if there is none: one cheap read through the file API before spending on the agent. */
async function readFile(org: string, path: string): Promise<string | undefined> {
  try { return await fileApi(org).read(path); } catch (e) {
    if (e instanceof FileApiError && e.status === 404) return undefined;
    throw e;
  }
}
async function requireFile(org: string, path: string, missing: string): Promise<void> {
  if ((await readFile(org, path)) === undefined) throw new HTTPException(404, { message: missing });
}
/** The org must exist and have a profile. */
const requireOrg = (id: string) => requireFile(id, "profile.md", `unknown org ${id}, or no profile.md yet`);

export const app = new Hono();

app.get("/healthz", (c) => c.json({ ok: true }));

if (KEY) app.use("/agent/*", bearerAuth({ token: KEY }));
app.use("/agent/*", bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "body too large" }, 413) }));

// One chat turn: the WhatsApp bridge contract. `session` (the sender's phone) keeps its own thread. `turn` names the turn's
// live events. With `accept: application/x-ndjson` the answer streams: one JSON line per step, then {reply} or {error}.
const chatBody = z.object({ org, session: z.string().min(1).max(128), text: z.string().trim().min(1).max(8000), turn: z.uuid().optional() });
app.post("/agent/chat", json(chatBody), async (c) => {
  const { org, session, text, turn = crypto.randomUUID() } = c.req.valid("json");
  await requireOrg(org);
  if (!c.req.header("accept")?.includes("application/x-ndjson")) return c.json({ reply: await chat(org, session, text, turn) });
  c.header("content-type", "application/x-ndjson");
  return stream(c, async (out) => {
    const line = (o: object) => out.write(`${JSON.stringify(o)}\n`).catch(() => {});
    const stop = listen((e) => { if (e.turn === turn && e.org === org && (e.kind === "step" || e.kind === "text")) void line({ kind: e.kind, text: e.text }); });
    try { await line({ reply: await chat(org, session, text, turn) }); }
    catch (e) { log({ chat: `${org}:${session}`, error: String(e) }); await line({ error: "agent failed" }); }
    finally { stop(); }
  });
});

// A form review never gets write, communication, or submission tools and does not persist its SDK transcript.
app.post("/agent/form-review", json(z.object({
  org, tender, text: z.string().trim().min(1).max(8000),
  latestUserMessage: z.string().trim().min(1).max(8000).optional(),
  evidenceOnly: z.boolean().optional(),
  verifiedPdf: z.literal(true).optional(),
})), async (c) => {
  const { org, tender, text, latestUserMessage, evidenceOnly, verifiedPdf } = c.req.valid("json");
  if (!KEY || !env.ANTHROPIC_API_KEY)
    throw new HTTPException(503, {message:"Keyed form review is not configured."});
  const only = `tenders/${tender}/`;
  const notice = await readFile(org, `${only}tender.md`);
  if (!notice || (!verifiedPdf && !tenderSupportsOfficialForm(notice)))
    throw new HTTPException(404, {message:"No supported buyer form for this tender."});
  const source = fileApi(org);
  const allow = (path: string) => {
    const p = cleanPath(path);
    return !evidenceOnly && (p === "profile.md" || p === `${only}tender.md` || p === `${only}application.md`);
  };
  const refuse = async (): Promise<never> => { throw new Error("Form review is read-only and scoped to this tender."); };
  const files = {
    ...source,
    list: async () => evidenceOnly ? [] : (await source.list(only)).filter((entry) => allow(entry.path)),
    read: (path:string) => allow(path) ? source.read(path) : refuse(),
    download: refuse, write: refuse, setPicture: refuse, createTender: refuse,
  };
  const result = await runAgent({ org, files, prompt:text, effort:"low", formReview:true, outputSchema:formReviewOutputSchema, signal:AbortSignal.timeout(90_000) });
  if (!result.ok) throw new HTTPException(502, {message:"Form review failed."});
  const response = structuredFormReply(result.structured);
  if (!response) throw new HTTPException(502, {message:"The agent did not return a structured form review. Try again."});
  // Intent comes from the current user's message alone. Draft contents and generated prose cannot authorize applying edits.
  const autoApply = !evidenceOnly && latestUserMessage && response.action && response.action.kind !== "open_section"
    && await classifyExplicitFormFill(latestUserMessage,c.req.raw.signal).catch(() => false);
  return c.json({ ...response, ...(autoApply ? {autoApply:true} : {}) });
});

// A tender search, the application for one tender, or its submission, in the background; poll GET /agent/runs/:id.
// triage: new pages from the platform's Keenable Monitors (api/monitors.ts), kept as tenders when they are open notices.
const page = z.object({ url: z.url({ protocol: /^https?$/ }).max(2000), title: z.string().max(300).nullish(), summary: z.string().max(1000).nullish() });
const runBody = z.object({ org, job: z.enum(["search", "triage", "apply", "submit", "research"]).default("search"), tender: tender.optional(), ifMissing: z.boolean().optional(), pages: z.array(page).min(1).max(20).optional() })
  .refine((b) => ["search", "triage"].includes(b.job) || b.tender, { path: ["tender"], message: "required for a tender job" })
  .refine((b) => b.job !== "triage" || b.pages, { path: ["pages"], message: "required when job is triage" });
app.post("/agent/runs", json(runBody), async (c) => {
  const { org, job, tender, ifMissing, pages } = c.req.valid("json");
  await requireOrg(org);
  if (job === "apply" || job === "research") await requireFile(org, `tenders/${tender}/tender.md`, `unknown tender ${tender}`);
  if (job === "submit") {
    const plan = await prepareSubmission(tender!, submissionFiles(fileApi(org)));
    if (activeSubmit(org, tender!)) throw new HTTPException(409, { message: "A submit run is already in progress." });
    return c.json(startRun(org, job, tender, false, plan), 202);
  }
  if (job === "triage") return c.json(startRun(org, job, undefined, false, undefined, pages), 202);
  return c.json(startRun(org, job, job === "search" ? undefined : tender, ifMissing), 202);
});

app.get("/agent/runs/:id", (c) => {
  const run = getRun(c.req.param("id"));
  return run ? c.json(run) : c.json({ error: "unknown run" }, 404);
});

// The user's answer to a submit run's open question. Never logged or echoed: it may be a password.
app.post("/agent/runs/:id/answer", json(z.object({ question: z.string().min(1).max(64), text: z.string().min(1).max(2000) })), (c) => {
  const { question, text } = c.req.valid("json");
  const r = answer(c.req.param("id"), question, text);
  if (r === "unknown run") return c.json({ error: r }, 404);
  if (r === "not open") return c.json({ error: "that question is not the open one" }, 409);
  return c.json({ ok: true });
});

app.notFound((c) => c.json({ error: "not found" }, 404));
app.onError((e, c) => {
  if (e instanceof SubmissionBlocked) return c.json({ error: e.message, code: e.code }, 409);
  if (e instanceof HTTPException) return c.json({ error: e.message || (e.status === 401 ? "unauthorized" : "error") }, e.status);
  log({ error: String(e), path: c.req.path });
  return c.json({ error: "agent failed" }, 500);
});

if (import.meta.main) {
  if (!env.TENDORA_API_URL) throw new Error("TENDORA_API_URL is not set: the agent reads org files through the file API");
  const port = Number(env.PORT ?? 8788);
  // No key → only this machine may call us.
  const hostname = env.HOST ?? (KEY ? "0.0.0.0" : "127.0.0.1");
  restoreRuns(); // runs survive a restart: AGENT_STATE_DIR/runs.json
  serve({ fetch: app.fetch, port, hostname }, () => log({ listening: `${hostname}:${port}`, files: env.TENDORA_API_URL, auth: KEY ? "bearer" : "none (localhost only)" }));
}
