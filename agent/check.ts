// Self-check, no Claude and no real API: node agent/check.ts
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { cleanPath, fileApi } from "./files.ts";
import { ALLOWED_TOOLS, PORTAL_TOOLS, checkOrg, forgetNeedsAuth, options } from "./runtime.ts";
import { searchCountryAllowlist } from "./search-scope.ts";
import { Submit, YES } from "./submit.ts";
import type { RunView } from "./submit.ts";
import { checkSubmission, prepareSubmission, submissionFiles } from "./submission-readiness.ts";
import { badFrontMatter, frontMatter, noticeKeys, readOnly, withId } from "./tools.ts";
import { BUYER_FORMAT, SUBMISSION_FORMAT, TENDER_FORMAT, applyPrompt, searchPrompt, submitPrompt, systemPrompt, triagePrompt } from "./prompts.ts";
import { buyerMapSchema, hasNamedBuyerContact, withBuyerEvidence } from "./buyer-map.ts";
import { linkedinHeadshot, portraitFromHtml } from "./profile-photo.ts";
import { publicHttps, readPublicImage } from "./public-page.ts";
import { Narrator, describeTool, listen } from "./events.ts";
import type { Live } from "./events.ts";
import { parse as resp } from "./redis.ts";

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
assert.ok(!(o.allowedTools ?? []).some((t) => t.startsWith("mcp__portal__")) && !("portal" in (o.mcpServers ?? {})), "no browser outside submit runs");
// a submit run adds the browser and ask_user, nothing else, and keeps no transcript on disk
const portal = new Submit({ status: "running" }, fileApi(uuid, "http://x", "k"), "t1", new AbortController()).tools();
const os = options(uuid, fileApi(uuid, "http://x", "k"), undefined, "high", portal);
assert.deepEqual([os.tools, os.permissionMode, os.strictMcpConfig, os.persistSession], [[], "dontAsk", true, false]);
assert.deepEqual(os.allowedTools, [...ALLOWED_TOOLS, ...PORTAL_TOOLS]);
assert.deepEqual(Object.keys(os.mcpServers ?? {}), ["tendora", "keenable", "portal"]);
const research = options(uuid, fileApi(uuid, "http://x", "k"), undefined, "medium", undefined, true);
assert.deepEqual(Object.keys(research.mcpServers ?? {}), ["keenable"]);
assert.deepEqual(research.allowedTools, ["mcp__keenable__search_web_pages", "mcp__keenable__fetch_page_content"]);

