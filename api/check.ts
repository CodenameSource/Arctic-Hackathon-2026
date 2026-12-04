// End-to-end check against the local Supabase stack (`supabase start`): node api/check.ts
// signup → status → sections → documents → complete → verify, plus auth, revisions, idempotency, errors and org scoping.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";

if (!process.env.SUPABASE_SECRET_KEY) { // local stack keys are the same on every machine and not secret
  const s = JSON.parse(execFileSync("npx", ["-y", "supabase", "status", "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  Object.assign(process.env, { SUPABASE_URL: s.API_URL, SUPABASE_SECRET_KEY: s.SECRET_KEY });
}
delete process.env.AGENT_API_URL;
process.env.WHATSAPP_NUMBER = "15550001111";
process.env.INTERNAL_API_KEY = "internal-check-key-0123456789abcdef";
// CREEM, stubbed: the product's price and checkouts; webhooks are signed here with the test secret.
Object.assign(process.env, { CREEM_API_KEY: "creem_test_check", CREEM_PRODUCT_ID: "prod_check", CREEM_WEBHOOK_SECRET: "whsec_check", APP_URL: "http://localhost:5173", FREE_MESSAGES: "1" });
const checkouts: any[] = [], realFetch = globalThis.fetch;
// Keenable Monitors, stubbed: every call is recorded; creates hand out a webhook secret and keep their idempotency key
// (`loseNextCreate` makes one, then answers 504 as if the answer was lost); results list two polled pages.
const keenableCalls: { method: string; path: string; key: string | null; idem: string | null; body: any }[] = [];
const createdFor = new Map<string, object>();
let monitorCount = 0, loseNextCreate = false;
const secretFor = (n: number | string) => `whsec_${Buffer.from(`check-secret-${n}`).toString("base64")}`;
function keenableStub(u: string, init?: RequestInit) {
  const h = new Headers(init?.headers), method = init?.method ?? "GET", path = u.slice("https://api.keenable.ai".length);
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  keenableCalls.push({ method, path, key: h.get("x-api-key"), idem: h.get("idempotency-key"), body });
  if (method === "POST" && path === "/v1/monitors") {
    const key = h.get("idempotency-key")!;
    if (!createdFor.has(key)) {
      const id = `mon_${run}_${++monitorCount}`;
      createdFor.set(key, { id, status: "active", webhook: body.webhook ? { ...body.webhook, secret: secretFor(id) } : null });
    }
    if (loseNextCreate) { loseNextCreate = false; return new Response("gateway timeout", { status: 504 }); }
    return Response.json(createdFor.get(key), { status: 201 });
  }
  if (method === "GET" && path.endsWith("/results?limit=20"))
    return Response.json({ data: [{ url: `https://ted.europa.eu/en/notice/-/detail/${run}-polled`, title: "Polled notice", importance: 4 }], has_more: true, next_cursor: "c2" });
  if (method === "GET" && path.endsWith("/results?limit=20&cursor=c2"))
    return Response.json({ data: [{ url: `https://ted.europa.eu/en/notice/-/detail/${run}-polled-2`, title: "Older polled notice", importance: 3 }], has_more: false, next_cursor: null });
  const id = path.split("/")[3];
  return Response.json({ id, ...(body?.webhook ? { webhook: { ...body.webhook, secret: secretFor(`${id}-added`) } } : {}) });
}
globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
  const u = String(url);
  if (u.startsWith("https://api.keenable.ai/")) return keenableStub(u, init);
  if (!u.startsWith("https://test-api.creem.io/")) return realFetch(url, init);
  assert.equal(new Headers(init?.headers).get("x-api-key"), "creem_test_check");
  if (u.includes("/v1/products?product_id=prod_check")) return Response.json({ id: "prod_check", price: 4900, currency: "EUR", billing_period: "every-month" });
  checkouts.push(JSON.parse(String(init?.body)));
  return Response.json({ id: "ch_check", mode: "test", checkout_url: "https://creem.io/test/checkout/prod_check/ch_check" });
}) as typeof fetch;
process.env.SEND_EMAIL = "off"; // test addresses must not get real mail through our SMTP
const { handler, upgrade } = await import("./server.ts");
const db = await import("./db.ts");
const server = createServer(handler).on("upgrade", upgrade).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const API = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

const call = async (method: string, path: string, opts: { key?: string; json?: object; form?: FormData; headers?: Record<string, string> } = {}) => {
  const headers: Record<string, string> = { ...opts.headers };
  if (opts.key) headers.authorization = `Bearer ${opts.key}`;
  if (opts.json) headers["content-type"] = "application/json";
  const res = await fetch(API + path, { method, headers, body: opts.json ? JSON.stringify(opts.json) : opts.form });
  const text = await res.text();
  try { return { status: res.status, body: JSON.parse(text) }; } catch { return { status: res.status, body: text as any }; }
};
// Supabase emails the codes; .example addresses can't receive mail, so the check asks Supabase for a fresh code instead.
const codeFor = (email: string) => db.emailCodeFor(email);
const run = Date.now();

// the guide, with this server as the API base
const guide = await call("GET", "/setup.md?via=start");
assert.ok(guide.body.includes(`${API}/v1/signup`));

// signup: instant key, unclaimed
const email = `ceo+${run}@nordwind.example`;
assert.equal((await call("POST", "/v1/signup", { json: { email: "nope", company: "X" } })).body.error.code, "invalid_request");
const s = await call("POST", "/v1/signup", { json: { email, company: "Nordwind GmbH", website: "https://nordwind.example" } });
assert.equal(s.status, 201, JSON.stringify(s.body));
const key = s.body.key;
assert.match(key, /^tnd_[\w-]{43}$/);
assert.equal(s.body.claimed, false);
assert.equal(s.body.next.call, "GET /v1/onboarding");
assert.equal(s.body.emailed, false, "no email sent: the signup still works");

// errors: shape, 401 points at the guide
const no = await call("GET", "/v1/onboarding");
assert.equal(no.status, 401);
assert.deepEqual(Object.keys(no.body.error), ["code", "message", "next", "retryable", "retry_after"]);
assert.match(no.body.error.next, /setup\.md/);
assert.equal((await call("GET", "/v1/onboarding", { key: "tnd_" + "x".repeat(43) })).status, 401);

// fresh status
let st = (await call("GET", "/v1/onboarding", { key })).body;
assert.deepEqual([st.complete, st.claimed, st.progress], [false, false, { done: 0, required: 6 }]);
assert.equal(st.next.call, "PUT /v1/profile/sections/company");
assert.ok(st.sections.find((x: any) => x.id === "references").why);

// sections + revisions
const put = (id: string, content: string, revision: string | null = null, k = key) => call("PUT", `/v1/profile/sections/${id}`, { key: k, json: { content, revision } });
assert.equal((await put("hobbies", "x")).body.error.code, "invalid_section");
assert.equal((await put("offer", "## Big heading\ntext")).body.error.code, "invalid_section");
const c1 = await put("company", "Nordwind GmbH, https://nordwind.example. Germany, founded 2014, 42 employees.");
assert.equal(c1.status, 200, JSON.stringify(c1.body));
assert.match(c1.body.revision, /^[0-9a-f]{16}$/);
assert.equal(c1.body.next.call, "PUT /v1/profile/sections/offer");
assert.equal((await put("company", "Nordwind GmbH, Germany, 2014, 43 employees now.")).body.error.code, "revision_mismatch");
assert.equal((await put("company", "Nordwind GmbH, Germany, 2014, 43 employees now.", "0000000000000000")).status, 409);
assert.equal((await put("company", "Nordwind GmbH, https://nordwind.example. Germany, founded 2014, 42 employees.")).status, 200, "same content resent: no-op");
const c2 = await put("company", "Nordwind GmbH, https://nordwind.example. Germany, founded 2014, 43 employees.", c1.body.revision);
assert.equal(c2.status, 200);
assert.equal((await put("finance", "We are doing well, thank you.")).status, 200);
st = (await call("GET", "/v1/onboarding", { key })).body;
assert.equal(st.sections.find((x: any) => x.id === "finance").status, "partial");
const fin = st.sections.find((x: any) => x.id === "finance").revision;
for (const [id, content, rev] of [
  ["offer", "- Logistics software for ports and rail operators, fixed price\n- Fleet tracking SaaS"],
  ["contracts", "Software development and SaaS, EUR 50k–2M, DE AT NL, German and English."],
  ["references", "### Port of Hamburg\nBerth planning system, 2023, EUR 640k, public."],
  ["finance", "Revenue: 2025 EUR 4.1M, 2024 EUR 3.6M, 2023 EUR 3.0M. No outside funding.", fin],
] as const) assert.equal((await put(id, content, rev ?? null)).status, 200, id);
st = (await call("GET", "/v1/onboarding", { key })).body;
assert.equal(st.next.call, "PUT /v1/profile/sections/contact");
const done = await put("contact", "Jana Roth, Head of Sales, jana@nordwind.example");
st = (await call("GET", "/v1/onboarding", { key })).body;
assert.deepEqual([st.complete, st.progress.done], [true, 6]);
assert.deepEqual(st.search, { state: "offline" }, "no agent: the search waits for one");
assert.equal(done.body.next.call, "POST /v1/documents");

// documents: kind, types, idempotency
const form = (kind: string, name = "iso-9001.pdf") => { const f = new FormData(); f.set("file", new Blob(["%PDF-1.4 test"]), name); f.set("kind", kind); return f; };
assert.equal((await call("POST", "/v1/documents", { key, form: form("passport") })).status, 400);
assert.equal((await call("POST", "/v1/documents", { key, form: form("certificate", "x.exe") })).body.error.code, "unsupported_type");
const idem = { "idempotency-key": `k-${run}` };
const d1 = await call("POST", "/v1/documents", { key, form: form("certificate"), headers: idem });
assert.equal(d1.status, 201, JSON.stringify(d1.body));
const d2 = await call("POST", "/v1/documents", { key, form: form("certificate"), headers: idem });
assert.deepEqual([d2.status, d2.body.id], [200, d1.body.id]);
st = (await call("GET", "/v1/onboarding", { key })).body;
assert.deepEqual(st.documents, [{ id: d1.body.id, kind: "certificate", name: "iso-9001.pdf" }]);
assert.match(st.next.say, /login link/, "unclaimed: open the login link");

// verify with the key
assert.equal((await call("POST", "/v1/signup/verify", { key, json: { code: "12345" } })).body.error.code, "invalid_code");
const code = await codeFor(email);
assert.match(code, /^\d{6}$/, "Supabase codes are 6 digits (mailer_otp_length)");
const wrong = String((Number(code) + 1) % 1e6).padStart(6, "0");
assert.equal((await call("POST", "/v1/signup/verify", { key, json: { code: wrong } })).body.error.code, "invalid_code");
const v = await call("POST", "/v1/signup/verify", { key, json: { code } });
assert.deepEqual([v.status, v.body.claimed, v.body.next], [200, true, null]);

// known email: 409 + code; verify without a key → new key, old key revoked
const again = await call("POST", "/v1/signup", { json: { email, company: "Nordwind GmbH" } });
assert.deepEqual([again.status, again.body.error.code], [409, "email_taken"]);
assert.equal((await call("POST", "/v1/signup/verify", { json: { code: "123456" } })).body.error.code, "invalid_code", "no key: email required");
const nk = await call("POST", "/v1/signup/verify", { json: { email, code: await codeFor(email) } });
assert.equal(nk.status, 201, JSON.stringify(nk.body));
assert.equal((await call("GET", "/v1/onboarding", { key })).status, 401, "old key revoked");
assert.equal((await call("GET", "/v1/onboarding", { key: nk.body.key })).body.complete, true);

// another org sees none of it
const other = (await call("POST", "/v1/signup", { json: { email: `ceo+${run}@other.example`, company: "Other" } })).body.key;
st = (await call("GET", "/v1/onboarding", { key: other })).body;
assert.deepEqual([st.documents.length, st.progress.done], [0, 0]);

// files: the org folder, scoped to the caller
const k = nk.body.key, files = (prefix = "") => call("GET", `/v1/files${prefix ? `?prefix=${prefix}` : ""}`, { key: k });
const putFile = (path: string, text: string, key = k) => fetch(`${API}/v1/files/${path}`, { method: "PUT", headers: { authorization: `Bearer ${key}` }, body: text });
assert.ok((await files()).body.files.some((f: { path: string }) => f.path === "profile.md"));
assert.equal((await putFile("tenders/t1/notes.md", "# Notes\n")).status, 200);
assert.equal((await call("GET", "/v1/files/tenders/t1/notes.md", { key: k })).body, "# Notes\n");
assert.deepEqual((await files("tenders/")).body.files.map((f: { path: string }) => f.path), ["tenders/t1/notes.md"]);
assert.deepEqual((await call("GET", "/v1/files?prefix=tenders/", { key: other })).body.files, [], "other org sees none of it");
assert.equal((await call("GET", "/v1/files/tenders/t1/notes.md", { key: other })).status, 404);
for (const bad of ["../x.md", "tenders/../../x.md", ".env", "tenders/.hidden.md", "a//b.md"])
  assert.equal((await putFile(encodeURIComponent(bad), "x")).status, 400, bad); // encoded slashes: fetch would resolve a plain ../
assert.equal((await putFile("x.exe", "x")).status, 415);
assert.equal((await putFile(d1.body.path, "x")).status, 409, "documents go through POST /v1/documents");
const pdf = await fetch(`${API}/v1/files/${d1.body.path}`, { headers: { authorization: `Bearer ${k}` }, redirect: "manual" });
assert.equal(pdf.status, 302);
assert.equal(await (await fetch(pdf.headers.get("location")!)).text(), "%PDF-1.4 test");

// document folders and search
const inFolder = (folder: string, name: string, kind = "other") => { const f = form(kind, name); f.set("folder", folder); return call("POST", "/v1/documents", { key: k, form: f }); };
const docs = (query = "") => call("GET", `/v1/documents${query}`, { key: k });
const ins = await inFolder(" Finance / 2025 ", "annual-2025.pdf", "annual_report");
assert.deepEqual([ins.status, ins.body.folder], [201, "Finance/2025"], JSON.stringify(ins.body));
assert.equal((await inFolder("a/../b", "x.pdf")).body.error.code, "invalid_folder");
let ls = (await docs()).body;
assert.deepEqual(ls.folders, ["Finance", "Finance/2025"]);
assert.deepEqual(ls.documents.map((d: { name: string }) => d.name), ["iso-9001.pdf", "annual-2025.pdf"]);
assert.deepEqual((await docs("?folder=")).body.documents.map((d: { name: string }) => d.name), ["iso-9001.pdf"], "the root only");
assert.deepEqual((await docs("?folder=Finance")).body.documents, [], "not the folders inside");
assert.deepEqual((await docs("?q=annual%20report")).body.documents.map((d: { id: string }) => d.id), [ins.body.id], "kind matches");
assert.deepEqual((await docs("?q=2025&folder=Finance")).body.documents.map((d: { id: string }) => d.id), [ins.body.id], "search goes into subfolders");
assert.deepEqual((await docs("?q=iso&folder=Finance")).body.documents, []);
assert.equal((await call("POST", "/v1/documents/folders", { key: k, json: { path: "Legal" } })).status, 201);
assert.ok((await docs()).body.folders.includes("Legal"), "an empty folder stays");
assert.equal((await call("PATCH", "/v1/documents/folders", { key: k, json: { from: "Finance", to: "Finance/old" } })).status, 400, "not inside itself");
assert.equal((await call("PATCH", "/v1/documents/folders", { key: k, json: { from: "Finance", to: "Legal" } })).body.error.code, "folder_exists");
const mv = await call("PATCH", "/v1/documents/folders", { key: k, json: { from: "Finance", to: "Legal/Finance" } });
assert.deepEqual(mv.body.folders, ["Legal", "Legal/Finance", "Legal/Finance/2025"], JSON.stringify(mv.body));
assert.equal((await call("GET", `/v1/documents/${ins.body.id}`, { key: k })).body.folder, "Legal/Finance/2025", "documents move with their folder");
assert.equal((await call("DELETE", "/v1/documents/folders?path=Legal", { key: k })).body.error.code, "folder_not_empty");
const ren = await call("PATCH", `/v1/documents/${ins.body.id}`, { key: k, json: { name: "Annual report 2025.pdf", folder: "" } });
assert.deepEqual([ren.status, ren.body.name, ren.body.folder, ren.body.path], [200, "Annual report 2025.pdf", "", ins.body.path], "the file stays where it is");
assert.equal((await call("PATCH", `/v1/documents/${ins.body.id}`, { key: k, json: { name: "x.exe" } })).status, 400, "the extension stays");
assert.equal((await call("DELETE", "/v1/documents/folders?path=Legal", { key: k })).status, 204);
assert.deepEqual((await docs()).body.folders, []);
const one = await call("GET", `/v1/documents/${ins.body.id}`, { key: k });
assert.equal(await (await fetch(one.body.url)).text(), "%PDF-1.4 test");
assert.equal((await call("GET", `/v1/documents/${ins.body.id}`, { key: other })).status, 404, "other org sees none of it");
assert.equal((await call("DELETE", `/v1/documents/${ins.body.id}`, { key: other })).status, 404);
assert.deepEqual((await call("GET", "/v1/documents", { key: other })).body, { folders: [], documents: [] });
assert.equal((await call("DELETE", `/v1/documents/${ins.body.id}`, { key: k })).status, 204);
assert.deepEqual((await docs()).body.documents.map((d: { name: string }) => d.name), ["iso-9001.pdf"]);

// tenders and the org agent's internal key
const [org] = await db.select("orgs", `email=eq.${encodeURIComponent(email)}&select=id`);
const agent = { authorization: "Bearer internal-check-key-0123456789abcdef", "x-org-id": org.id };
const t = await fetch(`${API}/v1/tenders`, { method: "POST", headers: { ...agent, "content-type": "application/json" }, body: JSON.stringify({ title: "IT support desk" }) });
const tender = await t.json();
assert.equal(t.status, 201);
assert.equal(await (await fetch(`${API}/v1/files/${tender.path}`, { headers: agent })).text(), "# IT support desk\n");
assert.equal((await fetch(`${API}/v1/files`, { headers: { ...agent, authorization: "Bearer wrong-internal-key-0123456789abcdef" } })).status, 401);
assert.equal((await fetch(`${API}/v1/files`, { headers: { ...agent, "x-org-id": "nope" } })).status, 400);

// picture: PNG, JPEG or WebP only; the status links one picture with one stable link; a new one replaces the old file
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("png check")]);
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("jpeg check")]);
const putPicture = (data: Buffer | string, headers: Record<string, string> = { authorization: `Bearer ${k}` }) =>
  fetch(`${API}/v1/profile/picture`, { method: "PUT", headers, body: data });
