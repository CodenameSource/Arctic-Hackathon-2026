/* Procurement roles and the buyer's track record behind the tender's chance. */
import { useState } from "react"
import { FileText, X } from "lucide-react"
import { Popover } from "@base-ui/react/popover"
import { parse as yaml } from "yaml"
import { Button } from "@/components/ui/button"
import type { Tender } from "../data"
import { api } from "../api"
import { dateLong } from "../tenders"
import { Md } from "./Md"

export function Buyer({ t, children }: {
  t: Tender
  children?: React.ReactNode
}) {
  const o = t.odds
  const [history, setHistory] = useState<{ md: string; checked?: string } | null | "none">(null)
  const [loading, setLoading] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  const loadHistory = () => {
    setShowHistory(true)
    if (history || loading || !o?.file) return
    setLoading(true)
    api<string>(`/v1/files/${o.file.split("/").map(encodeURIComponent).join("/")}`).then((text) => {
      const m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
      let checked: unknown
      try { checked = m ? yaml(m[1])?.checked : undefined } catch { /* body still shows */ }
      setHistory({ md: String(text).slice(m?.[0].length ?? 0).replace(/^\s*# .*\n/, ""), checked: checked instanceof Date ? checked.toISOString().slice(0, 10) : checked ? String(checked) : undefined })
    }, () => setHistory("none")).finally(() => setLoading(false))
  }

  const rows: [string, string, string?][] = []
  if (o?.awards != null) rows.push(["Past awards", String(o.awards), "in this field"])
  if (o?.bidders != null) rows.push(["Bids per award", String(o.bidders), "median"])
  if (o?.smeWins != null) rows.push(["Won by SMEs", o.awards ? `${o.smeWins} of ${o.awards}` : String(o.smeWins)])
  if (o?.incumbent) rows.push(["Incumbent", o.incumbent])

  return <Popover.Root onOpenChange={(open) => {
    if (!open) setShowHistory(false)
    else if (!children) loadHistory()
  }}>
    <Popover.Trigger className="bm-tender-trigger" openOnHover delay={180} closeDelay={100}
      aria-label="This tender, buyer details">
      <FileText size={16} aria-hidden /><strong>This tender</strong>
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner className="bm-profile-position" side="right" align="start" sideOffset={10} collisionPadding={14}>
        <Popover.Popup className="bm-profile bm-details" initialFocus={(type) => type === "keyboard" || type === "touch"}>
          <div className="bm-profile-head">
            <Popover.Title>{showHistory ? "Award history" : t.buyer}</Popover.Title>
            <Popover.Close className="bm-profile-close" aria-label="Close buyer details"><X size={15} aria-hidden /></Popover.Close>
          </div>
          {!showHistory ? <>
            {children}
            {o && <Button className="bm-link bm-history-button" onClick={loadHistory}>Award history</Button>}
          </> : o && <section className="bm-awards">
            <p>{o.basis}{history && history !== "none" && history.checked ? ` · checked ${dateLong(history.checked)}` : ""}</p>
            {rows.length > 0 && <ul className="ap-list">
              {rows.map(([label, value, note]) => <li key={label}><span>{label}</span><span>{value}{note && <small> {note}</small>}</span></li>)}
            </ul>}
            {!!o.notes?.length && <ul className="bm-award-notes">{o.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
            {o.file && (history === null ? <p role="status">Loading past awards…</p>
              : history === "none" ? <p>Award history file unavailable.</p> : <Md text={history.md} linkSources />)}
            {children && <div><Button className="bm-link" onClick={() => setShowHistory(false)}>Back to buyer details</Button></div>}
          </section>}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>
}
