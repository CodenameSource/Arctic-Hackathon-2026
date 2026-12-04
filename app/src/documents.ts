/* Company documents: what the API takes, a first guess at each file's kind, and the upload. */
import { api } from "./api"
import type { Req } from "./data"

export const MAX_FILE = 20 * 1024 * 1024
export const ACCEPT = ".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.md,.txt"

/** A first guess from the file name; the user can change it from the document's menu. */
export function guessKind(name: string) {
  const n = name.toLowerCase()
  return /iso|certif|zertifi|attest/.test(n) ? "certificate"
    : /annual|jahresab|bilan|jaarrek|financial statement/.test(n) ? "annual_report"
    : /register|extract|handelsreg|kbo|kvk|kbis/.test(n) ? "register_extract"
    : /insur|versicher|assur|verzeker/.test(n) ? "insurance"
    : /reference|referenz|référence/.test(n) ? "reference_letter"
    : "other"
}

export async function uploadDocument(file: File, folder = "") {
  const form = new FormData()
  form.set("file", file); form.set("kind", guessKind(file.name)); form.set("folder", folder)
  return api<{ id: string; path: string }>("/v1/documents", { body: form, headers: { "idempotency-key": crypto.randomUUID() } })
}

// Tenders written before the agent marked document requirements: names that ask for a paper the company holds.
const DOCUMENT_NAME = /certif|zertifi|\biso\s?\d|attest|insurance|versicherung|assurance|register extract|extract from|kbis|handelsregister|annual (report|accounts)|financial statements|balance sheet|reference letter|letter of reference|licen[cs]e\b|tax clearance/i

/** A requirement met by a document the company already holds: one it can upload. */
export const isDocumentReq = (r: Req) => r.doc ?? DOCUMENT_NAME.test(r.name)
