/* The plan: one CREEM subscription per org. The dialog opens when a paid action meets the paywall (or from Settings),
   sends the user to CREEM checkout, and after the return shows Activating until the webhook has set the plan. */
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api, ApiError } from "../api"
import { Sq, Starburst } from "../ds"
import { useStore } from "../store"

const PERKS = ["Your agent prepares each application", "Help with every open requirement", "Your agent on WhatsApp"]
const ENDED = new Set(["canceled", "expired", "paused"]), FAILED = new Set(["past_due", "unpaid"])
const LABEL: Record<string, [string, string]> = {
  none: ["Free: first search", "#a1a1a1"], active: ["Active", "#000114"], trialing: ["Trial", "#000114"],
  scheduled_cancel: ["Cancellation scheduled", "#4d4d4d"], paused: ["Paused", "#4d4d4d"],
  canceled: ["Ended", "#a1a1a1"], expired: ["Ended", "#a1a1a1"], past_due: ["Payment failed", "#f25410"], unpaid: ["Payment failed", "#f25410"],
}
const primary = "bg-[#f25410] text-white hover:bg-[#ff7a3d]"

export function Paywall() {
  const { me, paywall, setPaywall, reload } = useStore()
  const [back, setBack] = useState(() => new URLSearchParams(window.location.search).has("checkout"))
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState("")
  const [slow, setSlow] = useState(false)
  const b = me?.billing
  const activating = back && !b?.paid

  // Back from checkout: CREEM's webhook sets the plan within seconds. Poll until it has.
  useEffect(() => {
    if (!activating) return
    const poll = window.setInterval(() => void reload(), 2000), late = window.setTimeout(() => setSlow(true), 45_000)
    return () => { window.clearInterval(poll); window.clearTimeout(late) }
  }, [activating, reload])

  const close = () => {
    setPaywall(false)
    setError("")
    if (back) { setBack(false); setSlow(false); history.replaceState(null, "", window.location.pathname + window.location.hash) }
  }
  const checkout = async () => {
    setOpening(true)
    setError("")
    try {
      sessionStorage.setItem("ct.back", window.location.hash.slice(1) || "/")
      window.location.assign((await api<{ checkout_url: string }>("/v1/billing/checkout", { method: "POST" })).checkout_url)
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_subscribed") { await reload(); setBack(true) }
      else setError(e instanceof ApiError && e.code === "billing_unavailable" ? e.message : "CREEM didn't open the checkout. Try again in a moment.")
      setOpening(false)
    }
  }
  if (!b) return null

  const [title, text] = !b.checkout ? ["Subscriptions aren't set up yet", "This server has no CREEM keys. Browsing tenders stays free."]
    : back && b.paid ? ["You're subscribed", "Crispy Tenders is active. Pick up where you left off."]
    : back ? ["Activating your plan", slow ? "CREEM hasn't confirmed the payment yet. If you paid, this updates within a few minutes. If not, open the checkout again." : "Waiting for CREEM to confirm your payment. This takes a few seconds."]
    : ENDED.has(b.status) ? ["Renew your plan", "Your subscription has ended. Renew to keep applying with your agent."]
    : FAILED.has(b.status) ? ["Your last payment didn't go through", "Pay again to keep applying with your agent."]
    : ["Keep going with your agent", "Your first search was free. The next steps come with the plan."]

  return (
    <Dialog open={paywall} onOpenChange={(o) => { if (!o) close() }}>
      <DialogContent className="sm:max-w-md">
        <div className="grid gap-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">{activating && !slow && <Starburst />}{title}</DialogTitle>
            <DialogDescription role="status">{text}</DialogDescription>
          </DialogHeader>
          {!back && b.checkout && <>
            <ul className="grid gap-1.5 text-sm">{PERKS.map((p) => <li key={p} className="flex items-center gap-2.5"><Sq color="#000114" />{p}</li>)}</ul>
            <div className="flex items-center justify-between border border-[#e7e7e7] px-3 py-2.5 text-sm">
              <span>Crispy Tenders</span>
              <span className="font-mono text-[12px]">{b.price ?? "Monthly"}</span>
            </div>
          </>}
          {error && <p className="text-sm text-[#f25410]" role="alert">{error}</p>}
          {!(activating && !slow) && <DialogFooter>
            {!b.checkout ? <Button variant="outline" onClick={close}>Close</Button>
              : back && b.paid ? <Button className={primary} onClick={close}>Continue</Button>
              : <>
                <Button variant="outline" onClick={close}>Not now</Button>
                <Button className={primary} disabled={opening} onClick={() => void checkout()}>
                  {opening ? "Opening checkout…" : back ? "Open checkout again" : "Continue to checkout"}
                </Button>
              </>}
          </DialogFooter>}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Settings → plan: the org's real status from GET /v1/onboarding. */
export function Plan() {
  const { me, setPaywall, reload } = useStore()
  const b = me?.billing
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    if (!b?.portal) return
    const refresh = () => {
      if (!document.hidden) { setOpening(false); void reload() }
    }
    window.addEventListener("pageshow", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.removeEventListener("pageshow", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [b?.portal, reload])
  async function manage() {
    setOpening(true)
    setError("")
    try {
      const { portal_url } = await api<{ portal_url: string }>("/v1/billing/portal", { method: "POST" })
      window.location.assign(portal_url)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open subscription management.")
      setOpening(false)
    }
  }
  if (!b) return null
  const [label, color] = LABEL[b.status] ?? [b.status, "#a1a1a1"]
  const end = b.accessEndsAt && new Date(b.accessEndsAt).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  })
  return (
    <div className="grid gap-4">
      <div className="flex items-baseline justify-between gap-4">
        <b className="text-[21px] font-normal tracking-[-0.015em]">Crispy Tenders</b>
        {b.price && <span className="font-mono text-[14px]">{b.price}</span>}
      </div>
      <p className="td-muted !text-[14px]">Applications, help with requirements, your agent on WhatsApp. The first search is free.</p>
      <div className="flex items-center justify-between gap-4">
        <span className="inline-flex items-center gap-2 text-[14px]" role="status"><Sq color={color} />{label}</span>
        {!b.paid && b.checkout && <Button className="td-btn is-primary" onClick={() => setPaywall(true)}>{b.status === "none" ? "Subscribe" : "Renew"}</Button>}
      </div>
      {b.status === "scheduled_cancel" && <small className="td-muted">
        {end ? `Access until ${end}. Your subscription will not renew.` : "You keep access until your current period ends."}
      </small>}
      {b.portal && <div className="grid justify-items-start gap-2">
        <Button className="td-btn is-small" onClick={() => void manage()} disabled={opening}>
          {opening ? "Opening CREEM…" : "Manage subscription"}
        </Button>
        {(b.status === "active" || b.status === "trialing") && <small className="td-muted">Cancel renewal in CREEM. Access continues through your current period.</small>}
        {error && <small className="text-[#f25410]" role="alert">{error}</small>}
      </div>}
      {!b.checkout && <p className="td-muted !text-[13px]">Subscriptions aren't set up on this server yet (CREEM keys).</p>}
    </div>
  )
}
