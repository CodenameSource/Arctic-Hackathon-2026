/* tender.md → Tender, derived values and formatting for tenders and deals. */
import { parse as yaml, parseDocument, YAMLMap, YAMLSeq } from "yaml"
import type { MarketId, Odds, Person, Req, ReqState, Stage, Tender } from "./data"

export const go = (to: string) => { window.location.hash = to }


export const list = <T,>(v: unknown): T[] => Array.isArray(v) ? v.filter((x) => x != null) : []
export const text = (v: unknown) => v == null ? undefined : String(v)
/** A list item meant as text. `- Upload in this order: a, b` reads as a one-key mapping in YAML: put it back together. */
export const line = (v: unknown): string => {
  if (v && typeof v === "object" && !Array.isArray(v)) return Object.entries(v).map(([k, x]) => x == null ? k : `${k}: ${line(x)}`).join("; ")
  return String(v)
}

/** The YAML front matter of a file the agent writes, and the markdown after it. f: null without valid front matter. */
export function frontMatter(md: string): { f: Record<string, any> | null; body: string } {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---[^\n]*\n?/)
  if (!m) return { f: null, body: md }
  for (const src of [m[1], quoteColons(m[1])]) {
    try {
      const f = yaml(src)
      return { f: f && typeof f === "object" ? f : null, body: md.slice(m[0].length) }
    } catch { /* agents sometimes leave "a: b" values unquoted: try once more with them quoted */ }
  }
  return { f: null, body: md }
}

/** `note: Eligibility line: PQ number` → `note: "Eligibility line: PQ number"`, for plain values that hold ": ". */
function quoteColons(src: string): string {
  return src.replace(/^(\s*(?:- )?[\w-]+: )(?!["'[{|>&*!])(.*: .*)$/gm, (_, key: string, v: string) => key + JSON.stringify(v.trim()))
}

const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null

/** The `odds` block; a partial one keeps what it has, an empty or missing one is undefined. */
function odds(o: any): Odds | undefined {
  if (!o || typeof o !== "object" || Array.isArray(o)) return undefined
  const awards = num(o.awards)
  const r: Odds = { basis: typeof o.basis === "string" ? o.basis.trim() : "",
    awards: awards != null && Number.isInteger(awards) && awards >= 0 ? awards : null,
    bidders: num(o.bidders), smeWins: num(o.smeWins), incumbent: text(o.incumbent) ?? null,
    notes: list<unknown>(o.notes).map(line), file: typeof o.file === "string" && /^buyers\/[^/]+\.md$/.test(o.file) ? o.file : undefined }
  if (!r.basis && [r.awards, r.bidders, r.smeWins, r.incumbent].every((x) => x == null) && !r.notes!.length && !r.file) return undefined
  r.basis ||= r.awards ? `${r.awards} past award${r.awards === 1 ? "" : "s"} of this buyer` : "Buyer award history"
  return r
}

/** Older agent turns put the reference in the note, sometimes as a Markdown link. */
const draftMention = /(?<![\w/\\.-])(\[[^\]\n]*\]\()?`?((?:tenders\/[\w-]+\/)?drafts\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.md)(?![\w/\\-]|\.\w)`?(\))?/gi

function parseRequirement(id: string, r: Req, files: readonly string[]): Req {
  const dir = `tenders/${id}/`
  const note = text(r.note) ?? ""
  const mentions = new Set(Array.from(note.matchAll(draftMention), ([, , path]) => path.startsWith("drafts/") ? dir + path : path))
  const reference = typeof r.draft === "string" ? r.draft : mentions.size === 1 ? [...mentions][0] : undefined
  const relative = reference?.startsWith(dir) ? reference.slice(dir.length) : reference
  const draft = relative?.startsWith("drafts/") && /\.md$/i.test(relative) && !relative.includes("\\")
    && relative.split("/").every((part) => part && !part.startsWith(".")) && files.includes(dir + relative)
    ? dir + relative : undefined
  const displayNote = note.replace(draftMention, (_, link, _path, closingParen) => `the draft${link ? "" : closingParen ?? ""}`)
    .replace(/(^|[.!?]\s+)Draft (?:(?:saved|written|prepared) )?(?:in|to|at) the draft(?:\.\s*|$)/gi, "$1")
  return {
    ...r,
    name: String(r.name),
    note: displayNote.trim(),
    state: (r.state in STATE ? r.state : "unknown") as ReqState,
    draft,
    doc: typeof r.doc === "boolean" ? r.doc : undefined,
    file: typeof r.file === "string" && r.file.startsWith("documents/") ? r.file : undefined,
  }
}

/** tender.md with one requirement met by an uploaded document; the rest of the file as it was. null: no such requirement. */
export function markMet(md: string, name: string, note: string, file: string): string | null {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---[^\n]*\n?/)
  if (!m) return null
  for (const src of [m[1], quoteColons(m[1])]) {
    const doc = parseDocument(src)
    if (doc.errors.length) continue
    const reqs = doc.get("reqs")
    const req = reqs instanceof YAMLSeq ? reqs.items.find((r) => r instanceof YAMLMap && String(r.get("name")) === name) : undefined
    if (!(req instanceof YAMLMap)) return null
    // new nodes, so a comment written next to the old value goes with it
    for (const [k, v] of [["state", "met"], ["note", note], ["file", file]]) req.set(k, doc.createNode(v))
    return `---\n${doc.toString()}---\n${md.slice(m[0].length)}`
  }
  return null
}

export function chanceBasis(t: Tender): string {
  return t.odds?.awards ? t.odds.basis : "No documented buyer awards"
}

/** The agent's front matter (agent/prompts.ts), with defaults for anything it left out. A file without front matter yet: null. */
export function parseTender(id: string, md: string, files: readonly string[] = []): Tender | null {
  const { f } = frontMatter(md)
  if (!f || !f.title) return null
  const evidence = odds(f.odds)
  const chance = typeof f.chance === "string" && f.chance.trim() ? Number(f.chance) : num(f.chance)
  return {
    id, title: String(f.title), titleOriginal: text(f.titleOriginal), buyer: text(f.buyer) ?? "Buyer unknown", country: text(f.country) ?? "",
    market: (text(f.market) ?? "eu") as MarketId, type: text(f.type) ?? "Services",
    value: typeof f.value === "number" ? f.value : null, currency: /^[A-Z]{3}$/.test(f.currency) ? f.currency : "EUR", valueNote: text(f.valueNote),
    deadline: f.deadline instanceof Date ? f.deadline.toISOString().slice(0, 10) : String(f.deadline ?? ""), deadlineNote: text(f.deadlineNote),
    fit: Number(f.fit) || 0, effort: text(f.effort) ?? "—",
    chance: evidence?.awards && chance != null && chance >= 0 && chance <= 100 ? chance : null,
    odds: evidence,
    source: { name: text(f.source?.name) ?? "Notice", url: text(f.source?.url) ?? "" },
    why: list<unknown>(f.why).map(line),
    reqs: list<Req>(f.reqs).map((r) => parseRequirement(id, r, files)),
    people: list<Person>(f.people), found: text(f.found),
  }
}

/** Keys that identify a notice across sources (URL without locale, TED-style notice number). Mirrors agent/tools.ts. */
export function noticeKeys(source: { name?: string; url?: string }): string[] {
  const url = source.url?.trim() ?? ""
  const keys = new Set<string>()
  try {
    const u = new URL(url)
    const path = u.pathname.replace(/^\/[a-z]{2}(?=\/)/i, "").replace(/\/+$/, "")
    keys.add(`url:${u.hostname.replace(/^www\./, "")}${path}${u.search}`.toLowerCase())
  } catch { /* no usable URL */ }
  for (const m of `${source.name ?? ""} ${url}`.matchAll(/(?<!\d)(\d{5,8})-(20\d{2})(?!\d)/g)) keys.add(`notice:${Number(m[1])}-${m[2]}`)
  return [...keys]
}

/**
 * One tender per notice, in the original order. Of tenders sharing a notice key, the highest ranked stays;
 * a tender with a deal always stays, so a bid in progress never disappears.
 */
export function uniqueTenders(tenders: readonly Tender[], rank: (t: Tender) => number, hasDeal: (t: Tender) => boolean): Tender[] {
  const seen = new Set<string>(), keep = new Set<string>()
  for (const t of [...tenders].sort((a, b) => rank(b) - rank(a))) {
    const keys = noticeKeys(t.source)
    if (!hasDeal(t) && keys.some((k) => seen.has(k))) continue
    keys.forEach((k) => seen.add(k))
    keep.add(t.id)
  }
  return tenders.filter((t) => keep.has(t.id))
}

const DAY = 86_400_000
const today = () => { const n = new Date(); return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()) }
export const daysLeft = (t: Tender) => Math.round((Date.parse(`${t.deadline}T00:00:00Z`) - today()) / DAY)
export const isClosed = (t: Tender) => daysLeft(t) < 0

