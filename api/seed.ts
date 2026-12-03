// Demo org: Verda (Helsinki GPU cloud), written through the API the way an agent would. `node api/seed.ts <login email>`
// Tenders are real notices checked on 2026-12-03; their requirements, odds, buyer histories, the profile details and the documents are illustrative.
// Re-running updates the profile and adds missing tenders (matched by source URL). Prints a one-time login link.
import { createServer } from "node:http";

const email = process.argv[2]?.toLowerCase();
if (!email?.includes("@")) { console.error("usage: node api/seed.ts <login email>"); process.exit(1); }
const { handler } = await import("./server.ts");
const db = await import("./db.ts");
const { createHash, randomBytes } = await import("node:crypto");

const ted = (id: string) => ({ name: `TED ${id}`, url: `https://ted.europa.eu/en/notice/-/detail/${id}` })

const TENDERS = [
  {
    id: "chemnitz", title: "AI inference service with an OpenAI-compatible API", buyer: "City of Chemnitz", country: "DE", market: "de", type: "Services",
    value: null, currency: "EUR", valueNote: "Not stated", deadline: "2026-12-18", fit: 5, chance: 62,
    odds: { basis: "4 IT service awards on TED, 2022 to 2026", awards: 4, bidders: 3, smeWins: 2, incumbent: "Example Rechenzentrum GmbH",
      notes: ["Awarded on price in 3 of 4", "Never renewed a supplier without a new tender"], file: "buyers/city-of-chemnitz.md" },
    effort: "1 day + partner", source: { ...ted("800874-2026"), documents: "https://www.evergabe.de/unterlagen/3484646" },
    why: ["Exactly your product: managed inference endpoints", "German data centre and C5 attestation", "Pure service contract: no hardware to deliver"],
    reqs: [
      { name: "Inference service operated by the contractor", state: "met", note: "Managed inference endpoints in production" },
      { name: "OpenAI-compatible API", state: "met", note: "Listed in your profile" },
      { name: "Hosting in the EU, GDPR data processing agreement", state: "met", note: "Data centres in Finland and Germany, DPA on file" },
      { name: "German cloud security attestation (C5)", state: "met", note: "C5 since June 2026" },
      { name: "Declaration on exclusion grounds (§§ 123–124 GWB)", state: "likely", note: "Standard form, answers come from your profile", effort: "15 min", action: { label: "Fill it for me", auto: true } },
      { name: "Trade register extract, under 3 months old", state: "likely", note: "Yours on file is from 2025", effort: "1 day", action: { label: "Order it", auto: true } },
      { name: "2 comparable public-sector AI inference references", state: "hard", note: "Last three years. Your references are private.", effort: "Partner", action: { label: "Find a partner", auto: false } },
    ],
    people: [
      { role: "Contracting authority", org: "City of Chemnitz", how: "Signs the contract" },
      { role: "Procurement office", org: "Vergabestelle", how: "Questions only through the portal until the deadline" },
      { role: "Data protection officer", org: "City of Chemnitz", how: "Reviews the DPA" },
    ],
  },
  {
    id: "empire", title: "AI system of up to 5 MW, Gamma phase (RFI)", buyer: "Empire AI Consortium, University at Buffalo", country: "US", market: "us", type: "RFI",
    value: 160_000_000, currency: "USD", valueNote: "Gamma and Delta, estimated", deadline: "2026-12-04", deadlineNote: "16:00 ET", fit: 4, chance: 40, effort: "1 week",
    source: { name: "RFI 2140363", url: "https://app.govly.com/public/opportunities/17302292" },
    why: ["Asks whether to run the system as a managed service", "No pre-qualification for the RFI", "RFP follows around 15 January"],
    reqs: [
      { name: "RFI response, no pre-qualification", state: "met", note: "Open to any vendor" },
      { name: "System of up to 5 MW IT load", state: "met", note: "NVL72 racks, 250 MW planned for 2027" },
      { name: "Indicative pricing", state: "likely", note: "Drafted from your GPU list prices", effort: "2 h", action: { label: "Draft it", auto: true } },
      { name: "New York MWBE goals for the white-space part", state: "likely", note: "Team with a certified MWBE contractor", effort: "1 week", action: { label: "Find a partner", auto: false } },
    ],
    people: [
      { role: "Buyer", org: "Empire AI Consortium", how: "RFI responses by email to the listed contact" },
      { role: "Host site", org: "University at Buffalo", how: "Research Computing Center, Amherst NY" },
    ],
  },
  {
    id: "uk-dps", title: "AI dynamic purchasing system (RM6200)", buyer: "Government Commercial Agency", country: "UK", market: "uk", type: "Services",
    value: null, currency: "GBP", valueNote: "Call-offs vary", deadline: "2029-02-23", deadlineNote: "Join any time", fit: 4, chance: 55, effort: "5 h",
    source: { name: "GCA RM6200", url: "https://www.gca.gov.uk/agreements/RM6200" },
    why: ["UK public bodies buy managed AI and model hosting here", "Join once, then bid on call-offs", "No UK entity required"],
    reqs: [
      { name: "Managed AI services or model hosting", state: "met", note: "Inference endpoints, GPU cloud" },
      { name: "Register on the purchasing system", state: "likely", note: "Account on the GCA portal", effort: "2 h", action: { label: "Register me", auto: true } },
      { name: "Selection questionnaire", state: "likely", note: "Most answers come from your profile", effort: "3 h", action: { label: "Fill it for me", auto: true } },
    ],
    people: [{ role: "Framework owner", org: "Government Commercial Agency", how: "Call-offs come from each public body" }],
  },
  {
    id: "gigafactory", title: "AI Gigafactories, lot 2: large-scale", buyer: "EuroHPC Joint Undertaking", country: "EU", market: "eu", type: "Services",
    value: 6_000_000_000, currency: "EUR", valueNote: "3 consortia", deadline: "2026-12-30", deadlineNote: "17:00 CET", fit: 5, chance: 30,
    odds: { basis: "2 system awards on TED, 2024 to 2025", awards: 2, bidders: 3, smeWins: 0, incumbent: null,
      notes: ["Large systems went to vendor consortia, never one company", "Scored 60% on quality, 40% on price"], file: "buyers/eurohpc-joint-undertaking.md" },
    effort: "Consortium",
    source: ted("821175-2026"),
    why: ["You are a founding partner of AI Gigafactory Northern", "Deadline extended from 3 December", "Contracts run 78 months"],
    reqs: [
      { name: "Consortium able to build and run a large-scale AI gigafactory", state: "met", note: "AIGF Northern: Nokia, Nscale, Skeleton, Telia, Verda" },
      { name: "Foreign subsidies declaration (FS-PP)", state: "likely", note: "List contributions of €4M or more per country", effort: "1 day", action: { label: "Draft it", auto: true } },
      { name: "Energy and water sustainability plan", state: "likely", note: "Prepared by the consortium", effort: "Consortium", action: { label: "Ask the lead", auto: false } },
    ],
    people: [
      { role: "Contracting authority", org: "EuroHPC Joint Undertaking", how: "Questions through the EU Funding & Tenders portal" },
      { role: "Consortium lead", org: "AI Gigafactory Northern", how: "Coordinates the joint tender" },
    ],
  },
  {
    id: "swiss-cloud", title: "Swiss Government Cloud, lot 2: public cloud with data in Switzerland", buyer: "Federal Office of Information Technology (BIT)", country: "CH", market: "ch", type: "Services",
    value: 2_000_000_000, currency: "CHF", valueNote: "2 winners, up to 14 years", deadline: "2026-12-18", deadlineNote: "Request to participate", fit: 3, chance: 18, effort: "Partner",
    source: { name: "simap 45894", url: "https://www.simap.ch/de/project-detail/aa3343da-5b3c-4a84-abc2-4e8081a639e3" },
    why: ["Sovereign public cloud is your core offer", "Two winners for lot 2", "Blocked only by data residency"],
    reqs: [
      { name: "Public cloud as defined by NIST SP 800-145", state: "met", note: "Your platform qualifies" },
      { name: "Data stored and processed only in Switzerland", state: "hard", note: "No Swiss data centre: partner with a Swiss operator", effort: "Partner", action: { label: "Find Swiss partners", auto: false } },
      { name: "Platform based on open source", state: "likely", note: "Document your open-source components", effort: "1 day", action: { label: "Draft it", auto: true } },
      { name: "Request to participate on simap.ch", state: "likely", note: "Prepared from your profile", effort: "2 h", action: { label: "Prepare it", auto: true } },
    ],
    people: [{ role: "Contracting authority", org: "BIT, Federal Department of Finance", how: "Questions through the simap forum" }],
  },
  {
    id: "volucap", title: "Volumetric 3D and 4D data processing (framework)", buyer: "Volucap GmbH", country: "DE", market: "de", type: "Services",
    value: 2_000_000, currency: "EUR", deadline: "2026-12-10", fit: 2, chance: 8, effort: "Partner", source: ted("772504-2026"),
    why: ["Scored partly on a GPU day rate", "Core work is volumetric video, not compute"],
    reqs: [
      { name: "GPU infrastructure for high-end processing", state: "met", note: "Your H100 clusters" },
      { name: "Price per GPU day, high-end system", state: "met", note: "From your price list" },
      { name: "60 minutes of published volumetric video last year", state: "hard", note: "Bid as GPU partner of a volumetric studio", effort: "Partner", action: { label: "Find a studio", auto: false } },
      { name: "Two 4D Gaussian Splatting projects", state: "hard", note: "Comes from the studio partner", effort: "Partner" },
    ],
    people: [{ role: "Buyer", org: "Volucap GmbH, Potsdam-Babelsberg", how: "Questions through the DTVP portal" }],
  },
  {
    id: "dmi", title: "GPU computing for AI weather and climate models", buyer: "Danish Meteorological Institute", country: "DK", market: "nordics", type: "Services",
    value: 10_000_000, currency: "DKK", valueNote: "4 years + 2 × 12 months", deadline: "2026-09-25", fit: 5, chance: 0, effort: "—", source: ted("627881-2026"),
    why: ["Exact fit: GPU compute as a service", "Closed before you joined"],
    reqs: [
      { name: "Equity of DKK 250M or more", state: "likely", note: "Check against your last annual report" },
      { name: "Reference: nodes with 8× H100 delivered in the last 2 years", state: "met", note: "Your H100 clusters" },
    ],
    people: [{ role: "Buyer", org: "Danish Meteorological Institute", how: "Award not published yet" }],
  },
]

