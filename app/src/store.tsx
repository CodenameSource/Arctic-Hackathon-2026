/* App state from the API: the org and its onboarding status, tenders (tender.md) and deals (deal.json). Tiny hash router. */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { api, ApiError, loggedIn } from "./api"
import { parseApplication, parseSubmission } from "./application"
import type { Application, Deal, DealFile, Stage, Submission, Tender } from "./data"
import { parseTender, uniqueTenders } from "./tenders"

export function useRoute() {
  const read = () => window.location.hash.slice(1) || "/"
  const [path, setPath] = useState(read)
  useEffect(() => {
    const on = () => { setPath(read()); window.scrollTo(0, 0) }
    window.addEventListener("hashchange", on)
    return () => window.removeEventListener("hashchange", on)
  }, [])
  return path
}

export type Section = { id: string; required: boolean; status: "missing" | "partial" | "done"; why?: string; revision?: string }
export type Onboarding = {
  /** picture: a link to the company's picture, null until one is set (the app shows the name's first letter). */
  org: { id: string; name: string; email: string; website: string | null; picture: string | null }
  complete: boolean; claimed: boolean; progress: { done: number; required: number }
  sections: Section[]; documents: { id: string; kind: string; name: string }[]; next: { call: string; say: string } | null
  whatsapp: string | null
  formChatPilot?: boolean
  chatDockRollout?: boolean
  supportedFormChat?: boolean
  tenderChatAttachments?: boolean
  /** The first search on the org agent; null until the profile is complete. */
  search: Search | null
  /** paywall: the first search found tenders and there is no paid plan. checkout: null when CREEM isn't configured. */
  billing: { status: string; paid: boolean; paywall: boolean; price: string | null; checkout: string | null; portal?: boolean; mode?: "test" | "live" | null; accessEndsAt?: string | null }
}
export type Search = {
  state: "offline" | "starting" | "running" | "done" | "failed" | "unreachable"
  run?: string; started_at?: string; ended_at?: string; found?: number; error?: string
  /** After a finished search, until a day after it started: when POST /v1/search can start the next one (one search a day). */
  again_at?: string
}
type Row = { id: string; md: string; deal: DealFile | null; files: string[] }
/** POST /v1/tenders/{id}/apply: the deal, and whether the org agent took the apply job. */
export type Applied = { deal: DealFile; run: { id: string } | null; agent: "started" | "offline" | "failed" }
/** POST /v1/tenders/{id}/submit: whether the org agent took the submit job. */
export type Started = { run: { id: string } | null; agent: "started" | "offline" | "failed" }

type Store = {
  ready: boolean; error: string | null; errorCode: string | null
  me: Onboarding | null; tenders: Tender[]; deals: Deal[]
  reload: () => Promise<Tender[] | undefined>
  paywall: boolean; setPaywall: (open: boolean) => void
  /** Before a paid action: true (and the plan dialog opens) if the org needs the plan first. */
  gate: () => boolean
  apply: (tenderId: string, contact?: string) => Promise<Applied>
  move: (dealId: string, stage: Stage) => Promise<void>
  approve: (dealId: string, file: string) => Promise<void>
  approveAll: (dealId: string) => Promise<void>
  /** A needs-you document: uploaded to the deal room (the agent sends it), or `file` undefined: the user sends it. */
  provide: (dealId: string, name: string, file?: File, kind?: string) => Promise<void>
  unprovide: (dealId: string, name: string) => Promise<void>
  submitted: (dealId: string, reference: string, at?: string) => Promise<void>
  submit: (dealId: string) => Promise<Started>
  remove: (dealId: string) => Promise<Deal | undefined>
  restore: (deal: Deal) => Promise<void>
}
const Ctx = createContext<Store | null>(null)

