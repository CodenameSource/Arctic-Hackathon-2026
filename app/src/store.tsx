/* App state from the API: the org and its onboarding status, tenders (tender.md) and deals (deal.json). Tiny hash router. */
import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { toast } from "sonner"
import { api, ApiError, loggedIn } from "./api"
import { parseApplication } from "./application"
import type { Application, Deal, DealFile, Stage, Tender } from "./data"
import { parseTender } from "./tenders"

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
  org: { id: string; name: string; email: string; website: string | null }
  complete: boolean; claimed: boolean; progress: { done: number; required: number }
  sections: Section[]; documents: { id: string; kind: string; name: string }[]; next: { call: string; say: string } | null
  whatsapp: string | null
  /** paywall: the first search found tenders and there is no paid plan. checkout: null when CREEM isn't configured. */
  billing: { status: string; paid: boolean; paywall: boolean; price: string | null; checkout: string | null }
}
type Row = { id: string; md: string; deal: DealFile | null; files: string[] }
/** POST /v1/tenders/{id}/apply: the deal, and whether the org agent took the apply job. */
export type Applied = { deal: DealFile; run: { id: string } | null; agent: "started" | "offline" | "failed" }

type Store = {
  ready: boolean; error: string | null
  me: Onboarding | null; tenders: Tender[]; deals: Deal[]
  reload: () => Promise<void>
  paywall: boolean; setPaywall: (open: boolean) => void
  /** Before a paid action: true (and the plan dialog opens) if the org needs the plan first. */
  gate: () => boolean
  apply: (tenderId: string, contact?: string) => Promise<Applied>
  move: (dealId: string, stage: Stage) => Promise<void>
  approve: (dealId: string, file: string) => Promise<void>
  approveAll: (dealId: string) => Promise<void>
  submitted: (dealId: string, reference: string) => Promise<void>
  remove: (dealId: string) => Promise<Deal | undefined>
  restore: (deal: Deal) => Promise<void>
}
const Ctx = createContext<Store | null>(null)

const dealPath = (tenderId: string) => `/v1/files/tenders/${encodeURIComponent(tenderId)}/deal.json`
/** Writes every deal.json field back, known or not; only what the app derives from other files stays out. */
const putDeal = ({ id: _id, tenderId, drafts: _d, application: _a, changed: _c, ...deal }: Deal) =>
  api(dealPath(tenderId), { method: "PUT", body: JSON.stringify({ ...deal, updated_at: new Date().toISOString() }), headers: { "content-type": "application/json" } })

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Onboarding | null>(null)
  const [tenders, setTenders] = useState<Tender[]>([])
  const [deals, setDeals] = useState<Deal[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [paywall, setPaywall] = useState(() => new URLSearchParams(window.location.search).has("checkout"))

  const reload = useCallback(async () => {
    if (!loggedIn()) return setReady(true)
    try {
      const [status, { tenders: rows }] = await Promise.all([api<Onboarding>("/v1/onboarding"), api<{ tenders: Row[] }>("/v1/tenders")])
      // Deals with an application.md: read it, and when each file changed (a draft changed after its approval needs review again).
      const live = rows.filter((r) => r.deal?.stage)
      const withApp = live.filter((r) => r.files.includes(`tenders/${r.id}/application.md`))
      const [listing, apps] = await Promise.all([
        withApp.length ? api<{ files: { path: string; updated: string }[] }>("/v1/files?prefix=tenders/") : { files: [] },
        Promise.all(withApp.map((r) => api<string>(`/v1/files/tenders/${encodeURIComponent(r.id)}/application.md`)
          .then((md) => [r.id, typeof md === "string" ? parseApplication(md) : null] as const, () => [r.id, null] as const))),
      ])
      const app = new Map<string, Application | null>(apps)
      setMe(status)
      setTenders(rows.map((r) => parseTender(r.id, r.md)).filter((t): t is Tender => !!t))
      setDeals(live.map((r) => {
        const dir = `tenders/${r.id}/`
        return {
          ...r.deal!, id: r.id, tenderId: r.id, drafts: r.files.filter((f) => f.startsWith(`${dir}drafts/`)).length,
          application: app.get(r.id) ?? null,
          changed: Object.fromEntries(listing.files.filter((f) => f.path.startsWith(dir)).map((f) => [f.path.slice(dir.length), f.updated])),
        }
      }).sort((a, b) => (b.applied_at ?? "").localeCompare(a.applied_at ?? "")))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach Crispy Tenders")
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
      ?? { id: tenderId, tenderId, stage: "preparing", contact: who, applied_at: new Date().toISOString(), drafts: 0, application: null, changed: {} }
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
  /** Never before the file's own time, so a client clock behind the server's doesn't make the draft look changed. */
  const approve = useCallback((dealId: string, file: string) => update(dealId, (d) => ({
    approved: [...(d.approved ?? []).filter((a) => a.file !== file), { file, at: new Date(Math.max(Date.now(), Date.parse(d.changed[file] ?? "") + 1 || 0)).toISOString() }],
  })), [update])
  const approveAll = useCallback((dealId: string) => update(dealId, () => ({ approved_at: new Date().toISOString() })), [update])
  /** The company submitted on the buyer's portal (or by email, post) and has the receipt. */
  const submitted = useCallback((dealId: string, reference: string) =>
    update(dealId, () => ({ stage: "submitted", submitted_at: new Date().toISOString(), reference: reference.trim() })), [update])
  const remove = useCallback(async (dealId: string) => {
    const gone = deals.find((d) => d.id === dealId)
    if (gone) await change((ds) => ds.filter((d) => d.id !== dealId), () => api(dealPath(gone.tenderId), { method: "DELETE" }))
    return gone
  }, [deals, change])
  const restore = useCallback(async (deal: Deal) => { await change((ds) => [deal, ...ds], () => putDeal(deal)) }, [change])

  return <Ctx.Provider value={{ ready, error, me, tenders, deals, reload, paywall, setPaywall, gate, apply, move, approve, approveAll, submitted, remove, restore }}>{children}</Ctx.Provider>
}
export const useStore = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error("useStore outside StoreProvider")
  return s
}
