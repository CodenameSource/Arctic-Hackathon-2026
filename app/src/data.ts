/* Types for what the agent writes (agent/prompts.ts: tenders/<id>/tender.md) and the app's deal.json, plus the markets we watch. */
export type ReqState = "met" | "likely" | "hard" | "unknown"
export type Req = { name: string; state: ReqState; note: string; effort?: string; action?: { label: string; auto: boolean } }
export type Person = { role: string; org: string; how: string }
/** What chance rests on: the buyer's past awards (null: not found). `file` is the buyer's history, buyers/<slug>.md. */
export type Odds = { basis: string; awards?: number | null; bidders?: number | null; smeWins?: number | null; incumbent?: string | null; notes?: string[]; file?: string }
export type Tender = {
  id: string; title: string; buyer: string; country: string; market: MarketId; type: string
  value: number | null; currency: string /* ISO 4217, as in the notice */; valueNote?: string
  deadline: string; deadlineNote?: string; fit: number; chance: number; odds?: Odds; effort: string
  source: { name: string; url: string }; why: string[]; reqs: Req[]; people?: Person[]; found?: string
}
export type Stage = "preparing" | "submitted" | "won" | "lost"
/** tenders/<id>/deal.json; one per tender, so the deal id is the tender id. */
export type Deal = { id: string; tenderId: string; stage: Stage; note?: string; contact?: string; applied_at?: string; drafts: number }

export type MarketId = "eu" | "de" | "ch" | "uk" | "us" | "ca" | "nordics"
export const MARKETS: { id: MarketId; name: string; source: string }[] = [
  { id: "eu", name: "EU", source: "TED" },
  { id: "de", name: "Germany", source: "Federal and state portals" },
  { id: "ch", name: "Switzerland", source: "simap.ch" },
  { id: "uk", name: "United Kingdom", source: "Find a Tender, GCA" },
  { id: "us", name: "United States", source: "SAM.gov, state portals" },
  { id: "ca", name: "Canada", source: "CanadaBuys" },
  { id: "nordics", name: "Nordics", source: "FI · SE · DK · NO" },
]