// rename: name and website change, the email stays; only the caller's org
const rename = (json: object, key = k) => call("PATCH", "/v1/org", { key, json });
const renamed = await rename({ name: "  Nordwind Cloud SE ", website: "https://cloud.nordwind.example" });
assert.equal(renamed.status, 200, JSON.stringify(renamed.body));
assert.deepEqual([renamed.body.org.name, renamed.body.org.website, renamed.body.org.email], ["Nordwind Cloud SE", "https://cloud.nordwind.example", email]);
assert.equal((await call("GET", "/v1/onboarding", { key: k })).body.org.name, "Nordwind Cloud SE");
assert.equal((await call("GET", "/v1/onboarding", { key: other })).body.org.name, "Other", "other org untouched");
assert.equal((await rename({ website: null })).body.org.website, null, "null clears the website");
for (const body of [{}, { name: "" }, { name: "a\nb" }, { name: "x".repeat(121) }, { website: "ftp://x" }, { name: 5 }, { email: "x@x.example" }])
  assert.equal((await rename(body)).body.error?.code, "invalid_request", JSON.stringify(body));
assert.equal((await rename({ name: "Nordwind GmbH", website: "https://nordwind.example" })).status, 200);
assert.equal((await call("PATCH", "/v1/org", { json: { name: "Nope" } })).status, 401);
const pictureOf = async (key = k) => (await call("GET", "/v1/onboarding", { key })).body.org.picture;
assert.equal(await pictureOf(), null);
assert.equal((await putPicture('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')).status, 415, "no SVG");
assert.equal((await putPicture(Buffer.alloc(2 * 1024 * 1024 + 1, 0xff))).status, 413);
const setPicture = await putPicture(png);
assert.equal(setPicture.status, 200);
const pictureLink = (await setPicture.json()).picture;
assert.equal(Buffer.compare(Buffer.from(await (await fetch(pictureLink)).arrayBuffer()), png), 0);
assert.equal(await pictureOf(), pictureLink, "the same link on every status read");
assert.equal(await pictureOf(other), null, "another org has its own picture");
const [first] = (await files("picture/")).body.files.map((f: { path: string }) => f.path);
assert.match(first, /^picture\/[0-9a-f]{12}\.png$/);
assert.equal((await putFile(first, "x")).status, 409, "the picture goes through its own call");
assert.equal((await call("DELETE", `/v1/files/${first}`, { key: k })).status, 409);
assert.equal((await putPicture(jpg, agent)).status, 200, "the org agent sets it too");
const replaced = (await files("picture/")).body.files.map((f: { path: string }) => f.path);
assert.equal(replaced.length, 1);
assert.match(replaced[0], /\.jpg$/);
assert.notEqual(await pictureOf(), pictureLink);
assert.equal((await call("DELETE", "/v1/profile/picture", { key: k })).status, 204);
assert.equal(await pictureOf(), null);
assert.deepEqual((await files("picture/")).body.files, []);

