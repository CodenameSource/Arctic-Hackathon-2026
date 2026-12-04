import { lazy, Suspense, useEffect, useSyncExternalStore } from "react"
import { ArrowLeft, ArrowUpRight, ChevronDown } from "lucide-react"
import { api } from "../api"
import { Button } from "@/components/ui/button"
import type { Tender } from "../data"
import type { BuyerDocuments } from "../../../agent/buyer-documents"
import "./buyer-documents.css"

type State = { status: "loading" } | { status: "error" } | { status: "ready"; record: BuyerDocuments }
type Entry = { started: boolean; state: State; listeners: Set<() => void> }
const waiting: State = { status: "loading" }
const entries = new Map<string, Entry>()

export function useBuyerDocuments(tender: Tender | undefined, orgId: string | undefined) {
  const key = orgId && tender ? JSON.stringify([orgId, tender.id, tender.source?.url]) : null
  const path = `/v1/tenders/${encodeURIComponent(tender?.id ?? "")}/buyer-documents`
  function entry(): Entry | undefined {
    if (!key) return
    let current = entries.get(key)
    if (!current) {
      current = { started: false, state: waiting, listeners: new Set() }
      entries.set(key, current)
    }
    return current
  }
  function load(current: Entry) {
    current.started = true
    const set = (state: State) => {
      current.state = state
      current.listeners.forEach((notify) => notify())
    }
    void api<BuyerDocuments>(path).then((record) => set({ status: "ready", record }), () => set({ status: "error" }))
  }
  useEffect(() => {
    if (!key) return
    const current = entry()!
    if (!current.started) load(current)
    // Keep active requests and active subscribers; cap historical entries for long-lived tabs.
    if (entries.size > 256) {
      for (const [id, value] of entries) {
        if (id !== key && value.state.status !== "loading" && !value.listeners.size) entries.delete(id)
        if (entries.size <= 256) break
      }
    }
    // A tender from a different workspace or with a different source gets a separate entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const state = useSyncExternalStore(
    (listener) => {
      const current = entry()
      current?.listeners.add(listener)
      return () => current?.listeners.delete(listener)
    },
    () => (key ? entries.get(key)?.state : undefined) ?? waiting,
  )
  const retry = () => {
    const current = key ? entries.get(key) : undefined
    if (!current || current.state.status !== "error") return
    current.state = { status: "loading" }
    current.listeners.forEach((notify) => notify())
    load(current)
  }
  return { state, retry }
}

const BuyerPdfReview = lazy(()=>import("./BuyerPdfReview"))

// Use exact document-title wording (or a known document-kind abbreviation).
// Multiple matches must stay in the document list so we never guess.
export function matchingBuyerForm(requirement: string, documents: BuyerDocuments["documents"]) {
  const clean = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
  const name = clean(requirement)
  if (name.length < 8 || name.split(" ").length < 2) return
  const matches = documents.filter(file => {
    if (!file.originalId) return false
    const title = " " + clean(file.title) + " "
    return title.includes(" " + name + " ") ||
      (name === "selection questionnaire" && / sq (?:and|dpsq|v\d|pdf)/.test(title))
  })
  if (matches.length === 1) return matches[0]
}

function BuyerFileAction({ file, tenderId, compact = false }: { file: BuyerDocuments["documents"][number]; tenderId: string; compact?: boolean }) {
  if(file.originalId) return <a className="td-btn is-outline"
    href={`#/tenders/${encodeURIComponent(tenderId)}/official-form?original=${file.originalId}`}
    aria-label={`Review original: ${file.title}`}>Review document</a>
  return <a className={compact ? "td-btn is-outline" : undefined} href={file.url} target="_blank" rel="noopener noreferrer" aria-label={compact ? `Open original: ${file.title}` : undefined}>
    {compact ? "Open original" : file.title} <ArrowUpRight size={compact ? 13 : 15} aria-hidden />
  </a>
}

export default function BuyerDocumentsPage({ tender, orgId, originalId }: { tender: Tender; orgId: string | undefined; originalId?: string }) {
  const { state, retry } = useBuyerDocuments(tender, orgId)
  if(originalId && /^[a-f0-9]{32}$/.test(originalId)) return <Suspense fallback={<p role="status">Opening the original…</p>}>
    <BuyerPdfReview key={`${orgId}/${tender.id}/${originalId}`} tender={tender.id} originalId={originalId} buyer={tender.buyer} />
  </Suspense>
  const record = state.status === "ready" ? state.record : undefined
  const notice = record?.notice ?? (/^https:\/\//i.test(tender.source?.url ?? "") ? tender.source?.url : undefined)
  const message = record?.status === "missing" ? "No public notice available."
    : record?.status === "unavailable" ? "Couldn’t read the buyer’s documents."
    : record?.status === "limited" ? "Some buyer pages couldn’t be checked."
    : record?.status === "none" ? "No document links found."
    : null
  const files = record?.documents ?? []
  const portals = record?.portals ?? []
  return <section className="bd-list" aria-labelledby="buyer-documents-heading">
    <header className="bd-header">
      <div>
        <a className="td-btn is-outline is-small" href={`#/tenders/${tender.id}`}><ArrowLeft size={16} aria-hidden /> Back to tender</a>
        <h1 id="buyer-documents-heading">Buyer documents</h1>
      </div>
      {notice && <a className="bm-link bm-quiet" href={notice} target="_blank" rel="noopener noreferrer">Open notice <ArrowUpRight size={14} aria-hidden /></a>}
    </header>
    {state.status === "loading" && <p className="bm-empty" role="status">Checking buyer documents…</p>}
    {state.status === "error" && <p className="bm-empty" role="alert">Couldn’t load buyer documents.</p>}
    {message && <p className="bm-empty" role="status">{message}</p>}
    {state.status === "error" && <Button className="bm-link bm-quiet" onClick={retry}>Retry</Button>}
    {!!files.length && <ul aria-label="Linked buyer documents">
      {files.map((file) => <li key={file.originalId ?? file.url}>{file.originalId && <span>{file.title}</span>}<BuyerFileAction file={file} tenderId={tender.id} /></li>)}
    </ul>}
    {!!portals.length && <ul aria-label="Buyer document portals">
      {portals.map((portal) => <li key={portal.url}><a href={portal.url} target="_blank" rel="noopener noreferrer">{portal.title} <ArrowUpRight size={15} aria-hidden /></a><small>Buyer portal</small></li>)}
    </ul>}
  </section>
}

const previewLimit = 3

function originalType(title: string, url: string) {
  const match = (text: string) => text.match(/\b(PDF|DOCX?|XLSX?|OD[STF]|RTF|ZIP)\b/i)?.[1]?.toUpperCase()
  return match(title) ?? match(new URL(url).pathname.split("/").at(-1) ?? "") ?? "FILE"
}

export function BuyerDocumentsRequirements({ tender, orgId, allHref }: { tender: Tender; orgId: string | undefined; allHref: string }) {
  const { state, retry } = useBuyerDocuments(tender, orgId)
  const record = state.status === "ready" ? state.record : undefined
  const files = record?.documents ?? []
  const supplier = record?.portals.find((link) => link.supplier)
  const portal = record?.portals.find((link) => !link.supplier)
  const notice = record?.notice ?? (/^https:\/\//i.test(tender.source?.url ?? "") ? tender.source?.url : undefined)
  const message = state.status === "loading" ? "Checking buyer documents…"
    : state.status === "error" ? "Couldn’t load buyer documents."
    : record?.status === "missing" ? "No public notice available."
    : record?.status === "unavailable" ? "Couldn’t read buyer documents."
    : !files.length ? "No document links found."
    : record?.status === "limited" ? "Some buyer pages couldn’t be checked."
    : null
  return <details key={tender.id} className="bd-requirements">
    <summary>Buyer documents<ChevronDown size={16} aria-hidden /></summary>
    {files.length > previewLimit && <div className="bd-requirements-more"><a className="bm-link bm-quiet" href={allHref}>Show all {files.length}</a></div>}
    {!!files.length && <ul aria-label="Original buyer documents">
      {files.slice(0, previewLimit).map((file) => <li key={file.originalId ?? file.url}>
        <span className="bd-file-type">{originalType(file.title, file.url)}</span>
        <span className="bd-file-title">{file.title}</span>
        <BuyerFileAction file={file} tenderId={tender.id} compact />
      </li>)}
    </ul>}
    {(message || supplier) && <div className="bd-requirements-status">
      {message && <p role={state.status === "error" ? "alert" : "status"}>{message}</p>}
      {supplier && <a className="bm-link bm-quiet" href={supplier.url} target="_blank" rel="noopener noreferrer">{supplier.title} <ArrowUpRight size={13} aria-hidden /></a>}
      {state.status === "error" && <Button className="bm-link bm-quiet" onClick={retry}>Retry</Button>}
      {state.status !== "loading" && portal && <a className="bm-link bm-quiet" href={portal.url} target="_blank" rel="noopener noreferrer">Open document portal <ArrowUpRight size={13} aria-hidden /></a>}
      {state.status !== "loading" && notice && <a className="bm-link bm-quiet" href={notice} target="_blank" rel="noopener noreferrer">Open notice <ArrowUpRight size={13} aria-hidden /></a>}
    </div>}
  </details>
}
