// Self-check, no Claude and no real API: node agent/check.ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanPath, fileApi } from "./files.ts";
import { ALLOWED_TOOLS, checkOrg, forgetNeedsAuth, options } from "./runtime.ts";
import { badFrontMatter, frontMatter, readOnly, withId } from "./tools.ts";
import { BUYER_FORMAT, TENDER_FORMAT, applyPrompt, searchPrompt, systemPrompt } from "./prompts.ts";

// paths
assert.equal(cleanPath("profile.md"), "profile.md");
assert.equal(cleanPath("./tenders/a/tender.md"), "tenders/a/tender.md");
for (const bad of ["", "/etc/passwd", "../x", "tenders/../../x", "a//b", "a\\b", "tenders/./x"]) assert.throws(() => cleanPath(bad), bad);

// org ids are the orgs uuids
const uuid = "8f14e45f-ceea-467f-a0e6-0b3e5c8a1d2c";
assert.equal(checkOrg(uuid), uuid);
for (const bad of ["verda", "../x", `${uuid}/x`, "", uuid.toUpperCase()]) assert.throws(() => checkOrg(bad), bad);

// tools: no built-ins, only our tools and Keenable search/fetch, nothing else auto-approved
const o = options(uuid, fileApi(uuid, "http://x", "k"));
assert.deepEqual(o.tools, []);
assert.equal(o.permissionMode, "dontAsk");
assert.deepEqual(o.settingSources, []);
assert.equal(o.strictMcpConfig, true);
assert.deepEqual(o.settings, { disableClaudeAiConnectors: true });
assert.ok(ALLOWED_TOOLS.every((t) => /^mcp__(tendora__|keenable__(search_web_pages|fetch_page_content)$)/.test(t)));

// front matter
const md = "---\nid: wrong\ntitle: X\nfit: 4\n---\n\n## Summary\nhi";
assert.equal(frontMatter(md), "id: wrong\ntitle: X\nfit: 4");
assert.equal(withId(md, "t1"), "---\nid: t1\ntitle: X\nfit: 4\n---\n\n## Summary\nhi");
assert.match(withId("no front matter", "t2"), /^---\nid: t2\n---/);