// The buyers' award histories (buyers/<slug>.md) behind the odds above. Example data: awards, bid counts and winners are made up.
const BUYERS: Record<string, { name: string; country: string; awards: string[]; patterns: string[] }> = {
  "city-of-chemnitz": {
    name: "City of Chemnitz", country: "DE",
    awards: [
      "2026-02-11 · Hosting of citizen services · Won by Example Rechenzentrum GmbH (SME) · 420000 EUR · 3 bids",
      "2024-09-30 · Document management software, lot 2 · Won by Example Software AG · 1100000 EUR · 4 bids",
      "2023-06-14 · Network operations · Won by Example Netz GmbH (SME) · 650000 EUR · 2 bids",
      "2022-11-02 · Data centre services · Won by Example Systems AG · 1800000 EUR · 3 bids",
    ],
    patterns: ["About 3 bids per award", "Half the awards went to SMEs", "Price weighs 60% or more", "Asks for a reference from a public buyer every time"],
  },
  "eurohpc-joint-undertaking": {
    name: "EuroHPC Joint Undertaking", country: "EU",
    awards: [
      "2025-07-21 · AI-optimised supercomputer, hosting site A · Won by an example vendor consortium · 240000000 EUR · 3 bids",
      "2024-10-08 · Mid-range system upgrade · Won by an example vendor consortium · 60000000 EUR · 2 bids",
    ],
    patterns: ["Large systems go to consortia", "2 to 3 bids per lot", "No SME has won a system lot on its own"],
  },
}

