/* application.md → Application, and where each document stands in the review (deal.json `approved`). submission.md → Submission. */
import type { AppDoc, Application, Deal, Method, Submission } from "./data"
import { frontMatter, line, list, text } from "./tenders"

const METHODS: Method[] = ["portal", "email", "post", "unknown"]
/** POST /v1/documents kinds. */
export const KINDS = ["certificate", "annual_report", "register_extract", "insurance", "reference_letter", "other"]

/** A note as people read it: documents/<id>/name.pdf → name.pdf, a bare documents/ folder → your documents. */
const plain = (note?: string) => note
  ?.replace(/(?:\.\/)?documents\/[0-9a-f-]{8,}\/([^\s/;,)]+)/gi, "$1")
  .replace(/(?:\.\/)?documents\/(?:[0-9a-f-]{8,}\/?)?/gi, "your documents")

/** The front matter the org agent's apply job writes, with defaults. Without front matter yet: null. */
export function parseApplication(md: string): Application | null {
  const { f, body } = frontMatter(md)
  if (!f) return null
  return {
    method: METHODS.includes(f.method) ? f.method : "unknown", where: text(f.where) ?? null, language: text(f.language) ?? "",
    docs: list<Record<string, unknown>>(f.docs).map((d): AppDoc => {
      const file = text(d.file)?.replace(/^\.?\//, "") || null
      const state = d.state === "drafted" && file ? "drafted" : "needs-you"
      return { name: text(d.name) ?? file ?? "Document", file, state, note: plain(text(d.note)), needed: d.needed === "on-request" ? "on-request" : "now", kind: KINDS.includes(text(d.kind) ?? "") ? text(d.kind) : undefined }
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

export type Review = "drafted" | "changed" | "missing" | "reapprove" | "approved" | "needs-you" | "later" | "provided" | "yours"
export const REVIEW: Record<Review, { label: string; color: string }> = {
  drafted: { label: "To review", color: "#f25410" }, changed: { label: "Changed", color: "#f25410" },
  missing: { label: "Draft missing", color: "#f25410" }, reapprove: { label: "Review again for agent", color: "#f25410" },
  approved: { label: "Approved", color: "#000114" }, "needs-you": { label: "Needs you", color: "#f25410" },
  later: { label: "If asked", color: "#a1a1a1" }, provided: { label: "Uploaded", color: "#000114" }, yours: { label: "You send it", color: "#000114" },
}

/** A draft the user approved and that changed after that needs review again. A needs-you doc: uploaded, sent by the user, only if the buyer asks, or still open. */
export function review(d: Deal, doc: AppDoc): Review {
  if (doc.state !== "drafted" || !doc.file) {
    const p = d.provided?.find((x) => x.name === doc.name)
    if (p?.file && d.documentFiles.includes(p.file)) return "provided"
    if (p && !p.file) return "yours"
    return doc.needed === "on-request" ? "later" : "needs-you"
  }
  const revision = d.changed[doc.file]
  if (!revision) return "missing"
  const ok = d.approved?.find((a) => a.file === doc.file)
  if (!ok) return "drafted"
  if (ok.revision) return revision === ok.revision ? "approved" : "changed"
  if (!(Date.parse(revision) <= Date.parse(ok.at))) return "changed"
  return d.application?.method === "portal" ? "reapprove" : "approved"
}

/** `open`: documents only the company can provide that the bid needs and nobody dealt with yet. */
export function progress(d: Deal) {
  const docs = d.application?.docs ?? []
  const drafts = docs.filter((x) => x.state === "drafted")
  const approved = drafts.filter((x) => ["approved", "reapprove"].includes(review(d, x))).length
  const open = docs.filter((x) => review(d, x) === "needs-you").length
  return { approved, drafts: drafts.length, open, all: !!d.application && approved === drafts.length }
}

/** Every draft approved, and the whole application too. */
export const isApproved = (d: Deal) => !!d.approved_at && progress(d).all

export function agentBlockReason(d: Deal): string | undefined {
  const docs = d.application?.docs ?? []
  const required = docs.filter((doc) => review(d, doc) === "needs-you").map((doc) => doc.name)
  if (required.length) return `Upload required documents for the agent: ${required.join(", ")}.`
  const manual = docs.filter((doc) => doc.needed === "now" && review(d, doc) === "yours").map((doc) => doc.name)
  if (manual.length) return `You chose to send these yourself: ${manual.join(", ")}. Upload them if you want the agent to submit.`
  if (docs.some((doc) => review(d, doc) === "reapprove")) return "Review and approve the current drafts for the agent."
  if (!isApproved(d)) return "Review and approve the application before the agent can submit."
  if (!d.application?.where || !/^https?:\/\//i.test(d.application.where))
    return "The application is missing a portal address for the agent."
}

export const METHOD: Record<Method, string> = { portal: "Buyer's portal", email: "Email", post: "Post", unknown: "Not known yet" }
export function language(code: string) {
  try { return code ? new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code : "Not known yet" } catch { return code }
}
export const appPath = (tenderId: string) => `/tenders/${tenderId}/application`
