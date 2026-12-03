/* App state (deals) and a tiny hash router. Swap for the API (#4) later. */
import { createContext, useCallback, useContext, useEffect, useState } from "react"
import { SEED_DEALS, type Deal, type Stage } from "./data"

export function useRoute() {
  const read = () => {
    if (window.location.hash) return window.location.hash.slice(1) || "/"
    return new URLSearchParams(window.location.search).get("checkout") === "returned" ? "/settings" : "/"
  }
  const [path, setPath] = useState(read)
  useEffect(() => {
    const on = () => { setPath(read()); window.scrollTo(0, 0) }
    window.addEventListener("hashchange", on)
    return () => window.removeEventListener("hashchange", on)
  }, [])
  return path
}

type Store = {
  deals: Deal[]
  apply: (tenderId: string) => void
  move: (dealId: string, stage: Stage) => void
  remove: (dealId: string) => Deal | undefined
  restore: (deal: Deal) => void
}
const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [deals, setDeals] = useState<Deal[]>(SEED_DEALS)
  const apply = useCallback((tenderId: string) => {
    const id = `d-${tenderId}`
    setDeals((ds) => ds.some((d) => d.id === id) ? ds : [{ id, tenderId, stage: "preparing", ready: false }, ...ds])
    // the agent prepares the application; a human submits it from the board
    window.setTimeout(() => setDeals((ds) => ds.map((d) => d.id === id ? { ...d, ready: true } : d)), 3200)
  }, [])
  const move = useCallback((dealId: string, stage: Stage) => setDeals((ds) => ds.map((d) => d.id === dealId ? { ...d, stage } : d)), [])
  const remove = useCallback((dealId: string) => {
    const gone = deals.find((d) => d.id === dealId)
    setDeals((ds) => ds.filter((d) => d.id !== dealId))
    return gone
  }, [deals])
  const restore = useCallback((deal: Deal) => setDeals((ds) => [deal, ...ds]), [])
  return <Ctx.Provider value={{ deals, apply, move, remove, restore }}>{children}</Ctx.Provider>
}
export const useStore = () => {
  const s = useContext(Ctx)
  if (!s) throw new Error("useStore outside StoreProvider")
  return s
}