const DEALS = [
  { id: "d-gigafactory", tenderId: "gigafactory", stage: "preparing", ready: true, external: true, note: "Prepared with AIGF Northern" },
  { id: "d-dmi", tenderId: "dmi", stage: "lost", ready: false, missed: true, note: "Missed: closed before you joined" },
]

const COMPANY = {
  name: "Verda", site: "verda.com", hq: "Helsinki, Finland", founded: "2020, as DataCrunch",
  offer: ["GPU cloud: instances, clusters, bare metal", "Managed inference endpoints", "EU data residency on 100% renewable power"],
  contracts: ["Services", "Compute access", "Model hosting", "Framework agreements"],
  countries: ["EU", "United Kingdom", "Switzerland", "United States", "Canada"],
  finance: [["Revenue run rate", "$100M", "June 2026"], ["Series B", "$189M", "September 2026"], ["Previous round", "$117M", "April 2026"]],
  references: [
    { name: "Melious", what: "Sovereign AI inference provider pool", since: "Jul 2026" },
    { name: "AI Gigafactory Northern", what: "Founding partner, with Nokia, Nscale, Skeleton, Telia", since: "Nov 2026" },
    { name: "Frontier AI lab", what: "Multi-node H100 training cluster", since: "2025" },
  ],
  certificates: ["SOC 2 Type II", "ISO 27001", "ISO 27017", "ISO 27018", "ISO 27701", "C5"],
  documents: [
    { file: "soc2-type2-report.pdf", state: "ok" }, { file: "iso27001-certificate.pdf", state: "ok" }, { file: "c5-attestation.pdf", state: "ok" },
    { file: "annual-report-2025.pdf", state: "ok" }, { file: "trade-register-extract.pdf", state: "old" },
  ],
  terms: ["GPU cloud", "AI inference", "Model hosting", "HPC", "Sovereign cloud", "AI compute", "Data centre capacity"],
  cpv: [["72000000", "IT services"], ["72310000", "Data-processing services"], ["72317000", "Data storage services"]],
  excluded: ["Server and hardware purchases", "Software licences"],
  missing: "Reference for a public buyer",
}