// the app: every tender in one call, with its deal.json
assert.equal((await fetch(`${API}/v1/files/tenders/${tender.id}/deal.json`, { method: "PUT", headers: agent, body: '{"stage":"preparing"}' })).status, 200);
const all = await (await fetch(`${API}/v1/tenders`, { headers: agent })).json();
const mine = all.tenders.find((x: any) => x.id === tender.id);
assert.deepEqual([mine.md, mine.deal, mine.files], ["# IT support desk\n", { stage: "preparing" }, [`tenders/${tender.id}/deal.json`, tender.path]]);
assert.deepEqual((await call("GET", "/v1/tenders", { key: other })).body.tenders, []);

// Buyer research and manually recorded outreach stay in the tender's org.
const buyerMap = `/v1/tenders/${tender.id}/buyer-map`;
const mapFile = `tenders/${tender.id}/buyer-map.json`;
assert.deepEqual((await call("GET", buyerMap, { key: k })).body, { map: null, outreach: {}, canResearch: false });
assert.equal((await putFile(mapFile, "{}")).status, 403);
const office = { name: "Alex Morgan", id: "alex-morgan", organization: "Test buyer", approach: null };
const partner = { name: "Sam Lee", id: "sam-lee", approach: { kind: "partner" } };
const storedMap = { people: [office, partner], partners: [{ organization: "Test partner", verify: "Check references." }] };
const writeMap = (origin: "demo" | "keenable") => fetch(`${API}/v1/files/${mapFile}`, {
  method: "PUT", headers: agent, body: JSON.stringify({ ...storedMap, origin }),
});
assert.equal((await writeMap("demo")).status, 200);
assert.deepEqual((await call("GET", buyerMap, { key: k })).body, { map: null, outreach: {}, canResearch: false });
assert.equal((await writeMap("keenable")).status, 200);
const portraitsFile = `tenders/${tender.id}/portraits.json`;
const file = "project.jpg";
const photo = { id: office.id, name: office.name, organization: office.organization, file,
  source: { label: "Photo", url: "https://example.com/photo" }, x: 0.4, y: 0.4, size: 0.2, aspect: 1.5 };
assert.equal((await putFile(portraitsFile, "[]")).status, 403);
assert.equal((await fetch(`${API}/v1/files/tenders/${tender.id}/portraits/${file}`, {
  method: "PUT", headers: agent, body: "test portrait data",
})).status, 200);
assert.equal((await fetch(`${API}/v1/files/${portraitsFile}`, {
  method: "PUT", headers: agent, body: JSON.stringify([photo, { ...photo, id: partner.id, name: "Other person" }]),
})).status, 200);
const liveMap = (await call("GET", buyerMap, { key: k })).body.map;
assert.equal(liveMap.origin, "keenable");
assert.deepEqual(liveMap.partners[0].checks, ["Check references."]);
assert.equal(liveMap.people[0].portrait.source.url, photo.source.url);
assert.match(liveMap.people[0].portrait.url, /\/portraits\/project\.jpg\?/);
assert.equal(liveMap.people[1].portrait, undefined);
assert.deepEqual((await call("POST", buyerMap + "/research?if_missing=1", { headers: agent })).body, { run: null });
const track = (action: string, key = k, personId = "sam-lee") =>
  call("POST", buyerMap + "/outreach", { key, json: { personId, action } });
assert.equal((await call("GET", buyerMap, { key: other })).status, 404);
assert.equal((await track("start", other)).status, 404);
assert.equal((await track("start", k, "alex-morgan")).status, 404);
assert.equal((await track("sent")).status, 409);
assert.equal((await track("start")).body.outreach["sam-lee"].sentAt, undefined);
assert.equal((await track("pause")).body.outreach["sam-lee"].paused, true);
assert.equal((await track("sent")).status, 409);
assert.equal((await track("resume")).body.outreach["sam-lee"].paused, false);
const recorded = (await track("sent")).body.outreach["sam-lee"];
assert.ok(recorded.sentAt);
assert.deepEqual((await track("sent")).body.outreach["sam-lee"], recorded);
assert.deepEqual((await call("GET", buyerMap, { key: k })).body.outreach["sam-lee"], recorded);
assert.equal((await call("POST", buyerMap + "/research", { key: k })).status, 402);

