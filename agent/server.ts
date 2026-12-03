// Org agent over HTTP (Hono): `node agent/server.ts`. Chat for the WhatsApp bridge (#17), background runs for the platform.
import { serve } from "@hono/node-server";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { FileApiError, fileApi } from "./files.ts";
import { chat, getRun, log, startRun } from "./jobs.ts";

const env = process.env;
const KEY = env.AGENT_API_KEY ?? "";

/** The orgs uuid, lowercased the way storage keys use it. */
const org = z.uuid().transform((s) => s.toLowerCase());
const json = <T extends z.ZodType>(schema: T) =>
  zValidator("json", schema, (r, c) => {
    if (!r.success) return c.json({ error: r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") }, 400);
  });

/** The org must exist and have a profile: one cheap read through the file API before spending on the agent. */
async function requireOrg(id: string): Promise<void> {
  try { await fileApi(id).read("profile.md"); } catch (e) {
    if (e instanceof FileApiError && e.status === 404) throw new HTTPException(404, { message: `unknown org ${id}, or no profile.md yet` });
    throw e;
  }
}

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

// A tender search in the background; poll GET /agent/runs/:id.
app.post("/agent/runs", json(z.object({ org, job: z.literal("search").default("search") })), async (c) => {
  const { org } = c.req.valid("json");
  await requireOrg(org);
  return c.json(startRun(org), 202);
});

app.get("/agent/runs/:id", (c) => {
  const run = getRun(c.req.param("id"));
  return run ? c.json(run) : c.json({ error: "unknown run" }, 404);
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
  serve({ fetch: app.fetch, port, hostname }, () => log({ listening: `${hostname}:${port}`, files: env.TENDORA_API_URL, auth: KEY ? "bearer" : "none (localhost only)" }));
}