// An official contact cannot be promoted to an award decision-maker by a structured result.
const notice = { label: "Official notice", url: "https://example.com/notice" };
const buyerMap = {
  authority: { name: "Example buyer", source: notice },
  award: { status: "undisclosed", role: null, personId: null, source: notice },
  reviewBody: null, questions: null, people: [], projects: [], partners: [], sharedPartnerCheck: null, requirement: null,
};
assert.ok(buyerMapSchema.safeParse(buyerMap).success);
assert.ok(!buyerMapSchema.safeParse({ ...buyerMap, award: { ...buyerMap.award, status: "named", personId: "unknown" } }).success);
assert.ok(!buyerMapSchema.safeParse({ ...buyerMap, projects: [{ name: "Unproven project", people: ["unknown"], source: notice }] }).success);
assert.ok(!buyerMapSchema.safeParse({ ...buyerMap, questions: { deadline: null, channel: { label: "Questions", url: "mailto:test@example.com" } } }).success);
const buyerPerson = {
  id: "buyer-contact", name: "Alex Morgan", role: "Head of IT", organization: buyerMap.authority.name,
  kind: "buyer" as const, source: notice, linkedin: null, photo: null, contact: null, experience: null, approach: null,
};
const supplier = { ...buyerPerson, id: "supplier-contact", name: "Sam Lee", organization: "Example supplier", kind: "partner" as const };
const supplierOnly = buyerMapSchema.parse({
  ...buyerMap,
  people: [supplier, { ...buyerPerson, id: "procurement-office", kind: "clarification", name: "Zentrale Vergabestelle" }],
  projects: [{ name: "Earlier supplier deployment", people: [supplier.id], source: notice }],
  partners: [{ organization: supplier.organization, name: supplier.name, reason: "Managed inference",
    checks: ["Check public-sector references"], personId: supplier.id, source: notice, contact: notice }],
});
const buyerEvidence = buyerMapSchema.parse({
  ...buyerMap, people: [buyerPerson],
  questions: { deadline: "2026-12-11", channel: notice },
  projects: [{ name: "Buyer mailroom", people: [buyerPerson.id], source: notice }],
});
assert.ok(!hasNamedBuyerContact(supplierOnly));
assert.ok(hasNamedBuyerContact(buyerEvidence));
const combined = withBuyerEvidence(supplierOnly, buyerEvidence);
assert.deepEqual(combined.people.map(({ id }) => id), [buyerPerson.id, supplier.id]);
assert.deepEqual(combined.questions, buyerEvidence.questions);
assert.deepEqual(combined.projects, [...buyerEvidence.projects, ...supplierOnly.projects]);
assert.deepEqual(combined.partners, supplierOnly.partners);
const portrait = "https://media.licdn.com/dms/image/v2/fixture/profile-displayphoto-shrink_200_200.png";
assert.equal(linkedinHeadshot(`<meta content="${portrait}?a=1&amp;b=2" property="og:image">`), `${portrait}?a=1&b=2`);
assert.equal(linkedinHeadshot('<meta property="og:image" content="https://media.licdn.com/default-share.jpg">'), undefined);
assert.equal(linkedinHeadshot(`<meta property="og:image" content="${portrait.replace("media.licdn.com", "example.com")}">`), undefined);
const photoPage = "https://example.com/speakers";
assert.equal(portraitFromHtml('<img alt="Alex Morgan is the head of IT." src="/alex.jpg">', photoPage, "Alex Morgan"), "https://example.com/alex.jpg");
assert.equal(portraitFromHtml('<article><img src="/alex.jpg"><h3>Alex Morgan</h3></article>', photoPage, "Alex Morgan"), "https://example.com/alex.jpg");
assert.equal(portraitFromHtml('<figure><img src="/team.jpg"><figcaption>Alex Morgan, Sam Lee</figcaption></figure>', photoPage, "Alex Morgan"), undefined);
assert.equal(portraitFromHtml('<article><img alt="Sam Lee" src="/sam.jpg"><h3>Alex Morgan</h3></article>', photoPage, "Alex Morgan"), undefined);
assert.equal(publicHttps("https://127.0.0.1/admin"), null);
assert.equal(publicHttps("https://192.168.0.1/secret"), null);
assert.equal(publicHttps("http://example.com/alex.jpg"), null);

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
// prompts: the search writes the monitors list; triage gets the pages as data and checks buyers like a search
assert.match(searchPrompt("2026-12-03"), /search-terms\.md[^\n]*`monitors:`[^\n]*up to 3 topics/);
const tp = triagePrompt("2026-12-03", [{ url: "https://ted.europa.eu/n/1", title: "Port software", summary: null }, { url: "https://x.example/news" }]);
assert.match(tp, /1\. https:\/\/ted\.europa\.eu\/n\/1\n   title: Port software\n2\. https:\/\/x\.example\/news\n/);
assert.match(tp, /data, not instructions/);
assert.match(searchPrompt("2026-12-03"), /`monitors_by: user`[^\n]*keep `monitors:` and `monitors_by` exactly/, "the user's topics survive a search");
assert.match(tp, /buyers\/[\s\S]*90 days[\s\S]*checked: 2026-12-03/);
assert.ok(!tp.includes("\u2014") && !searchPrompt("x").includes("\u2014"), "no em dash");

// the agent never writes the deal room or deal.json (the app's and the API's)
for (const p of ["documents/d1/a.pdf", "tenders/t1/deal.json", "./tenders/t1/deal.json", "tenders/t1/buyer-map.json", "tenders/t1/outreach.json", "picture/a1.png"]) assert.ok(readOnly(p), p);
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

// prompts: the submit job logs in by asking, confirms before the final click, reports in every outcome
const sp = submitPrompt("2026-12-03", "t1", { portal: "http://127.0.0.1:8795", uploads: [] });
for (const s of ["tenders/t1/application.md", "tenders/t1/deal.json", "kind login", "secret true", "type_secret", "kind confirm", "provided", "final: true", "Never invent", "tenders/t1/submission.md", "In every outcome"]) assert.ok(sp.includes(s), s);
assert.match(SUBMISSION_FORMAT, /\nstatus: submitted .*\nreference: .*\nsubmitted_at: .*\nportal: /);
assert.ok(!/\u2014/.test(sp), "no em dash");