// API keys: create, list, use, revoke; other orgs can't touch them
const made = await call("POST", "/v1/keys", { key: k });
assert.equal(made.status, 201);
assert.ok((await call("GET", "/v1/keys", { key: k })).body.keys.some((x: any) => x.id === made.body.id && x.prefix === made.body.key.slice(0, 12)));
assert.equal((await call("GET", "/v1/onboarding", { key: made.body.key })).status, 200);
assert.equal((await call("DELETE", `/v1/keys/${made.body.id}`, { key: other })).status, 404);
assert.equal((await call("DELETE", `/v1/keys/${made.body.id}`, { key: k })).status, 204);
assert.equal((await call("GET", "/v1/onboarding", { key: made.body.key })).status, 401);

// browser: magic link → Supabase access token as the bearer → the org with that email; refresh; unknown login
assert.equal((await call("POST", "/v1/login", { json: { email: `nobody+${run}@x.example` } })).body.error.code, "email_unavailable", "any email gets a link; with SEND_EMAIL=off none goes out");
const magic = await fetch(await db.loginLink(email, "http://localhost:5173/"), { redirect: "manual" });
const hash = new URLSearchParams(new URL(magic.headers.get("location")!).hash.slice(1));
const me = await call("GET", "/v1/onboarding", { key: hash.get("access_token")! });
assert.deepEqual([me.status, me.body.org.email, me.body.org.id], [200, email, org.id]);
const fresh = await call("POST", "/v1/session/refresh", { json: { refresh_token: hash.get("refresh_token") } });
assert.equal((await call("GET", "/v1/onboarding", { key: fresh.body.access_token })).body.org.id, org.id);
assert.equal((await call("POST", "/v1/session/refresh", { json: { refresh_token: "nope" } })).body.error.code, "session_expired");
assert.equal((await call("GET", "/v1/onboarding", { key: "a.b.c" })).body.error.code, "session_expired");

// delete: a document file takes its row with it
assert.equal((await call("DELETE", "/v1/files/tenders/t1/notes.md", { key: k })).status, 204);
assert.equal((await call("DELETE", "/v1/files/tenders/t1/notes.md", { key: k })).status, 404);
assert.equal((await call("DELETE", `/v1/files/${d1.body.path}`, { key: k })).status, 204);
assert.deepEqual((await call("GET", "/v1/onboarding", { key: k })).body.documents, []);

// billing: the first search is free; once the org has a tender, Apply (deal.json, POST /v1/tenders/{id}/apply), the agent chat and WhatsApp answer 402
assert.deepEqual((await call("GET", "/v1/onboarding", { key: k })).body.billing,
  { status: "none", paid: false, paywall: true, price: "€49 / month", checkout: "POST /v1/billing/checkout" });
assert.equal((await call("GET", "/v1/onboarding", { key: other })).body.billing.paywall, false, "no tender yet: free");
// chat: FREE_MESSAGES (1 here) more messages after the free search; linking WhatsApp stays free
assert.equal((await call("POST", "/v1/agent/chat", { key: k, json: { text: "hi" } })).body.error.code, "agent_offline", "the free message passes the gate");
assert.equal((await call("POST", "/v1/whatsapp", { key: k })).status, 201, "linking is free");
const gated = async () => [
  (await call("POST", "/v1/agent/chat", { key: k, json: { text: "hi" } })),
  (await call("POST", `/v1/tenders/${tender.id}/apply`, { key: k, json: {} })),
  { status: (await putFile(`tenders/${tender.id}/deal.json`, '{"stage":"preparing"}')).status, body: null },
];
for (const r of await gated()) assert.equal(r.status, 402, JSON.stringify(r.body));
const paywalled = (await gated())[0].body.error;
assert.equal(paywalled.code, "payment_required");
assert.match(paywalled.next, /POST \/v1\/billing\/checkout/);
assert.equal((await call("POST", "/v1/whatsapp", { key: other })).status, 201, "free before the first tender");
// checkout: for the org, back to the app
delete process.env.CREEM_API_KEY;
assert.equal((await call("POST", "/v1/billing/checkout", { key: k })).body.error.code, "billing_unavailable");
assert.equal((await call("GET", "/v1/onboarding", { key: k })).body.billing.checkout, null);
process.env.CREEM_API_KEY = "creem_test_check";
const co = await call("POST", "/v1/billing/checkout", { key: k });
assert.equal(co.status, 201, JSON.stringify(co.body));
assert.equal(co.body.checkout_url, "https://creem.io/test/checkout/prod_check/ch_check");
assert.match(co.body.message_for_user, /€49 \/ month/);
assert.deepEqual([checkouts[0].product_id, checkouts[0].request_id, checkouts[0].customer.email, checkouts[0].success_url],
  ["prod_check", org.id, email, "http://localhost:5173/?checkout=returned"]);
// webhook: signed over the raw body; the org's plan follows the newest event
const hook = (event: object, sig?: string) => {
  const raw = JSON.stringify(event, null, 2);
  return fetch(`${API}/webhooks/creem`, { method: "POST", headers: { "creem-signature": sig ?? createHmac("sha256", "whsec_check").update(raw).digest("hex") }, body: raw });
};
const sub = (status: string, at: number, product = "prod_check") =>
  ({ id: `sub_${run}`, status, product: { id: product }, customer: { id: `cust_${run}` }, metadata: { org_id: org.id }, updated_at: new Date(at).toISOString() });
const completed = { id: "evt_1", eventType: "checkout.completed", created_at: run, object: { request_id: org.id, product: { id: "prod_check" }, customer: { id: `cust_${run}` }, subscription: sub("active", run) } };
assert.equal((await hook(completed, "0".repeat(64))).status, 401, "wrong signature");
assert.equal((await hook(completed, "nope")).status, 401);
assert.equal((await hook({ ...completed, object: { ...completed.object, product: { id: "prod_other" }, subscription: sub("active", run, "prod_other") } })).status, 200);
assert.equal((await call("GET", "/v1/onboarding", { key: k })).body.billing.paid, false, "other product ignored");
assert.equal((await hook(completed)).status, 200);
assert.equal((await hook(completed)).status, 200, "a retried delivery is harmless");
assert.deepEqual((await call("GET", "/v1/onboarding", { key: k })).body.billing,
  { status: "active", paid: true, paywall: false, price: "€49 / month", checkout: "POST /v1/billing/checkout" });
assert.equal((await call("POST", "/v1/billing/checkout", { key: k })).body.error.code, "already_subscribed");
// paid: the same calls pass the gate (the chat then finds no agent here)
assert.equal((await call("POST", "/v1/agent/chat", { key: k, json: { text: "hi" } })).body.error.code, "agent_offline");
assert.equal((await putFile(`tenders/${tender.id}/deal.json`, '{"stage":"preparing"}')).status, 200);
// canceled → gated again; an older event doesn't undo it; a newer one does
await hook({ id: "evt_2", eventType: "subscription.canceled", created_at: run + 2000, object: sub("canceled", run + 2000) });
assert.equal((await call("POST", "/v1/agent/chat", { key: k, json: { text: "hi" } })).status, 402);
await hook({ id: "evt_3", eventType: "subscription.paid", created_at: run + 1000, object: sub("active", run + 1000) });
assert.equal((await call("GET", "/v1/onboarding", { key: k })).body.billing.status, "canceled", "stale event ignored");
await hook({ id: "evt_4", eventType: "subscription.active", created_at: run + 3000, object: sub("active", run + 3000) });
assert.equal((await call("GET", "/v1/onboarding", { key: k })).body.billing.paid, true);

// paid from here on: Apply passes the gate
// apply: deal.json (an existing one is kept) + the agent's apply job; agent offline or down doesn't fail the call
const apply = (id: string, json: object = {}, key = k) => call("POST", `/v1/tenders/${id}/apply`, { key, json });
assert.equal((await apply("nope")).status, 404);
assert.equal((await apply(tender.id, {}, other)).status, 404, "another org's tender");
assert.equal((await apply(".hidden")).status, 400);
assert.equal((await apply(tender.id, { contact: "x".repeat(201) })).body.error.code, "invalid_request");
let a = await apply(tender.id);
assert.deepEqual([a.status, a.body.deal, a.body.run, a.body.agent], [202, { stage: "preparing" }, null, "offline"], "existing deal kept");
const t2 = (await call("POST", "/v1/tenders", { key: k, json: { title: "Cloud hosting" } })).body;
a = await apply(t2.id, { contact: "  Jana Roth, jana@nordwind.example " });
assert.deepEqual([a.status, a.body.deal.stage, a.body.deal.contact, a.body.agent], [202, "preparing", "Jana Roth, jana@nordwind.example", "offline"]);
assert.ok(a.body.deal.applied_at && a.body.deal.updated_at);
assert.deepEqual((await call("GET", `/v1/files/tenders/${t2.id}/deal.json`, { key: k })).body, a.body.deal);
assert.equal((await call("GET", "/v1/agent/runs/r1", { key: k })).body.error.code, "agent_offline");

