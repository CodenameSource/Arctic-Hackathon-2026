// Self-check, no Claude and no real API: node agent/check.ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { cleanPath, fileApi } from "./files.ts";
import { checkOrg, guard } from "./runtime.ts";
import { frontMatter, withId } from "./tools.ts";

// paths
assert.equal(cleanPath("profile.md"), "profile.md");
assert.equal(cleanPath("./tenders/a/tender.md"), "tenders/a/tender.md");
for (const bad of ["", "/etc/passwd", "../x", "tenders/../../x", "a//b", "a\\b", "tenders/./x"]) assert.throws(() => cleanPath(bad), bad);

// org ids
assert.equal(checkOrg("verda"), "verda");
assert.equal(checkOrg("8f14e45f-ceea-467f-a0e6-0b3e5c8a1d2c"), "8f14e45f-ceea-467f-a0e6-0b3e5c8a1d2c");
for (const bad of ["../x", "a/b", "", "-x", "a b"]) assert.throws(() => checkOrg(bad), bad);

// tools allowed
const opts = { signal: new AbortController().signal } as Parameters<typeof guard>[2];
for (const ok of ["mcp__tendora__read_file", "mcp__tendora__create_tender", "mcp__keenable__search_web_pages"])
  assert.equal((await guard(ok, {}, opts)).behavior, "allow", ok);
for (const no of ["Bash", "Read", "Write", "WebFetch", "mcp__keenable__delete_monitor"])
  assert.equal((await guard(no, {}, opts)).behavior, "deny", no);

// front matter
const md = "---\nid: wrong\ntitle: X\nfit: 4\n---\n\n## Summary\nhi";
assert.equal(frontMatter(md), "id: wrong\ntitle: X\nfit: 4");
assert.equal(withId(md, "t1"), "---\nid: t1\ntitle: X\nfit: 4\n---\n\n## Summary\nhi");
assert.match(withId("no front matter", "t2"), /^---\nid: t2\n---/);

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
const files = fileApi("acme", base, "k");
await files.write("tenders/a b/tender.md", "x");
assert.equal(await files.read("tenders/a b/tender.md"), "x");
assert.deepEqual(await files.createTender("T", (id) => withId("---\ntitle: T\n---", id)), { id: "t9", path: "tenders/t9/tender.md" });
assert.equal(store.get("tenders/t9/tender.md"), "---\nid: t9\ntitle: T\n---");
assert.deepEqual((await files.list("tenders/")).map((f) => f.path), ["tenders/a b/tender.md", "tenders/t9/tender.md"]);
await assert.rejects(files.read("missing.md"), /404/);
assert.ok(seen.every((s) => s.endsWith(" acme Bearer k")), "every call carries the org and the key");
assert.ok(seen.includes("PUT /files/tenders/a%20b/tender.md acme Bearer k"));
stub.close();
console.log("ok");