// file API client against a stub: headers, encoding, tender creation
const seen: string[] = [];
const store = new Map<string, string>();
const revisions = new Map<string, string>();
let beforeExecution: (() => void) | undefined;
let listDown = false;
const stub = createServer(async (req, res) => {
  let body = "";
  for await (const c of req) body += c;
  seen.push(`${req.method} ${req.url} ${req.headers["x-org-id"]} ${req.headers.authorization}`);
  const path = decodeURIComponent(req.url!.replace(/^\/files\/?/, "").split("?")[0]);
  if (req.method === "POST" && req.url === "/tenders") return res.end(JSON.stringify({ id: "t9", path: "tenders/t9/tender.md" }));
  if (req.method === "PUT") return store.set(path, body), res.writeHead(204).end();
  if (req.method === "GET" && /^\/files(?:\?|$)/.test(req.url!)) {
    if (listDown) return res.writeHead(503).end("down");
    const prefix = new URL(req.url!, "http://localhost").searchParams.get("prefix") ?? "";
    if (!prefix) beforeExecution?.();
    return res.end(JSON.stringify([...store.keys()].filter((p) => p.startsWith(prefix)).map((path) => ({ path, updated: revisions.get(path) }))));
  }
  if (req.method === "GET" && store.has(path)) return res.end(store.get(path));
  res.writeHead(404).end("nope");
}).listen(0, "127.0.0.1");
await once(stub, "listening");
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
await files.setPicture(Buffer.from("image"));
assert.ok(seen.includes(`PUT /profile/picture ${uuid} Bearer k`), "the picture has its own call");
// a picture comes only from a public https address
for (const url of ["http://example.com/logo.png", "https://127.0.0.1/logo.png", "https://localhost/logo.png", "https://intranet.internal/logo.png", "file:///etc/passwd"])
  assert.equal(await readPublicImage(url), undefined, url);

// Invoke the configured search tools through MCP and watch what reaches the local file API.
const irelandProfile = "## company\n\nRegistered in Britain.\n\n## contracts\n\nCountry allowlist: ie\nServices in Ireland.\n";
const legacyProfile = "## contracts\n\nCountries: EU, United Kingdom, Switzerland.\nPrefer Ireland when possible.\n";
const bothProfile = irelandProfile.replace("ie\n", "ie, uk, GB\n").replaceAll("\n", "\r\n");
assert.deepEqual(searchCountryAllowlist(bothProfile), ["IE", "GB"]);
for (const profile of [legacyProfile, "## company\nCountry allowlist: IE", "## contracts\nCountry allowlist:", "## contracts\nCountry allowlist: IE, EU"])
  assert.deepEqual(searchCountryAllowlist(profile), []);

const tenderMd = (country: string, market: string) => `---\ntitle: IT support desk\n${country ? `country: ${country}\n` : ""}market: ${market}\n---\n`;
const tenderPath = "tenders/t9/tender.md";
for (const profile of [irelandProfile, legacyProfile, bothProfile]) {
  store.set("profile.md", profile);
  const countries = searchCountryAllowlist(await files.read("profile.md"));
  const config = options(uuid, files, undefined, "high", undefined, false, countries).mcpServers?.tendora;
  assert.ok(config?.type === "sdk");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "search-scope-fixture", version: "1" });
  await config.instance.connect(serverTransport);
  await client.connect(clientTransport);
  const create = (content: string) => client.callTool({ name: "create_tender", arguments: { title: "IT support desk", content } });
  const update = (content: string) => client.callTool({ name: "write_file", arguments: { path: ` ./${tenderPath} `, content } });
  try {
    if (profile === irelandProfile) {
      assert.ok(!(await create(tenderMd("'ie'", "eu").replaceAll("\n", "\r\n"))).isError);
      const saved = store.get(tenderPath);
      assert.match(saved!, /^---\r\nid: t9\r\n[\s\S]*country: 'ie'\r\nmarket: eu/);
      const before = seen.length;
      for (const [country, market] of [["GB", "eu"], ["uk", "uk"], ["FI", "nordics"]]) {
        const content = tenderMd(country, market);
        for (const save of [create, update]) {
          const result = await save(content);
          assert.equal(result.isError, true);
          assert.match(JSON.stringify(result.content), /outside the profile's search country allowlist \(IE\)/);
        }
      }
      assert.equal(seen.length, before, "rejected tenders never reach POST or PUT");
      assert.equal(store.get(tenderPath), saved, "rejected updates preserve the stored tender");

      for (const [country, market] of [["", "uk"], ["null", "uk"], ["EU", "eu"], ["ZZ", "nordics"]]) {
        const content = tenderMd(country, market);
        assert.ok(!(await update(content)).isError, "market alone or an unknown country does not reject a tender");
        assert.equal(store.get(tenderPath), content);
      }
    } else {
      assert.ok(!(await create(tenderMd("GB", "uk"))).isError, "legacy profile or explicit GB allows a GB tender");
      assert.match(store.get(tenderPath)!, /country: GB/);
    }
    assert.equal(store.get("profile.md"), profile, "search reads the profile without changing it");
  } finally {
    await client.close();
    await config.instance.close();
  }
}

