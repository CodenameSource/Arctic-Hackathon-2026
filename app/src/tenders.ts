/* Derived values and formatting for tenders and deals. */
import { TENDERS, TODAY, type ReqState, type Stage, type Tender } from "./data"

export const go = (to: string) => { window.location.hash = to }


export const tenderById = (id: string): Tender | undefined => TENDERS.find((t) => t.id === id)
const DAY = 86_400_000
const today = Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth(), TODAY.getUTCDate())
export const daysLeft = (t: Tender) => Math.round((Date.parse(`${t.deadline}T00:00:00Z`) - today) / DAY)
export const isClosed = (t: Tender) => daysLeft(t) < 0

export const counts = (t: Tender) => t.reqs.reduce((a, r) => ({ ...a, [r.state]: a[r.state] + 1 }), { met: 0, likely: 0, hard: 0 } as Record<ReqState, number>)

export const STATE: Record<ReqState, { label: string; color: string; glyph: string }> = {
  met: { label: "Met", color: "#34c759", glyph: "✓" }, likely: { label: "To confirm", color: "#ff9f0a", glyph: "?" }, hard: { label: "Missing", color: "#ff3b30", glyph: "!" },
}
export const STAGES: { id: Stage; name: string; color: string }[] = [
  { id: "preparing", name: "Preparing", color: "#6244f2" }, { id: "submitted", name: "Submitted", color: "#ff9f0a" },
  { id: "won", name: "Won", color: "#34c759" }, { id: "lost", name: "Lost", color: "#a1a1a1" },
]

export function status(t: Tender): { label: string; color: string } {
  if (isClosed(t)) return { label: "Closed", color: "#a1a1a1" }
  const c = counts(t)
  if (c.hard) return { label: `${c.hard} missing`, color: STATE.hard.color }
  if (c.likely) return { label: `${c.likely} to confirm`, color: STATE.likely.color }
  return { label: "All met", color: STATE.met.color }
}

const SYM = { EUR: "€", USD: "$", CHF: "CHF ", GBP: "£", DKK: "DKK " } as const
export function money(t: Pick<Tender, "value" | "currency">) {
  if (t.value == null) return "—"
  const v = t.value, s = SYM[t.currency]
  return v >= 1e9 ? `${s}${+(v / 1e9).toFixed(1)}bn` : v >= 1e6 ? `${s}${+(v / 1e6).toFixed(1)}M` : `${s}${Math.round(v / 1e3)}k`
}
export function deadline(t: Tender) {
  const d = daysLeft(t)
  if (d < 0) return `Closed ${new Date(t.deadline).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
  if (d > 365) return "Rolling"
  return d === 0 ? "Today" : d === 1 ? "Tomorrow" : `${d} days`
}
export const dateLong = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