// submit: only once the user approved the application; agent offline doesn't fail the call
const submit = (id: string, key = k) => call("POST", `/v1/tenders/${id}/submit`, { key });
const answer = (id: string, json: object, key = k) => call("POST", `/v1/agent/runs/${id}/answer`, { key, json });
const na = await submit(tender.id);
assert.deepEqual([na.status, na.body.error.code], [409, "not_approved"]);
const t3 = (await call("POST", "/v1/tenders", { key: k, json: { title: "Not applied" } })).body;
assert.equal((await submit(t3.id)).body.error.code, "not_approved", "no deal yet");
assert.equal((await submit("nope")).status, 404);
assert.equal((await submit(tender.id, other)).status, 404, "another org's tender");
assert.equal((await submit(tender.id, "")).status, 401);
const approved = { stage: "preparing", approved_at: "2026-12-03T12:00:00Z" };
assert.equal((await putFile(`tenders/${tender.id}/deal.json`, JSON.stringify(approved))).status, 200);
const appFile = `tenders/${tender.id}/application.md`;
const application = (needed: string) => `---\nmethod: portal\nwhere: http://127.0.0.1:8795\ndocs:\n  - name: Tax clearance certificate\n    state: needs-you\n    needed: ${needed}\n---\n`;
assert.equal((await submit(tender.id)).body.error.code, "invalid_application");
assert.equal((await putFile(appFile, application("now"))).status, 200);
const missing = await submit(tender.id);
assert.deepEqual([missing.status, missing.body.error.code], [409, "submission_not_ready"]);
assert.match(missing.body.error.message, /Tax clearance certificate/);
assert.equal((await putFile(appFile, application("on-request"))).status, 200);
assert.deepEqual((await submit(tender.id)).body, { run: null, agent: "offline" });
assert.equal((await answer("s1", { question: "q1", text: "x" })).body.error.code, "agent_offline");

// a stub org agent: starts apply and submit runs, takes answers, and knows a run of another org
const [otherOrg] = await db.select("orgs", `email=eq.${encodeURIComponent(`ceo+${run}@other.example`)}&select=id`);
const started: any[] = [], answers: any[] = [];
const question = { id: "q1", text: "Your password for the portal?", kind: "login", secret: true };
const stub = createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  const runs: Record<string, object> = {
    r1: { id: "r1", org: org.id, job: "apply", tender: t2.id, status: "running", files: [] },
    r2: { id: "r2", org: otherOrg.id, job: "submit", status: "waiting", question, files: [] },
    s1: { id: "s1", org: org.id, job: "submit", tender: tender.id, status: "waiting", question, log: ["Opened the portal"], files: [] },
  };
  if (req.method === "POST" && req.url === "/agent/runs") {
    started.push(JSON.parse(b));
    return void res.writeHead(202).end(JSON.stringify({ id: JSON.parse(b).job === "submit" ? "s1" : "r1", status: "running" }));
  }
  const [, , , id, action] = req.url!.split("/"), r = runs[id];
  if (req.method === "POST" && action === "answer" && r) {
    const a = JSON.parse(b);
    if (a.question !== "q1") return void res.writeHead(409).end(JSON.stringify({ error: "not the open question" }));
    answers.push({ id, ...a });
    return void res.writeHead(200).end(JSON.stringify({ ok: true }));
  }
  res.writeHead(r ? 200 : 404).end(JSON.stringify(r ?? { error: "unknown run" }));
}).listen(0, "127.0.0.1");
await new Promise((r) => stub.once("listening", r));
process.env.AGENT_API_URL = `http://127.0.0.1:${(stub.address() as { port: number }).port}`;
a = await apply(tender.id);
assert.deepEqual([a.body.run, a.body.agent, a.body.deal], [{ id: "r1" }, "started", { ...approved, run: "r1" }]);
assert.deepEqual(started, [{ org: org.id, job: "apply", tender: tender.id }]);
const r1 = await call("GET", "/v1/agent/runs/r1", { key: k });
assert.deepEqual([r1.status, r1.body], [200, { id: "r1", job: "apply", tender: t2.id, status: "running", files: [] }], "without org");
assert.equal((await call("GET", "/v1/agent/runs/r1", { key: other })).status, 404, "another org's run");
assert.equal((await call("GET", "/v1/agent/runs/r2", { key: k })).status, 404, "another org's run");
assert.equal((await call("GET", "/v1/agent/runs/r9", { key: k })).status, 404);
assert.equal((await call("GET", "/v1/agent/runs/r1")).status, 401);

// submit starts the agent's submit job and keeps its id in deal.json `submit_run`
assert.deepEqual((await submit(tender.id)).body, { run: { id: "s1" }, agent: "started" });
assert.deepEqual(started[1], { org: org.id, job: "submit", tender: tender.id });
assert.deepEqual((await call("GET", `/v1/files/tenders/${tender.id}/deal.json`, { key: k })).body, { ...approved, run: "r1", submit_run: "s1" });
const s1 = await call("GET", "/v1/agent/runs/s1", { key: k });
assert.deepEqual([s1.body.status, s1.body.question, s1.body.log, s1.body.org], ["waiting", question, ["Opened the portal"], undefined], "question and log passed through");

// answer: forwarded for the caller's own runs only; the text (maybe a password) never reaches the log
const secret = `hunter2-${run}`, lines: string[] = [], print = console.log;
process.env.LOG_REQUESTS = "1";
console.log = (...x: unknown[]) => void lines.push(x.join(" "));
const ok = await answer("s1", { question: "q1", text: secret });
await new Promise((r) => setTimeout(r, 50)); // LOG_REQUESTS logs on finish
console.log = print;
delete process.env.LOG_REQUESTS;
assert.deepEqual([ok.status, ok.body], [200, { ok: true }]);
assert.deepEqual(answers, [{ id: "s1", question: "q1", text: secret }]);
assert.ok(lines.some((l) => l.includes("/v1/agent/runs/s1/answer")), "the request is logged");
assert.ok(!lines.some((l) => l.includes(secret)), "its body is not");
assert.equal((await answer("s1", { question: "q0", text: "x" })).body.error.code, "not_open");
assert.equal((await answer("r2", { question: "q1", text: "x" })).status, 404, "another org's run");
assert.equal((await answer("s1", { question: "q1", text: "x" }, other)).status, 404, "another org's run");
assert.equal((await answer("r9", { question: "q1", text: "x" })).status, 404);
assert.equal((await answer("s1", { question: "q1", text: "x" }, "")).status, 401);
assert.equal((await answer("s1", { question: "q1", text: "x".repeat(2001) })).body.error.code, "invalid_request");
assert.equal((await answer("s1", { question: "q1", text: "" })).body.error.code, "invalid_request");
assert.equal((await answer("s1", { text: "x" })).body.error.code, "invalid_request");
assert.equal(answers.length, 1, "nothing else forwarded");

stub.close(); stub.closeAllConnections();
a = await apply(t2.id);
assert.deepEqual([a.status, a.body.agent, a.body.run, a.body.deal.contact], [202, "failed", null, "Jana Roth, jana@nordwind.example"], "agent down");
assert.deepEqual((await submit(tender.id)).body, { run: null, agent: "failed" }, "agent down");
assert.equal((await answer("s1", { question: "q1", text: "x" })).body.error.code, "agent_failed");
delete process.env.AGENT_API_URL;

