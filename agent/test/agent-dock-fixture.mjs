/** Loopback-only chat preview; no real backend or agent. */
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
title: ${id === "chemnitz" ? "AI inference service with an OpenAI-compatible API" : "Digital archive software"}
buyer: ${id === "chemnitz" ? "City of Chemnitz" : "City of Leipzig"}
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
const workspace = { org: { id: "chat-preview-fixture", name: "Example Workspace" }, complete: true, formChatPilot: true, billing: { paywall: false } };
const types = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

export async function serveChatFixture(port = 0, { pilot = true } = {}) {
  const calls = [];
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      const json = (n, data) => res.writeHead(n, { "content-type": "application/json" }).end(JSON.stringify(data));
      if (url.pathname.startsWith("/v1/")) {
        calls.push({ method: req.method, path: url.pathname });
        if (req.method === "POST" && url.pathname === "/v1/agent/chat") {
          let raw = "";
          for await (const chunk of req) raw += chunk;
          const body = JSON.parse(raw);
          calls.at(-1).body = body;
          await new Promise((resolve) => setTimeout(resolve, 600));
          return json(200, { reply: body.context?.tender
            ? `[Preview] Answer for ${body.context.tender}.`
            : `[Preview] Answer for ${body.context?.page ?? "general"}.` });
        }
        if (req.method !== "GET") return json(405, { error: { code: "fixture_read_only" } });
        if (url.pathname === "/v1/onboarding") return json(200, {...workspace, formChatPilot:pilot});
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
      if (root) bytes = bytes.toString().replace("<body>", '<body><div style="height:26px;background:#fff2dc;padding:0 .6rem;font:12px/26px system-ui">LOCAL PREVIEW · Simulated replies</div>').replace("<head>", '<head><style>:root{--ct-preview-offset:26px}</style><script>localStorage.setItem("tendora.session",JSON.stringify({access_token:"fixture-only"}))</script>');
      res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" }).end(bytes);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  return { server, calls, url: `http://127.0.0.1:${server.address().port}` };
}

if (import.meta.main) {
  const { url } = await serveChatFixture(Number(process.env.PORT ?? 5198));
  console.log(`Chat fixture: ${url}/#/tenders/chemnitz`);
}