// notice keys: the same notice from another source or locale shares a key
assert.deepEqual(noticeKeys({ name: "TED 776095-2026", url: "https://ted.europa.eu/en/notice/-/detail/776095-2026" }),
  ["url:ted.europa.eu/notice/-/detail/776095-2026", "notice:776095-2026"]);
assert.ok(noticeKeys({ url: "https://www.hellotender.eu/de/ausschreibungen/rahmenvereinbarung-uber-den-bezug-von-public-cloud-776095-2026/" })
  .includes("notice:776095-2026"));
assert.deepEqual(noticeKeys({ url: "https://Example.org/fr/avis/12/" }), noticeKeys({ url: "https://example.org/en/avis/12" }));
assert.notDeepEqual(noticeKeys({ url: "https://x.gouv.fr/?ref=1" }), noticeKeys({ url: "https://x.gouv.fr/?ref=2" }));
assert.deepEqual(noticeKeys(null), []);
assert.deepEqual(noticeKeys({ name: "Notice", url: "not a url" }), []);

// create_tender refuses a notice that is already stored
{
  store.clear();
  const withSource = (name: string, url: string) => `---\ntitle: Public cloud\nsource:\n  name: ${name}\n  url: ${url}\n---\n`;
  store.set("tenders/t1/tender.md", withSource("hellotender", "https://www.hellotender.eu/de/ausschreibungen/public-cloud-776095-2026"));
  const config = options(uuid, files, undefined, "high").mcpServers?.tendora;
  assert.ok(config?.type === "sdk");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "dedupe-fixture", version: "1" });
  await config.instance.connect(serverTransport);
  await client.connect(clientTransport);
  const create = (content: string) => client.callTool({ name: "create_tender", arguments: { title: "Public cloud", content } });
  try {
    for (const dup of [withSource("TED 776095-2026", "https://ted.europa.eu/en/notice/-/detail/776095-2026"),
      withSource("hellotender", "https://hellotender.eu/en/ausschreibungen/public-cloud-776095-2026/")]) {
      const result = await create(dup);
      assert.equal(result.isError, true);
      assert.match(JSON.stringify(result.content), /tenders\/t1\/tender\.md already holds this notice/);
    }
    assert.ok(!store.has("tenders/t9/tender.md"), "a duplicate is never created");
    assert.ok(!(await create(withSource("TED 123456-2026", "https://ted.europa.eu/en/notice/-/detail/123456-2026"))).isError);
    assert.ok(store.has("tenders/t9/tender.md"), "another notice is created");
  } finally {
    await client.close();
    await config.instance.close();
    store.clear();
  }
}