// WhatsApp: a one-time link; the phone that sends its code is linked; the bridge resolves phone → org
const phone = String(4900000000000 + (run % 1e9));
let link = await call("POST", "/v1/whatsapp", { key: nk.body.key });
assert.deepEqual([link.status, link.body.whatsapp], [201, null], JSON.stringify(link.body));
const waCode = decodeURIComponent(link.body.link).match(/link ([\w-]{8})$/)![1];
assert.ok(link.body.link.startsWith(`https://wa.me/${process.env.WHATSAPP_NUMBER}?text=`));
assert.equal((await call("POST", "/internal/whatsapp", { json: { phone, text: "hi" } })).status, 401, "bridge key required");
assert.equal((await call("POST", "/internal/whatsapp", { headers: { authorization: "Bearer nope" }, json: { phone, text: "hi" } })).status, 401);
const internal = (json: object) => call("POST", "/internal/whatsapp", { headers: { authorization: `Bearer ${process.env.INTERNAL_API_KEY}` }, json });
assert.deepEqual([(await internal({ phone, text: "hi" })).body.error.code], ["not_linked"]);
assert.equal((await internal({ phone, text: "link AAAAAAAA" })).body.error.code, "invalid_code");
const linked = await internal({ phone, text: `link ${waCode}` });
assert.deepEqual([linked.status, linked.body.linked, linked.body.name], [200, true, "Nordwind GmbH"]);
assert.equal((await internal({ phone, text: `link ${waCode}` })).body.error.code, "invalid_code", "a code works once");
const chat = await internal({ phone, text: "Any new tenders?" });
assert.deepEqual([chat.body.org, chat.body.linked], [linked.body.org, false]);
assert.equal((await call("GET", "/v1/onboarding", { key: nk.body.key })).body.whatsapp, phone);
// the same phone linked by another org moves there
const otherCode = decodeURIComponent((await call("POST", "/v1/whatsapp", { key: other })).body.link).match(/link ([\w-]{8})$/)![1];
assert.equal((await internal({ phone, text: `link ${otherCode}` })).body.name, "Other");
assert.equal((await call("GET", "/v1/onboarding", { key: nk.body.key })).body.whatsapp, null);
assert.equal((await call("DELETE", "/v1/whatsapp", { key: other })).status, 200);
assert.equal((await internal({ phone, text: "hi" })).status, 404, "unlinked");

// the first search: the API keeps the run id and asks the agent how it goes; a lost run without tenders starts over
const searchRuns: Record<string, object> = {};
let searchReply = 403, agentDown = false;
const searchAgent = createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c;
  if (req.method === "POST") return void res.writeHead(searchReply).end(JSON.stringify(searchReply < 300 ? { id: "q1", status: "running" } : { error: "no" }));
  if (agentDown) return void res.writeHead(502).end("{}");
  const found = searchRuns[req.url!.split("/")[3]];
  res.writeHead(found ? 200 : 404).end(JSON.stringify(found ?? { error: "unknown run" }));
}).listen(0, "127.0.0.1");
await new Promise((r) => searchAgent.once("listening", r));
process.env.AGENT_API_URL = `http://127.0.0.1:${(searchAgent.address() as { port: number }).port}`;
const search = async () => (await call("GET", "/v1/onboarding", { key: other })).body.search;
const until = async (want: string) => { for (let i = 0; i < 30; i++) { const s = await search(); if (s?.state === want) return s; await new Promise((r) => setTimeout(r, 100)); } return search(); };
assert.equal(await search(), null, "profile not complete");
for (const [id, content] of [["company", "Other Oy, Finland, founded 2020, 5 employees."], ["offer", "Accessible web services for cities."], ["contracts", "Software, EUR 50k-500k, FI, Finnish."],
  ["references", "City of Turku, booking service, 2024, EUR 90k, public."], ["finance", "Revenue 2025 EUR 0.6M."], ["contact", "Ella Koski, CEO, ella@other.example"]] as const)
  assert.equal((await put(id, content, null, other)).status, 200, id);
const refused = await until("failed");
assert.deepEqual([refused.state, refused.error], ["failed", "The agent refused the search (403)."], "refused: shown, not retried");
await db.update("orgs", `id=eq.${otherOrg.id}`, { search_started_at: null, search_error: null });
searchReply = 202;
searchRuns.q1 = { id: "q1", org: otherOrg.id, job: "search", status: "running", files: [] };
const running = await until("running");
assert.deepEqual([running.state, running.run], ["running", "q1"]);
agentDown = true;
assert.equal((await search()).state, "unreachable");
agentDown = false;
searchRuns.q1 = { id: "q1", org: otherOrg.id, job: "search", status: "done", ended: "2026-12-03T12:00:00.000Z", files: ["search-terms.md", "tenders/a/tender.md", "tenders/b/tender.md"] };
assert.deepEqual(await search(), { state: "done", run: "q1", started_at: running.started_at, ended_at: "2026-12-03T12:00:00.000Z", found: 2,
  again_at: new Date(Date.parse(running.started_at) + 86_400_000).toISOString() }, "one search a day: again_at a day after it started");