const server = createServer(handler).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const API = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;

// The org: signed up through the API, claimed here (the demo has no inbox to read the code from).
let [org] = await db.select("orgs", `email=eq.${db.q(email)}&select=*`);
if (!org) {
  const r = await fetch(`${API}/signup`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, company: COMPANY.name, website: `https://${COMPANY.site}` }) });
  if (r.status !== 201) throw new Error(`signup: ${r.status} ${await r.text()}`);
  [org] = await db.select("orgs", `email=eq.${db.q(email)}&select=*`);
}
await db.update("orgs", `id=eq.${org.id}`, { claimed_at: org.claimed_at ?? new Date().toISOString(), expires_at: null, search_started_at: org.search_started_at ?? new Date().toISOString() });
const key = `tnd_${randomBytes(32).toString("base64url")}`; // this run's key, revoked at the end
const row = await db.insert("api_keys", { org_id: org.id, key_hash: createHash("sha256").update(key).digest("hex"), prefix: "seed" });
const call = async (method: string, path: string, body?: string | FormData, headers: Record<string, string> = {}) => {
  const r = await fetch(API + path, { method, headers: { authorization: `Bearer ${key}`, ...headers }, body });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.headers.get("content-type")?.includes("json") ? r.json() : r.text();
};
const json = { "content-type": "application/json" };

// Profile: one section at a time, revision-checked like any agent.
const C = COMPANY;
const sections: Record<string, string> = {
  company: `${C.name}, https://${C.site}. Headquarters ${C.hq}. Founded ${C.founded}.`,
  offer: C.offer.map((o) => `- ${o}`).join("\n"),
  contracts: `Contract types: ${C.contracts.join(", ")}.\nCountries: ${C.countries.join(", ")}.\nNot interested in: ${C.excluded.join(", ")}.`,
  references: C.references.map((r) => `### ${r.name}\n${r.what}, ${r.since}.`).join("\n\n"),
  finance: C.finance.map(([k, v, when]) => `- ${k}: ${v} (${when})`).join("\n"),
  certificates: C.certificates.map((c) => `- ${c}`).join("\n"),
  contact: `Tender desk, Verda: ${email}`,
};
const status = await call("GET", "/onboarding");
for (const [id, content] of Object.entries(sections)) {
  const revision = status.sections.find((s: { id: string }) => s.id === id)?.revision ?? null;
  await call("PUT", `/profile/sections/${id}`, JSON.stringify({ content, revision }), json);
}
await call("PUT", "/files/search-terms.md", `# Search terms\n\n## Terms\n${C.terms.map((t) => `- ${t}`).join("\n")}\n\n## CPV codes\n${C.cpv.map(([c, n]) => `- ${c} ${n}`).join("\n")}\n\n## Excluded\n${C.excluded.map((x) => `- ${x}`).join("\n")}\n`);

// Documents: placeholders with the right kinds, once each.
const KIND: Record<string, string> = { soc2: "certificate", iso27001: "certificate", c5: "certificate", annual: "annual_report", trade: "register_extract" };
for (const d of C.documents) {
  if (status.documents.some((x: { name: string }) => x.name === d.file)) continue;
  const f = new FormData();
  f.set("file", new Blob([`%PDF-1.4 placeholder for ${d.file}`]), d.file);
  f.set("kind", KIND[d.file.split(/[-.]/)[0]] ?? "other");
  await call("POST", "/documents", f, { "idempotency-key": `seed-${d.file}` });
}

