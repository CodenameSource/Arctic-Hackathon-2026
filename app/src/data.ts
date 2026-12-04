/* Types for what the agent writes (agent/prompts.ts: tenders/<id>/tender.md) and the app's deal.json, plus the markets we watch. */
export type ReqState = "met" | "likely" | "hard" | "unknown"
export type Req = { name: string; state: ReqState; note: string; effort?: string; action?: { label: string; auto: boolean }; draft?: string; doc?: boolean; file?: string }
export type Person = { role: string; org: string; how: string }
/** The buyer's past award evidence. `file` is the buyer's history, buyers/<slug>.md. */
export type Odds = { basis: string; awards?: number | null; bidders?: number | null; smeWins?: number | null; incumbent?: string | null; notes?: string[]; file?: string }
export type Tender = {
  id: string; title: string; titleOriginal?: string; buyer: string; country: string; market: MarketId; type: string
  value: number | null; currency: string /* ISO 4217, as in the notice */; valueNote?: string
  deadline: string; deadlineNote?: string; fit: number; chance: number | null; odds?: Odds; effort: string
  source: { name: string; url: string }; why: string[]; reqs: Req[]; people?: Person[]; found?: string
}
export type Stage = "preparing" | "submitted" | "won" | "lost"
/** tenders/<id>/deal.json, written by the app and the API. `approved[].file` is relative to tenders/<id>/. */
export type DealFile = {
  stage: Stage; note?: string; contact?: string; applied_at?: string; updated_at?: string
  approved?: { file: string; at: string; revision?: string }[]; approved_at?: string; submitted_at?: string; reference?: string; run?: string
  submit_run?: string   // the org agent's last submit run (POST /v1/tenders/{id}/submit)
  /** needs-you documents the user dealt with, by doc name: `file` uploaded to documents/ (the agent sends it), none: the user sends it. */
  provided?: { name: string; file?: string; at: string }[]
}
/** One per tender, so the deal id is the tender id. The rest is read from the tender's other files. */
export type Deal = DealFile & {
  id: string; tenderId: string; drafts: number
  application: Application | null   // tenders/<id>/application.md, null until the agent writes it
  submission: Submission | null     // tenders/<id>/submission.md, the end of the agent's submit run
  changed: Record<string, string>   // file under tenders/<id>/ → when it last changed
  documentFiles: string[]   // uploaded documents still present in storage
}

/** tenders/<id>/application.md, written by the org agent's apply job. `file` is relative to tenders/<id>/. */
export type DocState = "drafted" | "needs-you"
/** needs-you only. `needed`: now (the bid can't go without it) or on-request (the buyer asks for it later). `kind`: a POST /v1/documents kind. */
export type AppDoc = { name: string; file: string | null; state: DocState; note?: string; needed: "now" | "on-request"; kind?: string }
export type Method = "portal" | "email" | "post" | "unknown"
export type Application = { method: Method; where: string | null; language: string; docs: AppDoc[]; steps: string[]; notes: string }

/** tenders/<id>/submission.md, written by the org agent at the end of a submit run. `notes`: what happened, what is left to do. */
export type Submission = { status: "submitted" | "stopped" | "failed"; reference: string | null; submitted_at: string | null; portal: string | null; notes: string }

export type MarketId = "eu" | "de" | "fr" | "ch" | "uk" | "us" | "ca" | "nordics"
export const MARKETS: { id: MarketId; name: string; source: string }[] = [
  { id: "eu", name: "EU", source: "TED" },
  { id: "de", name: "Germany", source: "Federal and state portals" },
  { id: "fr", name: "France", source: "BOAMP, PLACE" },
  { id: "ch", name: "Switzerland", source: "simap.ch" },
  { id: "uk", name: "United Kingdom", source: "Find a Tender, GCA" },
  { id: "us", name: "United States", source: "SAM.gov, state portals" },
  { id: "ca", name: "Canada", source: "CanadaBuys" },
  { id: "nordics", name: "Nordics", source: "FI · SE · DK · NO" },
]