// prompts: odds right after chance, the buyer file in the system prompt and the search
assert.match(TENDER_FORMAT, /\nchance: .*\nodds: .*\n  basis: [\s\S]*\n  file: buyers\//);
assert.match(BUYER_FORMAT, /\nname: [\s\S]*\ncountry: [\s\S]*\nids: [\s\S]*\nchecked: [\s\S]*## Past awards[\s\S]*## Patterns/);
assert.ok(systemPrompt(uuid).includes(BUYER_FORMAT) && systemPrompt(uuid).includes("- buyers/<slug>.md:"));
assert.match(searchPrompt("2026-12-03"), /buyers\/[\s\S]*90 days[\s\S]*checked: 2026-12-03/);
assert.ok(![TENDER_FORMAT, BUYER_FORMAT, systemPrompt(uuid), searchPrompt("x")].some((p) => p.includes("\u2014")), "no em dash");

// the agent never writes the deal room or deal.json (the app's and the API's)
for (const p of ["documents/d1/a.pdf", "tenders/t1/deal.json", "./tenders/t1/deal.json"]) assert.ok(readOnly(p), p);
for (const p of ["profile.md", "tenders/t1/tender.md", "tenders/t1/application.md", "tenders/t1/drafts/cover-letter.md", "tenders/t1/drafts/deal.json"]) assert.equal(readOnly(p), null, p);
assert.throws(() => readOnly("tenders/../deal.json"));

// prompts: the apply job knows its tender, the format and the read-only deal.json
const ap = applyPrompt("2026-12-03", "t1");
for (const s of ["Today is 2026-12-03", "tenders/t1/tender.md", "tenders/t1/application.md", "tenders/t1/drafts/", "needs-you", "method: portal", "Never invent"]) assert.ok(ap.includes(s), s);
assert.match(systemPrompt(uuid), /deal\.json is the platform's .*: read it, never write it/);
assert.ok(!/\u2014/.test(ap + systemPrompt(uuid)), "no em dash");

// front matter the app can't parse is refused, with a hint to quote (the e2e apply run wrote this note unquoted)
assert.equal(badFrontMatter("---\ntitle: X\nnote: \"a: b\"\n---\nbody"), null);
assert.equal(badFrontMatter("no front matter"), null);
assert.match(badFrontMatter("---\ndocs:\n  - note: Price to fill in. Eligibility line: PQ number\n---\n")!, /double quotes/);
assert.match(badFrontMatter("---\ntitle: X\n")!, /closing ---/);
assert.match(badFrontMatter("---\nsteps:\n  - Register\n  - Upload in this order: a, b\n---\n")!, /steps .*double quotes/);
assert.equal(badFrontMatter("---\nsteps:\n  - Register\n  - \"Upload in this order: a, b\"\n---\n"), null);

// file API client against a stub: headers, encoding, tender creation
const seen: string[] = [];
const store = new Map<string, string>();
const stub = createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  seen.push(`${req.method} ${req.url} ${req.headers["x-org-id"]} ${req.headers.authorization}`);
  const path = decodeURIComponent(req.url!.replace(/^\/files\/?/, "").split("?")[0]);
  if (req.method === "POST" && req.url === "/tenders") return res.end(JSON.stringify({ id: "t9", path: "tenders/t9/tender.md" }));
  if (req.method === "PUT") return store.set(path, body), res.writeHead(204).end();
  if (req.method === "GET" && req.url!.startsWith("/files?")) return res.end(JSON.stringify([...store.keys()].map((p) => ({ path: p }))));
  if (req.method === "GET" && store.has(path)) return res.end(store.get(path));
  res.writeHead(404).end("nope");
}).listen(0);
const base = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
const files = fileApi(uuid, base, "k");
await files.write("tenders/a b/tender.md", "x");
assert.equal(await files.read("tenders/a b/tender.md"), "x");
assert.deepEqual(await files.createTender("T", (id) => withId("---\ntitle: T\n---", id)), { id: "t9", path: "tenders/t9/tender.md" });
assert.equal(store.get("tenders/t9/tender.md"), "---\nid: t9\ntitle: T\n---");
assert.deepEqual((await files.list("tenders/")).map((f) => f.path), ["tenders/a b/tender.md", "tenders/t9/tender.md"]);
await assert.rejects(files.read("missing.md"), /404/);
assert.ok(seen.every((s) => s.endsWith(` ${uuid} Bearer k`)), "every call carries the org and the key");
assert.ok(seen.includes(`PUT /files/tenders/a%20b/tender.md ${uuid} Bearer k`));

// runs route: an apply run needs a tender id, and that tender of that org. No case here starts a run.
process.env.TENDORA_API_URL = base;
process.env.INTERNAL_API_KEY = "k";
const { app } = await import("./server.ts");
const post = async (body: object) => {
  const r = await app.request("/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return [r.status, (await r.json()).error];
};
assert.deepEqual(await post({ org: uuid, job: "apply" }), [400, "tender: required when job is apply"]);
assert.equal((await post({ org: uuid, job: "apply", tender: "../x" }))[0], 400);
assert.equal((await post({ org: uuid, job: "bid", tender: "t9" }))[0], 400);
assert.deepEqual(await post({ org: uuid, job: "apply", tender: "t9" }), [404, `unknown org ${uuid}, or no profile.md yet`]);
await files.write("profile.md", "# Example Oy");
assert.deepEqual(await post({ org: uuid, job: "apply", tender: "nope" }), [404, "unknown tender nope"]);
stub.close();

// A stale needs-auth for keenable goes; other servers' entries stay. No cache file is fine.
const cfg = mkdtempSync(join(tmpdir(), "agent-check-"));
forgetNeedsAuth(["keenable"], cfg);
writeFileSync(join(cfg, "mcp-needs-auth-cache.json"), JSON.stringify({ keenable: { timestamp: 1 }, other: { timestamp: 2 } }));
forgetNeedsAuth(["keenable"], cfg);
assert.deepEqual(JSON.parse(readFileSync(join(cfg, "mcp-needs-auth-cache.json"), "utf8")), { other: { timestamp: 2 } });
console.log("ok");