// Tenders: tender.md in the agent's format (agent/prompts.ts); the front matter is JSON, which is YAML too.
const have = (await call("GET", "/tenders")).tenders as { id: string; md: string }[];
for (const t of TENDERS) {
  const { id: slug, ...front } = t;
  const md = `---\n${JSON.stringify({ ...front, found: "2026-12-03" }, null, 2)}\n---\n\n## Summary\n${t.why.join(". ")}.\n\n## Risks and gaps\n${t.reqs.filter((r) => r.state !== "met").map((r) => `- ${r.name}: ${r.note}`).join("\n") || "- None known"}\n`;
  const found = have.find((h) => h.md.includes(t.source.url));
  const id = found?.id ?? (await call("POST", "/tenders", JSON.stringify({ title: t.title }), json)).id;
  await call("PUT", `/files/tenders/${id}/tender.md`, md);
  const deal = DEALS.find((d) => d.tenderId === slug);
  // straight to storage: the demo org has no plan, and Apply (deal.json) is behind the paywall
  if (deal && !found) await db.writeFile(org.id, `tenders/${id}/deal.json`, JSON.stringify({ stage: deal.stage, note: deal.note, applied_at: new Date().toISOString() }), "application/json");
}

// Buyers: one award history per public buyer, shared by its tenders.
for (const [slug, b] of Object.entries(BUYERS)) {
  await call("PUT", `/files/buyers/${slug}.md`, `---\nname: ${b.name}\ncountry: ${b.country}\nids: []\nchecked: 2026-12-03\n---\n\n## Past awards\n${b.awards.map((a) => `- ${a}`).join("\n")}\n\n## Patterns\n${b.patterns.map((p) => `- ${p}`).join("\n")}\n`);
}

// An application for the gigafactory deal in the apply job's format, so the review page has something to show. Never over the agent's own.
const giga = ((await call("GET", "/tenders")).tenders as { id: string; md: string; files: string[] }[])
  .find((h) => h.md.includes(TENDERS.find((t) => t.id === "gigafactory")!.source.url));
if (giga && !giga.files.includes(`tenders/${giga.id}/application.md`)) {
  const dir = `/files/tenders/${giga.id}`;
  await call("PUT", `${dir}/drafts/cover-letter.md`, `# Cover letter\n\nTo the EuroHPC Joint Undertaking,\n\nVerda (Helsinki, Finland) takes part in the call for AI Gigafactories, lot 2, as a founding partner of the AI Gigafactory Northern consortium with Nokia, Nscale, Skeleton and Telia.\n\nVerda runs the GPU cloud of the consortium: instances, clusters and managed inference endpoints in EU data centres on renewable power. We hold SOC 2 Type II, ISO 27001 and C5.\n\n## What Verda brings\n- Operations of multi-node GPU clusters since 2020\n- 250 MW of capacity planned for 2027\n- References: Melious, a frontier AI lab\n\nKind regards,\nVerda tender desk\n`);
  await call("PUT", `${dir}/drafts/fs-pp-declaration.md`, `# Foreign subsidies declaration (FS-PP)\n\nVerda declares the financial contributions it received from third countries in the three years before this tender.\n\n## Contributions of 4 million euros or more per country\n- None from public bodies of a third country\n\n## Basis\n- Series B (September 2026) and the previous round (April 2026) are private equity, not financial contributions under the FSR\n`);
  await call("PUT", `${dir}/application.md`, `---
method: portal
where: https://ec.europa.eu/info/funding-tenders/opportunities/portal/screen/home
language: en
docs:
  - name: Cover letter
    file: drafts/cover-letter.md
    state: drafted
    note: Verda's part in AIGF Northern, from profile.md
  - name: Foreign subsidies declaration (FS-PP)
    file: drafts/fs-pp-declaration.md
    state: drafted
    note: Contributions of 4M EUR or more per country
  - name: Energy and water sustainability plan
    file: null
    state: needs-you
    note: Prepared by the consortium lead
  - name: Declaration of honour
    file: null
    state: needs-you
    note: Signed by a legal representative
steps:
  - Check Verda's PIC in the Participant Register
  - The consortium lead opens the submission in eSubmission and adds Verda
  - Upload the documents in the order above
  - Submit before 2026-12-30 17:00 CET and save the receipt
---

## Notes
- Agree the price split with AIGF Northern before the lead submits.
`);
}

const { complete } = await call("GET", "/onboarding");
await db.update("api_keys", `id=eq.${row.id}`, { revoked_at: new Date().toISOString() });
server.close();
console.log(JSON.stringify({ org: org.id, complete, tenders: TENDERS.length }));
console.log(`Login link (one use): ${await db.loginLink(email, process.env.APP_URL ?? "http://localhost:5173/")}`);
