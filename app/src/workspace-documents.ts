import { api } from "./api"

export const WORKSPACE_FILE_MAX = 20 * 1024 * 1024
export const WORKSPACE_FILE_ACCEPT = ".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.md,.txt"

/** A first guess from the name, not from reading or verifying the document. */
export function guessWorkspaceDocumentKind(name: string) {
  const n = name.toLowerCase()
  return /iso|certif|zertifi|attest/.test(n) ? "certificate"
    : /annual|jahresab|bilan|jaarrek|financial statement/.test(n) ? "annual_report"
    : /register|extract|handelsreg|kbo|kvk|kbis/.test(n) ? "register_extract"
    : /insur|versicher|assur|verzeker/.test(n) ? "insurance"
    : /reference|referenz|référence/.test(n) ? "reference_letter"
    : "other"
}

export function uploadWorkspaceDocument(file: File, idempotencyKey: string) {
  const form = new FormData()
  form.set("file", file)
  form.set("kind", guessWorkspaceDocumentKind(file.name))
  return api<{ id: string; path: string }>("/v1/documents", {
    body: form, headers: { "idempotency-key": idempotencyKey },
  })
}

const RELEVANCE: Record<string, RegExp> = {
  insurance: /insur|assurance|haftpflicht|versicher|verzekering/i,
  register_extract: /(?:trade|commercial|business|company|professional) register|handelsregister|berufsregister|registre du commerce|kbis/i,
  reference_letter: /reference|referenz|référence/i,
  certificate: /certificat|certifi|attestation|\bISO\b|\bC5\b/i,
  annual_report: /annual (?:report|accounts)|financial statement|jahresabschluss|bilan/i,
}

export function possibleRequirement(name: string, kind: string, requirements: string[]) {
  const pattern = RELEVANCE[kind] ?? RELEVANCE[guessWorkspaceDocumentKind(name)]
  const matches = pattern ? requirements.filter((requirement) => pattern.test(requirement)) : []
  return matches.length === 1 ? matches[0] : null
}
