/* Example data until the API (#4) and storage (#5) exist. Tenders are real notices checked on
   2026-12-03; their requirements, the profile details and all counts are illustrative. */

export const TODAY = new Date("2026-12-03T12:00:00Z")

export type ReqState = "met" | "likely" | "hard"
export type Req = { name: string; state: ReqState; note: string; effort?: string; action?: { label: string; auto: boolean } }
export type Person = { role: string; org: string; how: string }
export type Tender = {
  id: string; title: string; buyer: string; country: string; market: MarketId; type: "Services" | "Supplies" | "Works" | "RFI"
  value: number | null; currency: "EUR" | "USD" | "CHF" | "GBP" | "DKK"; valueNote?: string
  deadline: string; deadlineNote?: string; fit: number; chance: number; effort: string
  source: { name: string; url: string }; why: string[]; reqs: Req[]; people: Person[]
}
export type Stage = "preparing" | "submitted" | "won" | "lost"
export type Deal = { id: string; tenderId: string; stage: Stage; ready: boolean; note?: string; external?: boolean; missed?: boolean }

export type MarketId = "eu" | "de" | "ch" | "uk" | "us" | "ca" | "nordics"
export const MARKETS: { id: MarketId; name: string; source: string; watched: number }[] = [
  { id: "eu", name: "EU", source: "TED", watched: 4812 },
  { id: "de", name: "Germany", source: "Federal and state portals", watched: 2106 },
  { id: "ch", name: "Switzerland", source: "simap.ch", watched: 640 },
  { id: "uk", name: "United Kingdom", source: "Find a Tender, GCA", watched: 1877 },
  { id: "us", name: "United States", source: "SAM.gov, state portals", watched: 3920 },
  { id: "ca", name: "Canada", source: "CanadaBuys", watched: 1105 },
  { id: "nordics", name: "Nordics", source: "FI · SE · DK · NO", watched: 1394 },
]

const ted = (id: string) => ({ name: `TED ${id}`, url: `https://ted.europa.eu/en/notice/-/detail/${id}` })

export const TENDERS: Tender[] = [
  {
    id: "chemnitz", title: "AI inference service with an OpenAI-compatible API", buyer: "City of Chemnitz", country: "DE", market: "de", type: "Services",
    value: null, currency: "EUR", valueNote: "Not stated", deadline: "2026-12-18", fit: 5, chance: 62, effort: "1 day + partner", source: ted("800874-2026"),
    why: ["Exactly your product: managed inference endpoints", "German data centre and C5 attestation", "Pure service contract: no hardware to deliver"],
    reqs: [
      { name: "Inference service operated by the contractor", state: "met", note: "Managed inference endpoints in production" },
      { name: "OpenAI-compatible API", state: "met", note: "Listed in your profile" },
      { name: "Hosting in the EU, GDPR data processing agreement", state: "met", note: "Data centres in Finland and Germany, DPA on file" },
      { name: "German cloud security attestation (C5)", state: "met", note: "C5 since June 2026" },
      { name: "Declaration on exclusion grounds (§§ 123–124 GWB)", state: "likely", note: "Standard form, answers come from your profile", effort: "15 min", action: { label: "Fill it for me", auto: true } },
      { name: "Trade register extract, under 3 months old", state: "likely", note: "Yours on file is from 2025", effort: "1 day", action: { label: "Order it", auto: true } },
      { name: "Reference: comparable service for a public buyer", state: "hard", note: "Your references are private companies", effort: "Partner", action: { label: "Find a partner", auto: false } },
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
    value: 6_000_000_000, currency: "EUR", valueNote: "3 consortia", deadline: "2026-12-30", deadlineNote: "17:00 CET", fit: 5, chance: 30, effort: "Consortium",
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

export const SEED_DEALS: Deal[] = [
  { id: "d-gigafactory", tenderId: "gigafactory", stage: "preparing", ready: true, external: true, note: "Prepared with AIGF Northern" },
  { id: "d-dmi", tenderId: "dmi", stage: "lost", ready: false, missed: true, note: "Missed: closed before you joined" },
]

export const AGENT_LOG = [
  ["08:02", "Profile updated by Claude Code", "claude"],
  ["08:03", "7 search terms, 3 CPV codes derived", "doc"],
  ["09:12", "Read 1,287 new notices on TED", "EU"],
  ["09:14", "4 fit Verda's profile, 1,283 dropped", "globe"],
  ["09:15", "Chemnitz: 7 requirements, 4 met", "DE"],
  ["09:16", "WhatsApp: Chemnitz closes 18 Dec", "whatsapp"],
  ["09:31", "simap.ch: Swiss Government Cloud, lot 2", "CH"],
  ["09:32", "Swiss lot 2: data must stay in CH. Partner needed", "CH"],
] as const

export const COMPANY = {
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
