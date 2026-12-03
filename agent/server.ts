// Org agent over HTTP (Hono): `node agent/server.ts`. Chat for the WhatsApp bridge (#17), background runs for the platform.
import { serve } from "@hono/node-server";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { FileApiError, fileApi } from "./files.ts";
import { activeSubmit, answer, chat, getRun, log, restoreRuns, startRun } from "./jobs.ts";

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
/** A submit run needs the application, approved by the user in deal.json, and no other submit run of it going. */
async function requireApproved(org: string, tender: string): Promise<void> {
  const conflict = (message: string) => new HTTPException(409, { message });
  let deal: { approved_at?: unknown } | undefined;
  try { deal = JSON.parse((await readFile(org, `tenders/${tender}/deal.json`)) ?? "null") ?? undefined; } catch { deal = undefined; }
  if (!deal?.approved_at) throw conflict(`tender ${tender}: the application is not approved (deal.json has no approved_at)`);
  if ((await readFile(org, `tenders/${tender}/application.md`)) === undefined) throw conflict(`tender ${tender}: no application.md`);
  if (activeSubmit(org, tender)) throw conflict(`tender ${tender}: a submit run is already going`);
}
/** The org must exist and have a profile. */
const requireOrg = (id: string) => requireFile(id, "profile.md", `unknown org ${id}, or no profile.md yet`);

export const app = new Hono();

app.get("/healthz", (c) => c.json({ ok: true }));

if (KEY) app.use("/agent/*", bearerAuth({ token: KEY }));
app.use("/agent/*", bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ error: "body too large" }, 413) }));

// One chat turn: the WhatsApp bridge contract. `session` (the sender's phone) keeps its own thread.
app.post("/agent/chat", json(z.object({ org, session: z.string().min(1).max(128), text: z.string().trim().min(1).max(8000) })), async (c) => {
  const { org, session, text } = c.req.valid("json");
  await requireOrg(org);
  return c.json({ reply: await chat(org, session, text) });
});

// A tender search, the application for one tender, or its submission, in the background; poll GET /agent/runs/:id.
const runBody = z.object({ org, job: z.enum(["search", "apply", "submit", "research"]).default("search"), tender: tender.optional(), ifMissing: z.boolean().optional() })
  .refine((b) => b.job === "search" || b.tender, { path: ["tender"], message: "required for a tender job" });
app.post("/agent/runs", json(runBody), async (c) => {
  const { org, job, tender, ifMissing } = c.req.valid("json");
  await requireOrg(org);
  if (job === "apply" || job === "research") await requireFile(org, `tenders/${tender}/tender.md`, `unknown tender ${tender}`);
  if (job === "submit") await requireApproved(org, tender!);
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
