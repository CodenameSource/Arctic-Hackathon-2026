/** Loopback-only app preview and read-only synthetic workspace for the official template. */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { once } from "node:events";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../../app/dist", import.meta.url));
const draftFile = "drafts/exclusions.md";
const title = "Declaration on exclusion grounds (§§ 123–124 GWB)";
const syntheticDraft = "# Existing manual draft\n\n- [CONFIRM] Follow up with the company.\n";
const tender = (id, notice) => ({
  id, deal: null, files: [`tenders/${id}/${draftFile}`],
  md: `---
title: AI inference service with an OpenAI-compatible API
buyer: City of Chemnitz
country: DE
market: de
deadline: 2099-12-18
source: {name: TED ${notice}, url: "https://ted.europa.eu/en/notice/-/detail/${notice}"}
reqs:
  - name: "${title}"
    state: likely
    note: "Requires bidder review."
    draft: ${draftFile}
  - name: Trade register extract
    state: likely
    note: "Provide bidder registration evidence."
  - name: Professional liability insurance
    state: likely
  - name: Two comparable public-sector AI inference references
    state: hard
  - name: Technical equipment
    state: likely
---
`,
});
const workspace = { org: { id: "official-review-fixture", name: "Example Workspace" }, complete: true, billing: { paywall: false } };
const types = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

export const fixtureOwner = "fixture.owner.jwt";
export const fixtureOther = "fixture.other.jwt";
export const fixturePath = "tenders/chemnitz/official-form-working-copy.json";

export async function serveChemnitzFixture(port = 0) {
  const calls = [];
  const writes = [];
  const files = new Map([
    ["owner/tenders/chemnitz/tender.md", tender("chemnitz", "800874-2026").md],
    ["owner/tenders/other/tender.md", tender("other", "800875-2026").md],
  ]);
  const storage = createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const reply = (code, data) => res.writeHead(code, { "content-type": "application/json" }).end(JSON.stringify(data));
    if (url.pathname === "/auth/v1/user") {
      const match = req.headers.authorization?.match(/^Bearer fixture\.(owner|other)\.jwt$/);
      return match ? reply(200, { email: `${match[1]}@example.test` }) : reply(401, {});
    }
    if (url.pathname === "/rest/v1/orgs") {
      const match = url.searchParams.get("email")?.match(/^eq\.(owner|other)@example\.test$/);
      return reply(200, match ? [{ id: match[1], claimed_at: "2026-01-01" }] : []);
    }
    const match = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?org-files\/(.+)$/);
    if (!match) return reply(404, {});
    if (req.method === "GET") return files.has(match[1]) ? res.writeHead(200).end(files.get(match[1])) : reply(404, {});
    if (req.method !== "POST" || match[1] !== `owner/${fixturePath}`) return reply(403, {});
    let data = "";
    for await (const chunk of req) data += chunk;
    writes.push(match[1]);
    files.set(match[1], data);
    return reply(200, {});
  });
  storage.listen(0, "127.0.0.1");
  await once(storage, "listening");
  process.env.SUPABASE_URL = `http://127.0.0.1:${storage.address().port}`;
  process.env.SUPABASE_SECRET_KEY = "fixture-only";
  const { handler } = await import("../../api/server.ts");
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      const json = (n, data) => res.writeHead(n, { "content-type": "application/json" }).end(JSON.stringify(data));
      if (url.pathname.startsWith("/v1/")) {
        calls.push({ method: req.method, path: url.pathname });
        if (url.pathname.endsWith("/official-form-draft") || url.pathname.endsWith("/official-form-working-copy.json"))
          return handler(req, res);
        if (req.method !== "GET") return json(405, { error: { code: "fixture_read_only" } });
        if (url.pathname === "/v1/onboarding") return json(200, workspace);
        if (url.pathname === "/v1/tenders") return json(200, { tenders: [tender("chemnitz", "800874-2026"), tender("other", "800875-2026")] });
        if (/^\/v1\/tenders\/(chemnitz|other)\/buyer-map$/.test(url.pathname))
          return json(200, { map: null, outreach: {}, canResearch: false });
        if (/^\/v1\/files\/tenders\/(chemnitz|other)\/drafts\/exclusions.md$/.test(url.pathname))
          return res.writeHead(200, { "content-type": "text/markdown" }).end(syntheticDraft);
        return json(404, { error: { code: "fixture_not_found" } });
      }
      const root = url.pathname === "/";
      const file = resolve(dist, root ? "index.html" : "." + url.pathname);
      if (!file.startsWith(dist + sep)) return res.writeHead(404).end();
      let bytes = await readFile(file);
      if (root) bytes = bytes.toString().replace("<head>", '<head><script>localStorage.setItem("tendora.session",JSON.stringify({access_token:"fixture.owner.jwt"}))</script>');
      res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  server.once("close", () => storage.close());
  return { server, calls, files, writes, url: `http://127.0.0.1:${server.address().port}` };
}

if (import.meta.main) {
  const { url } = await serveChemnitzFixture(Number(process.env.PORT ?? 5188));
  console.log(`Synthetic draft fixture (saves stay in fixture memory): ${url}/#/tenders/chemnitz`);
}