searchRuns.q1 = { id: "q1", org: otherOrg.id, job: "search", status: "failed", files: [], errors: ["tools did not load (keenable: 429)"] };
assert.deepEqual([(await search()).state, (await search()).error], ["failed", "tools did not load (keenable: 429)"]);
delete searchRuns.q1; // the agent restarted: no tenders to show for the run, so it starts over
assert.equal((await search()).state, "starting");
searchRuns.q1 = { id: "q1", org: otherOrg.id, job: "search", status: "running", files: [] };
assert.equal((await until("running")).state, "running", "handed over again");
// claimed long ago without a run (the API stopped halfway): starts over
await db.update("orgs", `id=eq.${otherOrg.id}`, { search_run: null, search_started_at: new Date(Date.now() - 10 * 60_000).toISOString() });
assert.equal((await search()).state, "starting");
assert.equal((await until("running")).run, "q1", "handed over again");
// search again: only once the last search has ended, with a complete profile, free until the first tender
const searchAgain = () => call("POST", "/v1/search", { key: other });
assert.equal((await searchAgain()).body.error.code, "search_running", "the last search is still running");
searchRuns.q1 = { id: "q1", org: otherOrg.id, job: "search", status: "done", ended: "2026-12-03T12:00:00.000Z", files: [] };
assert.equal((await searchAgain()).body.error.code, "search_cooldown", "one search a day");
await db.update("orgs", `id=eq.${otherOrg.id}`, { search_started_at: new Date(Date.now() - 86_400_000 - 60_000).toISOString() }); // a day ago
const restarted = await searchAgain();
assert.equal(restarted.status, 202, JSON.stringify(restarted.body));
assert.equal(restarted.body.search.state, "starting");
assert.equal((await searchAgain()).body.error.code, "search_running", "one at a time");
searchRuns.q1 = { id: "q1", org: otherOrg.id, job: "search", status: "running", files: [] };
const rerun = await until("running");
assert.equal(rerun.started_at.slice(0, 19), restarted.body.search.started_at.slice(0, 19), "the new search is the one shown");
searchRuns.q1 = { id: "q1", org: otherOrg.id, job: "search", status: "failed", files: [], errors: ["boom"] };
assert.equal((await searchAgain()).status, 202, "a failed search can be retried");
searchRuns.q1 = { id: "q1", org: otherOrg.id, job: "search", status: "done", files: [] };
await until("done");
const savedProfile = (await call("GET", "/v1/files/profile.md", { key: other })).body;
assert.equal((await putFile("profile.md", "## company\nOther Oy", other)).status, 200);
assert.equal((await searchAgain()).body.error.code, "profile_incomplete");
assert.equal((await putFile("profile.md", savedProfile, other)).status, 200);
searchAgent.close();
delete process.env.AGENT_API_URL;
assert.equal((await searchAgain()).body.error.code, "agent_offline");
assert.equal((await call("POST", "/v1/tenders", { key: other, json: { title: "Found by the free search" } })).status, 201);
assert.equal((await searchAgain()).body.error.code, "payment_required", "the free search found a tender");
// Keenable Monitors (#70), feature flag on by default: the paid org's search-terms.md topics become monitors, signed
// deliveries become hits, hits go to the agent's triage job. Off: the monitors are paused and deliveries dropped.
{
  const monitors = await import("./monitors.ts");
  assert.deepEqual(monitors.flag(), { on: false, why: "no KEENABLE_API_KEY" }, "off without a key");
  Object.assign(process.env, { KEENABLE_API_KEY: "kn_check", PUBLIC_API_URL: "https://api.check.example" });
  assert.deepEqual(monitors.flag(), { on: true }, "on by default");
  const topics = ["Public tender notices for port logistics software in Germany", "Rail freight planning software tenders in the Netherlands", "Third topic about fleet tracking SaaS tenders in Austria", "A fourth topic that is one too many for the list"];
  assert.deepEqual(monitors.monitorQueries(`---\nmonitors:\n  - "${topics[0]}"\n  - short\n  - '${topics[1]}'\n  - ${topics[2]}\n  - ${topics[3]}\nother: x\n---\n# Terms`), topics.slice(0, 3));
  assert.deepEqual(monitors.monitorQueries("# Terms\nmonitors:\n  - Not in the front matter at all, ignored"), []);
  assert.deepEqual(monitors.monitorQueries(`---\nmonitors: ["${topics[0]}", '${topics[1]}']\n---\n`), topics.slice(0, 2), "a flow list");
  assert.deepEqual(monitors.monitorQueries(`---\nmonitors:\n  - >-\n    ${topics[0]}\n---\n`), [topics[0]], "a folded string");
  assert.deepEqual(monitors.monitorQueries("---\nmonitors: [unclosed\n---\n"), [], "YAML that does not parse");
  const terms = (list: string[]) => putFile("search-terms.md", `---\nmonitors:\n${list.map((t) => `  - "${t}"`).join("\n")}\n---\n# Search terms\n`);
  const rows = async () => (await db.select("monitors", `org_id=eq.${org.id}&select=*&order=query`));
  const ours = () => keenableCalls.filter((c) => c.body?.metadata?.org === org.id || c.path.includes(`mon_${run}_`));
  const hits = async () => db.select("monitor_hits", `org_id=eq.${org.id}&select=url,state,run&order=created_at`);

  // a paid org: one monitor per topic, each with its own webhook URL, the org in metadata, the row id as idempotency key
  await terms(topics.slice(0, 2));
  await monitors.tick();
  let mine = await rows();
  assert.deepEqual(mine.map((r) => [r.query, r.status, !!r.keenable_id, r.secret?.startsWith("whsec_")]), [[topics[0], "active", true, true], [topics[1], "active", true, true]]);
  const creates = ours().filter((c) => c.method === "POST");
  assert.equal(creates.length, 2);
  for (const c of creates) {
    const row = mine.find((r) => r.query === c.body.search.query)!;
    assert.deepEqual([c.key, c.idem, c.body.metadata, c.body.webhook], ["kn_check", row.id, { org: org.id, monitor: row.id },
      { url: `https://api.check.example/webhooks/keenable/${row.id}`, events: ["monitor.result.found", "monitor.disabled"] }]);
  }
  let before = ours().length;
  await monitors.tick();
  assert.equal(ours().length, before, "nothing changed: no calls");

  // the webhook: Standard Webhooks signature with that monitor's secret, within 5 minutes; a page is stored once
  const [m1] = mine;
  const deliver = (row: any, event: object, o: { ts?: number; sig?: string; path?: string } = {}) => {
    const raw = JSON.stringify(event), id = `msg_${Math.random()}`, ts = String(o.ts ?? Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", Buffer.from(row.secret.slice(6), "base64")).update(`${id}.${ts}.${raw}`).digest("base64");
    return fetch(`${API}${o.path ?? `/webhooks/keenable/${row.id}`}`, { method: "POST", headers: { "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": o.sig ?? `v1,old v1,${sig}` }, body: raw });
  };
  const found = (url: string) => ({ id: `evt_${Math.random()}`, type: "monitor.result.found", created_at: new Date().toISOString(), data: { monitor_id: m1.keenable_id, result: { url, title: "Port software notice", summary: "A port tenders berth planning software.", importance: 4, published_at: null } }, metadata: { org: org.id, monitor: m1.id } });
  const notice = `https://ted.europa.eu/en/notice/-/detail/${run}-1`;
  assert.equal((await deliver(m1, found(notice))).status, 204);
  assert.equal((await deliver(m1, found(notice))).status, 204, "redelivered");
  assert.deepEqual(await hits(), [{ url: notice, state: "new", run: null }], "stored once");
  // what Settings shows: the topics and the page, no secrets or Keenable ids; another org sees none of it
  const shown = async (key = k) => (await call("GET", "/v1/monitors", { key })).body;
  let v = await shown();
  assert.deepEqual([v.state, v.topics.map((t: any) => [t.query, t.status]), v.runs], ["on", [[topics[0], "active"], [topics[1], "active"]], { today: 0, per_day: 3 }]);
  assert.deepEqual(v.pages.map((p: any) => [p.url, p.state, p.topic, p.title]), [[notice, "waiting", topics[0], "Port software notice"]]);
  assert.ok(!JSON.stringify(v).includes("whsec_") && !JSON.stringify(v).includes("mon_"), "no secrets or Keenable ids");
  assert.deepEqual((await shown(other)).topics, []);
  assert.equal((await call("GET", "/v1/monitors")).status, 401);
  assert.equal((await deliver(m1, found(notice), { sig: "v1,AAAA" })).status, 400, "wrong signature");
  assert.equal((await deliver({ ...m1, secret: mine[1].secret }, found(notice))).status, 400, "another monitor's secret");
  assert.equal((await deliver(m1, found(notice), { ts: Math.floor(Date.now() / 1000) - 600 })).status, 400, "too old");
  assert.equal((await deliver(m1, found(notice), { path: "/webhooks/keenable/00000000-0000-0000-0000-000000000000" })).status, 404);
  assert.equal((await deliver(m1, found(notice), { path: "/webhooks/keenable/nope" })).status, 404);

  // triage: the org's new pages go to its agent in one run, then they are sent
  const triaged: any[] = [];
  const agent = createServer(async (req, res) => {
    let b = ""; for await (const c of req) b += c;
    triaged.push(JSON.parse(b));
    res.writeHead(202).end(JSON.stringify({ id: `triage-${triaged.length}`, status: "running" }));
  }).listen(0, "127.0.0.1");
  await new Promise((r) => agent.once("listening", r));
  process.env.AGENT_API_URL = `http://127.0.0.1:${(agent.address() as { port: number }).port}`;
  await monitors.dispatch(org.id);
  assert.deepEqual(triaged, [{ org: org.id, job: "triage", pages: [{ url: notice, title: "Port software notice", summary: "A port tenders berth planning software." }] }]);
  assert.deepEqual(await hits(), [{ url: notice, state: "sent", run: "triage-1" }]);
  v = await shown();
  assert.deepEqual([v.pages[0].state, v.pages[0].run, v.runs.today], ["sent", "triage-1", 1]);
  await monitors.dispatch(org.id);
  assert.equal(triaged.length, 1, "nothing new: no run");

  // flag off: monitors paused, deliveries answered 204 and dropped, no triage; back on: resumed
  process.env.KEENABLE_MONITORS = "0";
  before = ours().length;
  await monitors.tick();
  assert.deepEqual(ours().slice(before).map((c) => [c.method, c.body]), [["PATCH", { status: "paused" }], ["PATCH", { status: "paused" }]]);
  assert.deepEqual((await rows()).map((r) => r.status), ["paused", "paused"]);
  assert.equal((await deliver(m1, found(`${notice}-off`))).status, 204);
  assert.equal((await hits()).length, 1, "dropped while off");
  await monitors.dispatch(org.id);
  assert.equal(triaged.length, 1);
  delete process.env.KEENABLE_MONITORS;
  before = ours().length;
  await monitors.tick();
  assert.deepEqual(ours().slice(before).map((c) => [c.method, c.body]), [["PATCH", { status: "active" }], ["PATCH", { status: "active" }]]);

  // a topic dropped from search-terms.md: its monitor is deleted
  await terms([topics[0]]);
  before = ours().length;
  await monitors.tick();
  assert.deepEqual(ours().slice(before).map((c) => [c.method, c.path]), [["DELETE", `/v1/monitors/${mine[1].keenable_id}`]]);
  assert.deepEqual((await rows()).map((r) => r.query), [topics[0]]);

  // no public https address (local): created without a webhook and polled; once there is one, the webhook is added
  delete process.env.PUBLIC_API_URL; // APP_URL is http://localhost:5173
  await terms([topics[0], topics[2]]);
  before = ours().length;
  await monitors.tick();
  const polled = ours().slice(before);
  assert.deepEqual(polled.map((c) => [c.method, c.body?.webhook]), [["POST", undefined], ["GET", undefined], ["GET", undefined]]);
  const pollRow = (await rows()).find((r) => r.query === topics[2])!;
  assert.deepEqual([pollRow.secret, polled[1].path, polled[2].path], [null, `/v1/monitors/${pollRow.keenable_id}/results?limit=20`, `/v1/monitors/${pollRow.keenable_id}/results?limit=20&cursor=c2`]);
  assert.deepEqual((await hits()).filter((h) => h.url.includes(`${run}-polled`)).map((h) => h.run), ["triage-2", "triage-2"], "polled two pages, then triaged in the same pass");
  process.env.PUBLIC_API_URL = "https://api.check.example";
  before = ours().length;
  await monitors.tick();
  const third = (await rows()).find((r) => r.query === topics[2])!;
  assert.deepEqual(ours().slice(before).map((c) => [c.method, c.body?.webhook?.url]), [["PATCH", `https://api.check.example/webhooks/keenable/${third.id}`]]);
  assert.equal(third.secret, secretFor(`${third.keenable_id}-added`));

  // search-terms.md written: synced a minute later (shortened here) without a pass. Keenable made the monitor but its
  // answer was lost: the row waits, and the next sync asks again under the same key and gets the same monitor.
  monitors.timing.syncDelayMs = 20;
  loseNextCreate = true;
  before = ours().length;
  await terms([topics[0], topics[2], topics[1]]);
  const waitFor = async (ok: () => Promise<boolean>) => { for (let i = 0; i < 50 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 50)); };
  await waitFor(async () => ours().length > before);
  await new Promise((r) => setTimeout(r, 200));
  const lost = (await rows()).find((r) => r.query === topics[1])!;
  assert.deepEqual([lost.keenable_id, lost.secret], [null, null], "the answer was lost");
  assert.equal((await deliver({ ...lost, secret: secretFor("x") }, found(`${notice}-lost`))).status, 404, "no secret yet");
  await monitors.tick();
  const retried = ours().filter((c) => c.method === "POST" && c.idem === lost.id);
  assert.equal(retried.length, 2, "asked twice under the row id");
  const kept = (await rows()).find((r) => r.query === topics[1])!;
  assert.deepEqual([kept.id, kept.keenable_id, kept.secret], [lost.id, (createdFor.get(lost.id) as any).id, (createdFor.get(lost.id) as any).webhook.secret], "the monitor Keenable made, not a second one");
  monitors.timing.syncDelayMs = 60_000;

  // at most MONITOR_RUNS_PER_DAY triage runs per org in 24 hours; the rest waits, best first
  process.env.MONITOR_RUNS_PER_DAY = "2";
  assert.equal((await deliver(m1, found(`${notice}-capped`))).status, 204);
  await monitors.dispatch(org.id);
  assert.equal(triaged.length, 2, "two runs today already");
  assert.equal((await hits()).find((h) => h.url === `${notice}-capped`)?.state, "new", "waits");
  assert.equal((await shown()).pages.find((p: any) => p.url === `${notice}-capped`).state, "queued", "shown as queued for the daily limit");
  delete process.env.MONITOR_RUNS_PER_DAY; // 3
  await Promise.all([monitors.dispatch(org.id), monitors.dispatch(org.id)]);
  assert.equal(triaged.length, 3, "one run, not two");
  assert.deepEqual((await hits()).find((h) => h.url === `${notice}-capped`), { url: `${notice}-capped`, state: "sent", run: "triage-3" });

  // the plan lapses: paused, and no triage
  await db.update("orgs", `id=eq.${org.id}`, { plan_status: "canceled" });
  before = ours().length;
  await monitors.tick();
  assert.deepEqual(ours().slice(before).map((c) => c.body), [{ status: "paused" }, { status: "paused" }, { status: "paused" }]);
  await db.update("orgs", `id=eq.${org.id}`, { plan_status: "active" });

  // Settings: the user sets the topics (marked as theirs, synced at once), pauses and resumes the watch, hands topics back
  const patch = (json: object) => call("PATCH", "/v1/monitors", { key: k, json });
  const callsOf = async (fn: () => Promise<unknown>) => { const b = ours().length; await fn(); return ours().slice(b).map((c) => [c.method, c.body?.status ?? c.path]).sort(); };
  let changed = await callsOf(() => patch({ topics: [` ${topics[0]} `, topics[2]] }));
  assert.deepEqual(changed, [["DELETE", `/v1/monitors/${kept.keenable_id}`], ["PATCH", "active"], ["PATCH", "active"]], "the dropped topic deleted, the others resumed, without a pass");
  v = await shown();
  assert.deepEqual([v.state, v.topics_by, v.topics.map((t: any) => t.query)], ["on", "user", [topics[0], topics[2]]]);
  const termsMd = (await call("GET", "/v1/files/search-terms.md", { key: k })).body;
  assert.match(termsMd, /monitors_by: user/);
  assert.deepEqual(monitors.monitorQueries(termsMd), [topics[0], topics[2]]);
  changed = await callsOf(() => patch({ paused: true }));
  assert.deepEqual(changed, [["PATCH", "paused"], ["PATCH", "paused"]], "paused at once");
  v = await shown();
  assert.equal(v.state, "paused");
  assert.ok(v.paused_at);
  assert.deepEqual(await callsOf(() => monitors.tick()), [], "a pass leaves a paused org alone");
  assert.equal((await deliver(m1, found(`${notice}-paused`))).status, 204);
  await monitors.dispatch(org.id);
  assert.equal(triaged.length, 3, "no triage while paused");
  process.env.MONITOR_RUNS_PER_DAY = "10"; // 3 used above
  changed = await callsOf(() => patch({ paused: false }));
  assert.deepEqual(changed, [["PATCH", "active"], ["PATCH", "active"]], "resumed at once");
  await new Promise((r) => setTimeout(r, 300)); // the waiting page goes to triage right after
  assert.equal(triaged.length, 4, "the page that waited goes to triage");
  delete process.env.MONITOR_RUNS_PER_DAY;
  changed = await callsOf(() => patch({ topics: [] }));
  assert.deepEqual(changed.map((c) => c[0]), ["DELETE", "DELETE"], "no topics: monitors removed");
  v = await shown();
  assert.deepEqual([v.topics, v.topics_by], [[], "agent"], "the next search picks topics again");
  for (const bad of [{}, { paused: "yes" }, { topics: ["short"] }, { topics: topics }, { topics: "x" }])
    assert.equal((await patch(bad)).status, 400, JSON.stringify(bad));
  assert.equal((await call("PATCH", "/v1/monitors", { json: { paused: true } })).status, 401);

  agent.close(); agent.closeAllConnections();
  delete process.env.AGENT_API_URL;
  await db.remove("monitors", `org_id=eq.${org.id}`); // no leftovers for the next run of this check
  await call("DELETE", "/v1/files/search-terms.md", { key: k });
  delete process.env.KEENABLE_API_KEY;
}

