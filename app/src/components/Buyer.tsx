/* The buyer's track record behind a tender's chance: odds from tender.md, full history in buyers/<slug>.md. */
import { useState } from "react"
import { parse as yaml } from "yaml"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { Tender } from "../data"
import { api } from "../api"
import { TextLink, Win } from "../ds"
import { dateLong } from "../tenders"
import { Md } from "./Md"

export function Buyer({ t }: { t: Tender }) {
  const o = t.odds
  const [history, setHistory] = useState<{ md: string; checked?: string } | null | "none">(null)
  const [open, setOpen] = useState(false)

  const show = () => {
    setOpen(true)
    if (history || !o?.file) return
    api<string>(`/v1/files/${o.file.split("/").map(encodeURIComponent).join("/")}`).then((text) => {
      const m = String(text).match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
      let checked: unknown
      try { checked = m ? yaml(m[1])?.checked : undefined } catch { /* body still shows */ }
      setHistory({ md: String(text).slice(m?.[0].length ?? 0).replace(/^\s*# .*\n/, ""), checked: checked instanceof Date ? checked.toISOString().slice(0, 10) : checked ? String(checked) : undefined })
    }, () => setHistory("none"))
  }

  if (!o) return (
    <Win title="buyer">
      <p className="td-muted !text-[14px]">No award history for {t.buyer} yet, so the chance is a rough guess.</p>
    </Win>
  )

  const rows: [string, string, string?][] = []
  if (o.awards != null) rows.push(["Past awards", String(o.awards), "in this field"])
  if (o.bidders != null) rows.push(["Bids per award", String(o.bidders), "median"])
  if (o.smeWins != null) rows.push(["Won by SMEs", o.awards ? `${o.smeWins} of ${o.awards}` : String(o.smeWins)])
  if (o.incumbent) rows.push(["Incumbent", o.incumbent])

  return (
    <Win title="buyer">
      <p className="!text-[15px]">{t.buyer}<small className="td-muted block !text-[13px]">{o.basis}</small></p>
      {rows.length > 0 && (
        <ul className="ap-list mt-3">
          {rows.map(([k, v, note]) => <li key={k}><span className="td-muted !text-[14px]">{k}</span><span className="text-[14px]"><b className="!inline !font-medium">{v}</b>{note && <span className="td-muted !text-[13px]"> {note}</span>}</span></li>)}
        </ul>
      )}
      {o.notes?.length ? <ul className="td-bullets mt-4">{o.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      {o.file && <div className="mt-4"><TextLink onClick={show}>Award history</TextLink></div>}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{t.buyer}</DialogTitle>
            <DialogDescription>Past awards your agent found{history && history !== "none" && history.checked ? `, checked ${dateLong(history.checked)}` : ""}.</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto break-words">
            {history === null ? <p className="td-muted !text-[14px]">Loading…</p>
              : history === "none" ? <p className="td-muted !text-[14px]">Your agent hasn't written {o.file} yet.</p>
              : <Md text={history.md} />}
          </div>
        </DialogContent>
      </Dialog>
    </Win>
  )
}