const dealPath = (tenderId: string) => `/v1/files/tenders/${encodeURIComponent(tenderId)}/deal.json`
/** Writes every deal.json field back, known or not; only what the app derives from other files stays out. */
const putDeal = ({ id: _id, tenderId, drafts: _d, application: _a, submission: _s, changed: _c, documentFiles: _f, ...deal }: Deal) =>
  api(dealPath(tenderId), { method: "PUT", body: JSON.stringify({ ...deal, updated_at: new Date().toISOString() }), headers: { "content-type": "application/json" } })

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Onboarding | null>(null)
  const [tenders, setTenders] = useState<Tender[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [paywall, setPaywall] = useState(() => new URLSearchParams(window.location.search).has("checkout"))

  const reload = useCallback(async () => {
    if (!loggedIn()) {
      setReady(true)
      return
    }
    try {
      const [status, { tenders: rows }] = await Promise.all([api<Onboarding>("/v1/onboarding"), api<{ tenders: Row[] }>("/v1/tenders")])
      // Deals with an application.md or submission.md: read them, and when each file changed (a draft changed after its approval needs review again).
      const live = rows.filter((r) => r.deal?.stage)
      const has = (r: Row, name: string) => r.files.includes(`tenders/${r.id}/${name}`)
      const read = <T,>(name: string, parse: (md: string) => T | null) => Promise.all(live.filter((r) => has(r, name))
        .map((r) => api<string>(`/v1/files/tenders/${encodeURIComponent(r.id)}/${name}`)
          .then((md) => [r.id, typeof md === "string" ? parse(md) : null] as const, () => [r.id, null] as const)))
      const [listing, documents, apps, subs] = await Promise.all([
        live.some((r) => has(r, "application.md")) ? api<{ files: { path: string; updated: string }[] }>("/v1/files?prefix=tenders/") : { files: [] },
        live.some((r) => r.deal?.provided?.some((d) => d.file))
          ? api<{ files: { path: string }[] }>("/v1/files?prefix=documents/") : { files: [] },
        read("application.md", parseApplication), read("submission.md", parseSubmission),
      ])
      const app = new Map<string, Application | null>(apps), sub = new Map<string, Submission | null>(subs)
      const documentFiles = documents.files.map((file) => file.path)
      setMe(status)
      const byId = new Map(rows.map((r) => [r.id, r]))
      const hasDeal = (t: Tender) => !!byId.get(t.id)?.deal?.stage
      const next = uniqueTenders(rows.map((r) => parseTender(r.id, r.md, r.files)).filter((t): t is Tender => !!t),
        (t) => (hasDeal(t) ? 1000 : 0) + (byId.get(t.id)?.files.length ?? 0), hasDeal)
      setTenders(next)
      setDeals(live.map((r) => {
        const dir = `tenders/${r.id}/`
        return {
          ...r.deal!, id: r.id, tenderId: r.id, drafts: r.files.filter((f) => f.startsWith(`${dir}drafts/`)).length,
          application: app.get(r.id) ?? null, submission: sub.get(r.id) ?? null, documentFiles,
          changed: Object.fromEntries(listing.files.filter((f) => f.path.startsWith(dir)).map((f) => [f.path.slice(dir.length), f.updated])),
        }
      }).sort((a, b) => (b.applied_at ?? "").localeCompare(a.applied_at ?? "")))
      setError(null); setErrorCode(null)
      return next
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach Crispy Tenders")
      setErrorCode(e instanceof ApiError ? e.code : null)
    } finally {
      setReady(true)
    }
  }, [])

  // The agent writes in the background: refresh on focus and every 30 s.
  useEffect(() => {
    void reload()
    const t = window.setInterval(() => document.visibilityState === "visible" && void reload(), 30_000)
    const on = () => void reload()
    window.addEventListener("focus", on)
    return () => { window.clearInterval(t); window.removeEventListener("focus", on) }
  }, [reload])

  useEffect(() => {
    const on = () => { setPaywall(true); void reload() }
    window.addEventListener("paywall", on)
    return () => window.removeEventListener("paywall", on)
  }, [reload])
  const gate = useCallback(() => { if (!me?.billing.paywall) return false; setPaywall(true); return true }, [me])

  /** Optimistic: show it now, write it, roll back with a toast if the write fails. */
  const change = useCallback(async (next: (ds: Deal[]) => Deal[], write: () => Promise<unknown>) => {
    let before: Deal[] = []
    setDeals((ds) => { before = ds; return next(ds) })
    try { await write() } catch (e) {
      setDeals(before)
      if (!(e instanceof ApiError && e.status === 402)) toast.error(e instanceof Error ? e.message : "Could not save. Try again.")
      throw e
    }
  }, [])

  /** The API writes deal.json (an existing deal stays as is) and starts the org agent's apply job; again on a deal, it only restarts the job. */
  const apply = useCallback(async (tenderId: string, contact = "") => {
    const who = contact.trim() || undefined
    const deal: Deal = deals.find((d) => d.id === tenderId)
      ?? { id: tenderId, tenderId, stage: "preparing", contact: who, applied_at: new Date().toISOString(), drafts: 0, application: null, submission: null, changed: {}, documentFiles: [] }
    let out: Applied | undefined
    await change((ds) => [deal, ...ds.filter((d) => d.id !== tenderId)],
      async () => { out = await api<Applied>(`/v1/tenders/${encodeURIComponent(tenderId)}/apply`, { json: who ? { contact: who } : {} }) })
    const res = out!
    setDeals((ds) => ds.map((d) => d.id === tenderId ? { ...d, ...res.deal, run: res.run?.id ?? res.deal.run ?? d.run } : d))
    return res
  }, [deals, change])
  const update = useCallback(async (dealId: string, patch: (d: Deal) => Partial<DealFile>) => {
    const deal = deals.find((d) => d.id === dealId)
    if (!deal) return
    const next = { ...deal, ...patch(deal) }
    await change((ds) => ds.map((d) => d.id === dealId ? next : d), () => putDeal(next))
  }, [deals, change])
  const move = useCallback((dealId: string, stage: Stage) => update(dealId, () => ({ stage })), [update])
  /** Record the version displayed in the review, independent of the browser clock. */
  const approve = useCallback((dealId: string, file: string) => update(dealId, (d) => ({
    approved: [...(d.approved ?? []).filter((a) => a.file !== file), { file, revision: d.changed[file], at: new Date().toISOString() }],
  })), [update])
  const approveAll = useCallback((dealId: string) => update(dealId, () => ({ approved_at: new Date().toISOString() })), [update])
  const provide = useCallback(async (dealId: string, name: string, file?: File, kind = "other") => {
    let path: string | undefined
    if (file) {
      const form = new FormData()
      form.set("file", file); form.set("kind", kind)
      try {
        path = (await api<{ path: string }>("/v1/documents", { body: form, headers: { "idempotency-key": crypto.randomUUID() } })).path
      } catch (e) { toast.error(e instanceof Error ? e.message : "Could not upload the file. Try again."); throw e }
    }
    await update(dealId, (d) => ({ provided: [...(d.provided ?? []).filter((x) => x.name !== name), { name, ...(path ? { file: path } : {}), at: new Date().toISOString() }] }))
    if (path) await reload()
  }, [update, reload])
  const unprovide = useCallback((dealId: string, name: string) => update(dealId, (d) => ({ provided: (d.provided ?? []).filter((x) => x.name !== name) })), [update])
  /** Submitted on the buyer's portal (or by email, post), by the company or its agent, with the receipt. */
  const submitted = useCallback((dealId: string, reference: string, at?: string) =>
    update(dealId, () => ({ stage: "submitted", submitted_at: at ?? new Date().toISOString(), reference: reference.trim() || undefined })), [update])
  /** The API starts the org agent's submit job and keeps its id in deal.json `submit_run`; mirror it so our next write keeps it. */
  const submit = useCallback(async (dealId: string) => {
    const res = await api<Started>(`/v1/tenders/${encodeURIComponent(dealId)}/submit`, { method: "POST" })
    if (res.run) setDeals((ds) => ds.map((d) => d.id === dealId ? { ...d, submit_run: res.run!.id } : d))
    return res
  }, [])
  // The agent's submission.md says submitted: record it in deal.json the way the manual confirm does, once per deal.
  const recorded = useRef(new Set<string>())
  useEffect(() => {
    for (const d of deals) {
      const s = d.submission
      if (s?.status !== "submitted" || d.submitted_at || recorded.current.has(d.id)) continue
      recorded.current.add(d.id)
      void submitted(d.id, s.reference ?? "", s.submitted_at ?? undefined).catch(() => {})
    }
  }, [deals, submitted])
  const remove = useCallback(async (dealId: string) => {
    const gone = deals.find((d) => d.id === dealId)
    if (gone) await change((ds) => ds.filter((d) => d.id !== dealId), () => api(dealPath(gone.tenderId), { method: "DELETE" }))
    return gone
  }, [deals, change])
  const restore = useCallback(async (deal: Deal) => { await change((ds) => [deal, ...ds], () => putDeal(deal)) }, [change])

  return <Ctx.Provider value={{ ready, error, errorCode, me, tenders, deals, reload, paywall, setPaywall, gate, apply, move, approve, approveAll, provide, unprovide, submitted, submit, remove, restore }}>{children}</Ctx.Provider>
}
export const useStore = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error("useStore outside StoreProvider")
  return s
}
