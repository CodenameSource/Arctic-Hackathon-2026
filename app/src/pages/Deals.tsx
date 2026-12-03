import { toast } from "sonner"
import { MoreHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { Meter, Px, Sq, Starburst, TextLink, Win } from "../ds"
import { useStore } from "../store"
import { deadline, go, isClosed, money, STAGES, tenderById } from "../tenders"

export default function Deals() {
  const { deals, move, remove, restore } = useStore()
  const working = deals.some((d) => d.stage === "preparing" && !d.ready)
  const live = deals.filter((d) => d.stage === "preparing" || d.stage === "submitted")
  const decided = deals.filter((d) => (d.stage === "won" || d.stage === "lost") && !d.missed)
  const won = deals.filter((d) => d.stage === "won").length

  return (
    <>
      <section className="ap-head">
        <div>
          <span className="td-label">Deals</span>
          <h1 className="ap-h1">{live.length} open deal{live.length === 1 ? "" : "s"}</h1>
        </div>
        <dl className="ap-stats">
          <div><dt>Preparing</dt><dd>{deals.filter((d) => d.stage === "preparing").length}</dd></div>
          <div><dt>Submitted</dt><dd>{deals.filter((d) => d.stage === "submitted").length}</dd></div>
          <div><dt>Win rate</dt><dd>{decided.length ? `${Math.round((won / decided.length) * 100)}%` : "—"}</dd></div>
        </dl>
      </section>

      <section className="ap-section">
        <Win lead={working} title={<>board{working && <span className="ml-2 font-mono text-[11px] uppercase tracking-[.06em]">agent working…</span>}</>} status="Lost deals stay visible, so you learn from them">
          {deals.length === 0 ? (
            <div className="td-empty"><Px icon="doc" size={36} /><b>No deals yet</b><p className="td-muted -mt-2 !text-[13px]">Apply to a tender and it shows up here.</p><TextLink href="#/">Find tenders</TextLink></div>
          ) : (
            <div className="td-board">
              {STAGES.map((s) => {
                const list = deals.filter((d) => d.stage === s.id)
                return (
                  <div key={s.id} className="td-col">
                    <div className="td-col-head"><Sq color={s.color} blink={s.id === "preparing" && working} />{s.name}<span className="font-mono">{list.length}</span></div>
                    {list.length === 0 && <p className="ap-col-empty">{s.id === "won" ? "Wins land here" : s.id === "submitted" ? "Submitted applications wait here for the award" : "Nothing here"}</p>}
                    {list.map((d) => {
                      const t = tenderById(d.tenderId)
                      if (!t) return null
                      const preparing = d.stage === "preparing"
                      return (
                        <div key={d.id} className={cn("td-card ap-card", d.stage === "lost" && "is-lost", preparing && !d.ready && "is-new")}>
                          <div className="flex items-start justify-between gap-2">
                            <a href={`#/tenders/${t.id}`}><b>{t.title}</b></a>
                            <DropdownMenu>
                              <DropdownMenuTrigger render={<button type="button" className="td-icon-btn" aria-label={`Actions for ${t.title}`} />}><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-44">
                                <DropdownMenuItem onClick={() => go(`/tenders/${t.id}`)}>Open tender</DropdownMenuItem>
                                {STAGES.filter((x) => x.id !== d.stage).map((x) => <DropdownMenuItem key={x.id} onClick={() => move(d.id, x.id)}>Move to {x.name}</DropdownMenuItem>)}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onClick={() => { const gone = remove(d.id); if (gone) toast(`${t.title} removed`, { action: { label: "Undo", onClick: () => restore(gone) } }) }}>Remove</DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                          <small>{t.buyer}</small>
                          {d.note && <small className="ap-note">{d.note}</small>}
                          <div className="mt-3 flex items-center justify-between font-mono text-[12px]">
                            <span>{money(t)}</span>
                            <span>{isClosed(t) ? "Closed" : deadline(t)}</span>
                          </div>
                          {preparing && !d.ready
                            ? <div className="ap-working"><Starburst /> Agent preparing documents</div>
                              : preparing && d.ready && !d.external
                              ? <Button className="td-btn is-small is-go mt-3 w-full" onClick={() => { move(d.id, "submitted"); toast.success(`Submitted to ${t.buyer}`) }}>Review and submit</Button>
                              : <div className="mt-2 flex items-center gap-2"><Meter value={d.stage === "won" ? 100 : d.stage === "lost" ? 0 : t.chance} max={100} segments={20} /><span className="font-mono text-[11px]">{d.stage === "won" ? 100 : d.stage === "lost" ? 0 : t.chance}%</span></div>}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}
        </Win>
      </section>
    </>
  )
}