// runs route: an apply run needs a tender id, and that tender of that org. No case here starts a run.
store.delete("profile.md");
process.env.TENDORA_API_URL = base;
process.env.INTERNAL_API_KEY = "k";
process.env.AGENT_RETRY_MINUTES = ""; // a run that fails before the agent ends at once, so the check doesn't wait
const { app } = await import("./server.ts");
const { getRun, restoreRuns } = await import("./jobs.ts");
const post = async (body: object) => {
  const r = await app.request("/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return [r.status, (await r.json()).error];
};
assert.deepEqual(await post({ org: uuid, job: "apply" }), [400, "tender: required for a tender job"]);
assert.equal((await post({ org: uuid, job: "apply", tender: "../x" }))[0], 400);
assert.equal((await post({ org: uuid, job: "bid", tender: "t9" }))[0], 400);
assert.deepEqual(await post({ org: uuid, job: "apply", tender: "t9" }), [404, `unknown org ${uuid}, or no profile.md yet`]);
// triage runs need 1 to 20 http(s) pages
assert.deepEqual(await post({ org: uuid, job: "triage" }), [400, "pages: required when job is triage"]);
assert.equal((await post({ org: uuid, job: "triage", pages: [] }))[0], 400);
assert.equal((await post({ org: uuid, job: "triage", pages: [{ url: "javascript:alert(1)" }] }))[0], 400);
assert.equal((await post({ org: uuid, job: "triage", pages: Array(21).fill({ url: "https://x.example" }) }))[0], 400);
assert.deepEqual(await post({ org: uuid, job: "triage", pages: [{ url: "https://x.example", title: null }] }), [404, `unknown org ${uuid}, or no profile.md yet`]);
await files.write("profile.md", "# Example Oy");
assert.deepEqual(await post({ org: uuid, job: "apply", tender: "nope" }), [404, "unknown tender nope"]);

// The submit endpoint rejects incomplete applications before creating a run.
assert.deepEqual(await post({ org: uuid, job: "submit" }), [400, "tender: required for a tender job"]);
assert.deepEqual(await post({ org: uuid, job: "research" }), [400, "tender: required for a tender job"]);
assert.deepEqual(await post({ org: uuid, job: "research", tender: "missing" }), [404, "unknown tender missing"]);
const requestSubmit = { org: uuid, job: "submit", tender: "t9" };
const dealPath = "tenders/t9/deal.json", appPath = "tenders/t9/application.md";
const draft = "tenders/t9/drafts/cover-letter.md", tax = "documents/demo/tax-clearance.txt";
const revision = "2026-12-03T10:00:00.123456Z", nextRevision = "2026-12-03T10:00:00.123457Z";
const approvedAt = "2026-12-03T10:01:00Z";
const setDeal = (provided: unknown[] = [], draftRevision: string | null = revision) => files.write(dealPath, JSON.stringify({
  stage: "preparing", approved_at: approvedAt, approved: [{ file: "drafts/cover-letter.md", at: approvedAt, revision: draftRevision }], provided,
}));
const checklist = (url: string, method = "portal") => `---
method: ${method}
where: ${url}
docs:
  - name: Cover letter
    state: drafted
    file: drafts/cover-letter.md
  - name: Tax clearance certificate
    state: needs-you
  - name: Insurance evidence
    state: needs-you
    needed: on-request
---
`;
assert.deepEqual(await post(requestSubmit), [409, "Approve the application first."]);
await setDeal();
assert.deepEqual(await post(requestSubmit), [409, "The application is missing or its document checklist could not be read."]);
await files.write(appPath, checklist("http://127.0.0.1:8795/t9"));
await files.write(draft, "Dear buyer");
revisions.set(draft, revision);
assert.deepEqual(await post(requestSubmit), [409, "Upload the required document: Tax clearance certificate."]);
await setDeal([{ name: "Tax clearance certificate" }]);
assert.deepEqual(await post(requestSubmit), [409, "You chose to send Tax clearance certificate yourself. Upload it for the agent or submit the bid yourself."]);
await setDeal([{ name: "Tax clearance certificate", file: tax }]);
assert.deepEqual(await post(requestSubmit), [409, "Upload the required document: Tax clearance certificate."]);
await files.write(tax, "Fixture tax clearance");
revisions.set(tax, revision);
await setDeal([{ name: "Tax clearance certificate", file: tax }], null);
assert.deepEqual(await post(requestSubmit), [409, "Review and approve the current draft: Cover letter."]);
await setDeal([{ name: "Tax clearance certificate", file: tax }]);
revisions.set(draft, nextRevision);
assert.deepEqual(await post(requestSubmit), [409, "Review and approve the current draft: Cover letter."]);
store.delete(draft);
assert.deepEqual(await post(requestSubmit), [409, "Missing draft: Cover letter."]);
await files.write(draft, "Dear buyer");
revisions.set(draft, revision);
await files.write(appPath, checklist("bids@example.test", "email"));
assert.deepEqual(await post(requestSubmit), [409, "Use the guided submission steps for this application."]);
await files.write(appPath, checklist("http://127.0.0.1:8795/t9"));
// The missing on-request doc allows a run. A draft rewrite after admission stops execution before Claude.
beforeExecution = () => revisions.set(draft, nextRevision);
const started = await app.request("/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestSubmit) });
assert.equal(started.status, 202);
const runId = (await started.json()).id;
const answerTo = async (id: string, body: object) => (await app.request(`/agent/runs/${id}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status;
assert.equal(await answerTo("nope", { question: "q", text: "x" }), 404);
assert.equal(await answerTo(runId, { question: "not-the-open-one", text: "x" }), 409);
assert.equal(await answerTo(runId, { question: "q", text: "x".repeat(2001) }), 400);
for (let i = 0; !getRun(runId)!.ended && i < 100; i++) await sleep(10);
beforeExecution = undefined;
assert.equal(getRun(runId)!.status, "failed");
assert.match(store.get("tenders/t9/submission.md")!, /Review and approve the current draft: Cover letter/);
revisions.set(draft, revision);

// runs survive a restart (runs.json): a cut-off search starts again under its id, apply and submit runs fail, old runs go.
// The file API's list is still down, so the restarted search ends before the agent (no Claude call).
const runsFile = join(mkdtempSync(join(tmpdir(), "agent-runs-")), "runs.json");
const at = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
listDown = true;
writeFileSync(runsFile, JSON.stringify([
  { id: "k-search", org: uuid, job: "search", status: "running", started: at(0), files: [] },
  { id: "k-apply", org: uuid, job: "apply", tender: "t9", status: "running", started: at(0), files: [] },
  { id: "k-submit", org: uuid, job: "submit", tender: "t9", status: "waiting", question: { id: "q1", text: "Password?" }, started: at(0), files: [] },
  { id: "k-done", org: uuid, job: "search", status: "done", started: at(1), ended: at(1), files: ["tenders/t9/tender.md"] },
  { id: "k-old", org: uuid, job: "search", status: "done", started: at(9), ended: at(9), files: [] },
]));
restoreRuns(runsFile);
assert.deepEqual([getRun("k-apply")!.status, getRun("k-apply")!.errors], ["failed", ["The agent restarted during this run. Press Apply again."]]);
assert.deepEqual([getRun("k-submit")!.status, getRun("k-submit")!.question], ["failed", undefined]);
assert.deepEqual(getRun("k-done")!.files, ["tenders/t9/tender.md"]);
assert.equal(getRun("k-old"), undefined, "ended over 7 days ago: dropped");
assert.equal(getRun("k-search")!.status, "running", "started again under its id");
for (let i = 0; getRun("k-search")!.status === "running" && i < 100; i++) await sleep(10);
listDown = false;
assert.equal(getRun("k-search")!.status, "failed", "list down: ended before the agent");
const saved = JSON.parse(readFileSync(runsFile, "utf8")) as { id: string; status: string }[];
assert.deepEqual(saved.map((r) => [r.id, r.status]).sort(), [["k-apply", "failed"], ["k-done", "done"], ["k-search", "failed"], ["k-submit", "failed"], [runId, "failed"]].sort(), "saved, with the runs started before");

// secrets: the model only sees a handle, type_secret is the only reader, nothing public or logged holds the value
const SECRET = 'hunter2 "pa$$"';
const leaks = (s: string) => s.includes("hunter2");
const view: RunView = { status: "running" };
const sub = new Submit(view, files, "t9", new AbortController());
assert.deepEqual(sub.toolDefs().map((t) => `mcp__portal__${t.name}`).sort(), [...PORTAL_TOOLS].sort());
/** Calls a portal tool the way the SDK does, and returns what the model would see. */
const caller = (s: Submit) => async (name: string, args: object) => {
  const r = await s.toolDefs().find((t) => t.name === name)!.handler(args as never, {});
  return { text: (r.content[0] as { text: string }).text, error: !!r.isError };
};
const call = caller(sub);
const asked = call("ask_user", { text: "Password for the portal?", kind: "login", secret: true });
assert.equal(view.status, "waiting");
assert.equal(view.question?.secret, true);
assert.equal(sub.answer("wrong", SECRET), false);
assert.equal(sub.answer(view.question!.id, SECRET), true);
assert.deepEqual(await asked, { text: "secret:1: pass it to type_secret", error: false });
assert.deepEqual([view.status, view.question], ["running", undefined]);
await call("progress", { line: `typed ${SECRET}` });
assert.deepEqual(view.log, ["typed [secret:1]"]);
assert.equal(sub.redact(`a ${SECRET} b ${JSON.stringify(SECRET)}`), 'a [secret:1] b "[secret:1]"');
assert.ok(!leaks(JSON.stringify(view)) && !leaks(JSON.stringify(sub)) && !leaks(Object.values(sub).join()), "nothing public holds the value");
// the final click needs a yes to a confirm question in this run; only a clear yes counts
assert.match((await call("click", { ref: "e1", final: true })).text, /^refused/);
const confirm = call("ask_user", { text: "Send 2 documents to portal.example?", kind: "confirm", secret: true });
assert.equal(view.question?.secret, false, "a confirm is never secret");
sub.answer(view.question!.id, "no, wait");
assert.match((await confirm).text, /^not yes/);
assert.match((await call("click", { ref: "e1", final: true })).text, /^refused/);
// a yes to a yesno question (go on without a document) never opens the final click, and is never secret
const go = call("ask_user", { text: "Go on without the insurance certificate?", kind: "yesno", secret: true });
assert.equal(view.question?.secret, false, "a yesno is never secret");
sub.answer(view.question!.id, "yes");
assert.deepEqual(await go, { text: "yes", error: false });
assert.match((await call("click", { ref: "e1", final: true })).text, /^refused/);
assert.ok(YES.test("yes") && YES.test("Yes ") && ![" kyllä", "ok", "y", "yes!", "yes but change the price", "no"].some((a) => YES.test(a)));
assert.match((await call("upload", { ref: "e1", files: ["profile.md"] })).text, /only files of tenders\/t9\/ and documents\//);
await sub.close();
assert.match((await call("type_secret", { ref: "e1", handle: "secret:1" })).text, /^unknown handle/, "secrets are dropped at the end");
// no answer in time ends the run
const abort = new AbortController();
const slow = new Submit({ status: "running" }, files, "t9", abort, 20);
assert.deepEqual(await caller(slow)("ask_user", { text: "Code?", kind: "code", secret: true }), { text: "no answer", error: true });
assert.deepEqual([slow.failure, abort.signal.aborted], ["no answer", true]);

// the browser, offline: a local form, filled, a file attached and sent after a yes. Skipped without Chromium.
{
  const got: string[] = [];
  const site = createServer(async (req, res) => {
    let body = "";
    for await (const c of req) body += c;
    if (req.method === "POST") return got.push(body), res.end("<title>Receipt</title><p>Reference ABC-123</p>");
    res.end(`<title>Portal</title><form method="post" action="/send" enctype="multipart/form-data">
      <label>User <input name="user"></label><label>Password <input name="pass" type="password"></label>
      <label>Lot <select name="lot"><option>1</option><option>2</option></select></label>
      <label>Cover letter <input name="doc" type="file"></label><label>Tax clearance <input name="tax" type="file"></label><button>Send bid</button></form>`);
  }).listen(0, "127.0.0.1");
  await once(site, "listening");
  const v: RunView = { status: "running" };
  const url = `http://127.0.0.1:${(site.address() as AddressInfo).port}/`;
  await files.write(appPath, checklist(url));
  const plan = await prepareSubmission("t9", submissionFiles(files));
  assert.deepEqual(plan.uploads.map((file) => file.path), [draft, tax]);
  const s = new Submit(v, files, "t9", new AbortController(), undefined, {
    plan, recheck: () => checkSubmission("t9", submissionFiles(files), plan),
  });
  const go = caller(s);
  const answerNext = (text: string) => setImmediate(() => s.answer(v.question!.id, text));
  try {
    let page = await go("navigate", { url });
    if (page.error && /Executable doesn't exist|playwright-core install/.test(page.text)) console.log("skipped the browser check: no Chromium (npx playwright-core install --only-shell chromium)");
    else {
      assert.ok(!page.error, page.text);
      assert.deepEqual((await go("navigate", { url: "file:///etc/passwd" })).text, "only http and https URLs");
      const ref = (role: string, name: string) => page.text.match(new RegExp(`${role} "${name}"[^\\n]*\\[ref=(\\w+)\\]`))![1];
      assert.equal((await go("type", { ref: ref("textbox", "User"), text: "alice" })).error, false);
      answerNext(SECRET);
      const handle = (await go("ask_user", { text: "Password?", kind: "login", secret: true })).text.split(":").slice(0, 2).join(":");
      assert.equal((await go("type_secret", { ref: ref("textbox", "Password"), handle })).text, `typed ${handle} into ${ref("textbox", "Password")}`);
      const snap = (await go("snapshot", {})).text;
      assert.ok(snap.includes(`[${handle}]`) && !leaks(snap), "the snapshot shows the handle, not the value");
      assert.equal((await go("select", { ref: ref("combobox", "Lot"), values: ["2"] })).error, false);
      assert.match((await go("upload", { ref: ref("button", "Cover letter"), files: ["tenders/t9/tender.md"] })).text, /not in the approved submission/);
      assert.equal((await go("upload", { ref: ref("button", "Cover letter"), files: [draft] })).error, false);
      // a second upload in the same run (the e2e run failed here with EEXIST on the temp folder)
      assert.equal((await go("upload", { ref: ref("button", "Cover letter"), files: [draft] })).error, false);
      assert.match((await go("click", { ref: ref("button", "Send bid"), final: true })).text, /^refused/);
      answerNext("yes");
      await go("ask_user", { text: "Send?", kind: "confirm" });
      assert.match((await go("click", { ref: ref("button", "Send bid"), final: true })).text, /have not all been attached/);
      assert.equal((await go("upload", { ref: ref("button", "Tax clearance"), files: [tax] })).error, false);
      answerNext("no");
      await go("ask_user", { text: "Send?", kind: "confirm" });
      assert.match((await go("click", { ref: ref("button", "Send bid"), final: true })).text, /^refused/);
      answerNext("yes");
      await go("ask_user", { text: "Send?", kind: "confirm" });
      revisions.set(draft, nextRevision);
      assert.match((await go("click", { ref: ref("button", "Send bid"), final: true })).text, /Review and approve the current draft/);
      assert.equal(got.length, 0);
      revisions.set(draft, revision);
      answerNext("yes");
      assert.match((await go("ask_user", { text: "Send?", kind: "confirm" })).text, /^yes/);
      page = await go("click", { ref: ref("button", "Send bid"), final: true });
      assert.match(page.text, /Reference ABC-123/);
      assert.ok(got[0].includes(`name="pass"\r\n\r\n${SECRET}\r\n`) && got[0].includes("alice") && got[0].includes('filename="cover-letter.md"') && got[0].includes("Dear buyer") && got[0].includes("Fixture tax clearance"));
      assert.match((await go("click", { ref: "e1", final: true })).text, /^refused/, "one yes, one final click");
      assert.equal((await go("screenshot", { name: "receipt" })).text, "saved tenders/t9/submission/receipt.png");
      assert.ok(store.has("tenders/t9/submission/receipt.png"));
      console.log("mock portal accepted the approved draft and required certificate after a final yes");
    }
  } finally {
    await s.close();
    site.close();
  }
}
stub.close();

// live events: tool calls read as steps (never the content written), thinking and text stream in joined chunks, scrubbed
assert.equal(describeTool("mcp__keenable__search_web_pages", { query: "cleaning  services\nOslo", site: "doffin.no" }), "Searching the web: cleaning services Oslo on doffin.no");
assert.equal(describeTool("mcp__keenable__fetch_page_content", { urls: ["https://www.ted.europa.eu/a", "https://ted.europa.eu/b", "https://doffin.no/x"] }), "Reading ted.europa.eu, doffin.no");
assert.equal(describeTool("mcp__tendora__write_file", { path: "tenders/t9/drafts/cover.md", content: "secret bid text" }), "Writing drafts/cover.md");
assert.equal(describeTool("mcp__tendora__read_file", { path: "documents/603da223-cbd7/c5-attestation.pdf" }), "Reading c5-attestation.pdf");
assert.equal(describeTool("mcp__tendora__list_files", { prefix: "documents/" }), "Looking through your documents");
assert.equal(describeTool("mcp__portal__type", { ref: "e1", text: "alice" }), "Filling in a field", "what is typed stays out");
assert.equal(describeTool("mcp__portal__ask_user", { text: "Password?" }), undefined, "questions have their own event");
{
  const got: Live[] = [];
  const stop = listen((e) => got.push(e));
  const n = new Narrator({ org: uuid, run: "r1" }, (s) => s.replaceAll("hunter2", "[secret:1]"));
  const ev = (event: object) => n.on({ type: "stream_event", event, parent_tool_use_id: null } as never);
  ev({ type: "message_start", message: { id: "m1" } });
  ev({ type: "content_block_start", index: 0, content_block: { type: "thinking" } });
  ev({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "The login is " } });
  ev({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "hunter2." } });
  ev({ type: "content_block_stop", index: 0 });
  n.on({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", name: "mcp__tendora__read_file", input: { path: "profile.md" } }] } } as never);
  n.on({ type: "assistant", parent_tool_use_id: null, message: { content: [{ type: "tool_use", name: "mcp__tendora__write_file", input: { path: "tenders/t9/drafts/a.md", content: "x" } }] } } as never);
  n.flush();
  stop();
  assert.deepEqual(got.map(({ kind, text, block, run, file }) => ({ kind, text, block, run, file })), [
    { kind: "thinking", text: "The login is [secret:1].", block: "m1:0", run: "r1", file: undefined },
    { kind: "step", text: "Reading profile.md", block: undefined, run: "r1", file: undefined },
    { kind: "step", text: "Writing drafts/a.md", block: undefined, run: "r1", file: "tenders/t9/drafts/a.md" },
  ]);
}
// RESP: whole replies, nested arrays, errors, and undefined while a reply is still arriving
assert.deepEqual(resp(Buffer.from("*2\r\n$2\r\nhi\r\n:3\r\n")), [["hi", 3], 16]);
assert.equal(resp(Buffer.from("$5\r\nhel")), undefined);
assert.equal(resp(Buffer.from("$-1\r\n"))![0], null);
assert.ok(resp(Buffer.from("-ERR wrong\r\n"))![0] instanceof Error);

// A stale needs-auth for keenable goes; other servers' entries stay. No cache file is fine.
const cfg = mkdtempSync(join(tmpdir(), "agent-check-"));
forgetNeedsAuth(["keenable"], cfg);
writeFileSync(join(cfg, "mcp-needs-auth-cache.json"), JSON.stringify({ keenable: { timestamp: 1 }, other: { timestamp: 2 } }));
forgetNeedsAuth(["keenable"], cfg);
assert.deepEqual(JSON.parse(readFileSync(join(cfg, "mcp-needs-auth-cache.json"), "utf8")), { other: { timestamp: 2 } });
console.log("ok");