// signup rate limit: 5 per hour per IP (4 used above)
const limited = await call("POST", "/v1/signup", { json: { email: `x+${run}@x.example`, company: "X" } });
assert.equal(limited.status, 201);
const r = await call("POST", "/v1/signup", { json: { email: `y+${run}@x.example`, company: "Y" } });
assert.deepEqual([r.status, r.body.error.code, r.body.error.retryable], [429, "rate_limited", true]);
assert.ok(r.body.error.retry_after > 0);

// live stream (GET /v1/stream, WebSocket): the caller's org's agent events only. Needs Redis (REDIS_URL), else 503.
{
  const ws = new WebSocket(`${API.replace("http", "ws")}/v1/stream`);
  const got: Record<string, unknown>[] = [];
  const closed = new Promise<number>((r) => { ws.onclose = (e) => r(e.code); });
  ws.onmessage = (m) => got.push(JSON.parse(String(m.data)));
  const until = async (ok: () => boolean) => { for (let i = 0; i < 50 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); assert.ok(ok()); };
  if (!process.env.REDIS_URL) {
    assert.equal(await closed, 1006, "no Redis: the upgrade is refused (503)");
    console.log("live stream skipped: REDIS_URL unset");
  } else {
    await new Promise((r) => { ws.onopen = r; });
    ws.send(JSON.stringify({ type: "auth", token: nk.body.key }));
    await until(() => got.some((m) => m.type === "ready"));
    const { emit } = await import("../agent/events.ts");
    const [mine] = await db.select("orgs", `email=eq.${encodeURIComponent(email)}&select=id`);
    emit({ org: otherOrg.id, run: "r-other", kind: "step", text: "not yours" });
    emit({ org: mine.id, run: `r-${run}`, kind: "step", text: "Reading profile.md" });
    await until(() => got.some((m) => m.run === `r-${run}`));
    const e = got.find((m) => m.run === `r-${run}`)!;
    assert.deepEqual([e.type, e.kind, e.text, "org" in e, typeof e.id], ["event", "step", "Reading profile.md", false, "string"]);
    assert.ok(!got.some((m) => m.run === "r-other"), "another org's events never reach this socket");
    // a page opened later gets the recent events first
    const late = new WebSocket(`${API.replace("http", "ws")}/v1/stream`);
    const replay: Record<string, unknown>[] = [];
    late.onmessage = (m) => replay.push(JSON.parse(String(m.data)));
    await new Promise((r) => { late.onopen = r; });
    late.send(JSON.stringify({ type: "auth", token: nk.body.key }));
    await until(() => replay.some((m) => m.run === `r-${run}`));
    late.close();
    ws.close();
    // a bad token: told why, then closed
    const bad = new WebSocket(`${API.replace("http", "ws")}/v1/stream`);
    const badClosed = new Promise<number>((r) => { bad.onclose = (e) => r(e.code); });
    await new Promise((r) => { bad.onopen = r; });
    bad.send(JSON.stringify({ type: "auth", token: "tnd_nope_nope_nope_nope_nope_nope" }));
    assert.equal(await badClosed, 4401);
  }
}

server.close();
console.log("ok");
process.exit(0); // the live stream's Redis connections stay open