export const counts = (t: Tender) => t.reqs.reduce((a, r) => ({ ...a, [r.state]: a[r.state] + 1 }), { met: 0, likely: 0, hard: 0, unknown: 0 } as Record<ReqState, number>)

export const STATE: Record<ReqState, { label: string; color: string; glyph: string }> = {
  met: { label: "Met", color: "#000114", glyph: "✓" }, likely: { label: "To confirm", color: "#d7d8db", glyph: "?" }, hard: { label: "Missing", color: "#f25410", glyph: "!" },
  unknown: { label: "Unknown", color: "#a1a1a1", glyph: "–" },
}
export const STAGES: { id: Stage; name: string; color: string }[] = [
  { id: "preparing", name: "Preparing", color: "#000114" }, { id: "submitted", name: "Submitted", color: "#4d4d4d" },
  { id: "won", name: "Won", color: "#000114" }, { id: "lost", name: "Lost", color: "#a1a1a1" },
]

export function status(t: Tender): { label: string; color: string } {
  if (isClosed(t)) return { label: "Closed", color: "#a1a1a1" }
  const c = counts(t)
  if (c.hard) return { label: `${c.hard} missing`, color: STATE.hard.color }
  if (c.likely || c.unknown) return { label: `${c.likely + c.unknown} to confirm`, color: STATE.likely.color }
  return { label: "All met", color: STATE.met.color }
}

// Any other ISO code renders as its code, e.g. "SEK 2.4M".
const SYM: Record<string, string> = { EUR: "€", USD: "$", GBP: "£" }
export function money(t: Pick<Tender, "value" | "currency">) {
  if (t.value == null) return "—"
  const v = t.value, s = SYM[t.currency] ?? `${t.currency} `
  return v >= 1e9 ? `${s}${+(v / 1e9).toFixed(1)}bn` : v >= 1e6 ? `${s}${+(v / 1e6).toFixed(1)}M` : `${s}${Math.round(v / 1e3)}k`
}
export function deadline(t: Tender) {
  const d = daysLeft(t)
  if (Number.isNaN(d)) return "—"
  if (d < 0) return `Closed ${new Date(t.deadline).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
  if (d > 365) return "Rolling"
  return d === 0 ? "Today" : d === 1 ? "Tomorrow" : `${d} days`
}
export const dateLong = (iso: string) => Number.isNaN(Date.parse(iso)) ? "date unknown" : new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
