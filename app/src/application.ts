/* application.md → Application, and where each document stands in the review (deal.json `approved`). submission.md → Submission. */
import type { AppDoc, Application, Deal, Method, Submission } from "./data"
import { frontMatter, line, list, text } from "./tenders"

const METHODS: Method[] = ["portal", "email", "post", "unknown"]

/** The front matter the org agent's apply job writes, with defaults. Without front matter yet: null. */
export function parseApplication(md: string): Application | null {
  const { f, body } = frontMatter(md)
  if (!f) return null
  return {
    method: METHODS.includes(f.method) ? f.method : "unknown", where: text(f.where) ?? null, language: text(f.language) ?? "",
    docs: list<Record<string, unknown>>(f.docs).map((d): AppDoc => {
      const file = text(d.file)?.replace(/^\.?\//, "") || null
      return { name: text(d.name) ?? file ?? "Document", file, state: d.state === "drafted" && file ? "drafted" : "needs-you", note: text(d.note) }
    }),
    steps: list<unknown>(f.steps).map(line),
    notes: body.replace(/^\s*## Notes\s*\n/, "").trim(),
  }
}

const OUTCOMES: Submission["status"][] = ["submitted", "stopped", "failed"]
const time = (v: unknown) => v instanceof Date ? v.toISOString() : text(v) ?? null

/** The end of the agent's submit run. Without front matter or a known status yet: null. */
export function parseSubmission(md: string): Submission | null {
  const { f, body } = frontMatter(md)
  if (!f || !OUTCOMES.includes(f.status)) return null
  return { status: f.status, reference: text(f.reference) ?? null, submitted_at: time(f.submitted_at), portal: text(f.portal) ?? null, notes: body.trim() }
}

export type Review = "drafted" | "changed" | "approved" | "needs-you"
export const REVIEW: Record<Review, { label: string; color: string }> = {
  drafted: { label: "To review", color: "#2f0ac2" }, changed: { label: "Changed", color: "#2f0ac2" },
  approved: { label: "Approved", color: "#34c759" }, "needs-you": { label: "Needs you", color: "#ff9f0a" },
}

/** A draft the user approved and that changed after that needs review again. */
export function review(d: Deal, doc: AppDoc): Review {
  if (doc.state !== "drafted" || !doc.file) return "needs-you"
  const ok = d.approved?.find((a) => a.file === doc.file)
  if (!ok) return "drafted"
  return Date.parse(d.changed[doc.file] ?? "") > Date.parse(ok.at) ? "changed" : "approved"
}

export function progress(d: Deal) {
  const docs = d.application?.docs ?? []
  const drafts = docs.filter((x) => x.state === "drafted")
  const approved = drafts.filter((x) => review(d, x) === "approved").length
  return { approved, drafts: drafts.length, needs: docs.length - drafts.length, all: drafts.length > 0 && approved === drafts.length }
}

/** Every draft approved, and the whole application too. */
export const isApproved = (d: Deal) => !!d.approved_at && progress(d).all

export const METHOD: Record<Method, string> = { portal: "Buyer's portal", email: "Email", post: "Post", unknown: "Not known yet" }
export function language(code: string) {
  try { return code ? new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code : "Not known yet" } catch { return code }
}
export const appPath = (tenderId: string) => `/tenders/${tenderId}/application`
