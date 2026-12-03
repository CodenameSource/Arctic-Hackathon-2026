import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"

const STATUS_LABELS: Record<string, string> = {
  none: "No subscription",
  pending: "Awaiting confirmation",
  active: "Active",
  trialing: "Trialing",
  paused: "Paused",
  canceled: "Canceled",
  scheduled_cancel: "Cancellation scheduled",
  past_due: "Past due",
  unpaid: "Unpaid",
  expired: "Expired",
}

type BillingStatus = { enabled: boolean; status: string }

export default function BillingSettings() {
  const [billing, setBilling] = useState<BillingStatus>()
  const [statusUnavailable, setStatusUnavailable] = useState(false)
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState("")
  const returned = new URLSearchParams(window.location.search).get("checkout") === "returned"

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const response = await fetch("/api/billing/status", { signal: controller.signal })
        if (!response.ok) throw new Error("Status unavailable")
        setBilling(await response.json())
        setStatusUnavailable(false)
      } catch {
        if (!controller.signal.aborted) setStatusUnavailable(true)
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refresh, 3000)
      }
    }
    void refresh()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [])

  async function startCheckout() {
    setOpening(true)
    setError("")
    const fallback = "CREEM checkout could not be opened. Try again."
    try {
      const response = await fetch("/api/billing/checkout", { method: "POST" })
      const result = await response.json()
      if (response.ok && typeof result.checkoutUrl === "string") {
        window.location.assign(result.checkoutUrl)
        return
      }
      setError(typeof result.error === "string" ? result.error : fallback)
    } catch {
      setError(fallback)
    }
    setOpening(false)
  }

  let status = "Checking subscription…"
  if (statusUnavailable) status = "Status unavailable"
  else if (billing) status = billing.enabled ? STATUS_LABELS[billing.status] ?? "Unknown status" : "Test billing unavailable"
  const canCheckout = billing?.enabled && !statusUnavailable && (billing.status === "none" || billing.status === "pending")

  return (
    <div className="grid gap-4">
      <div>
        <p className="td-muted">Manage your test subscription through CREEM.</p>
        <p className="mt-2 text-sm" role="status">Status <strong className="ml-1">{status}</strong></p>
        {returned && billing?.status === "pending" && !statusUnavailable && (
          <p className="td-muted mt-2">Waiting for confirmation from CREEM. This page updates automatically.</p>
        )}
      </div>
      {canCheckout && (
        <Button type="button" className="td-btn is-primary justify-self-start" disabled={opening} onClick={startCheckout}>
          {opening ? "Opening CREEM…" : billing.status === "pending" ? "Resume test checkout" : "Start test checkout"}
        </Button>
      )}
      {error && <p className="text-sm" role="alert">{error}</p>}
    </div>
  )
}
