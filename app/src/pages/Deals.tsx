import { toast } from "sonner"
import { MoreHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { cn } from "@/lib/utils"
import { Flag, Meter, Px, Sq, Starburst, TextLink } from "../ds"
import { agentBlockReason, appPath, isApproved, progress } from "../application"
import type { Deal } from "../data"
import { isLive, useRun } from "../runs"
import { useStore } from "../store"
import { chanceBasis, deadline, go, isClosed, money, STAGES } from "../tenders"

function reviewNote(d: Deal) {
  if (!d.application) return "Agent preparing the application"
  if (d.submission && d.submission.status !== "submitted") return "The agent stopped. See why"
  if (isApproved(d)) return d.application.method === "portal" && agentBlockReason(d) ? "Approved · see submission steps" : "Approved, ready to submit"
  const p = progress(d)
  return `${p.approved} of ${p.drafts} approved${p.open ? ` · ${p.open} to provide` : ""}`
}

/** Where the application stands; while the agent submits, that first, and loud when it waits for you. */
function AppNote({ d }: { d: Deal }) {
  const { reload } = useStore()
  const { run, lost } = useRun(d.submitted_at ? undefined : d.submit_run, 5000, reload)
  const href = `#${appPath(d.tenderId)}`
  if (!lost && run?.status === "waiting") return <a href={href} className="ap-needs-you"><Sq color="#fff" blink />Agent needs you<span aria-hidden>→</span></a>
  if (!lost && isLive(run)) return <a href={href} className="ap-working"><Starburst />Agent submitting</a>
  return <a href={href} className="ap-note ap-card-app">{reviewNote(d)}<span aria-hidden>→</span></a>
}

export default function Deals() {
  const { deals, tenders, move, remove, restore } = useStore()
  const tenderById = (id: string) => tenders.find((t) => t.id === id)
  const live = deals.filter((d) => d.stage === "preparing" || d.stage === "submitted")
  const decided = deals.filter((d) => d.stage === "won" || d.stage === "lost")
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
        <div className="ap-board">
          {deals.length === 0 ? (
            <div className="td-empty"><Px icon="doc" size={36} /><b>No deals yet</b><p className="td-muted -mt-2 !text-[13px]">Apply to a tender and it shows up here.</p><TextLink href="#/">Find tenders</TextLink></div>
          ) : (
            <div className="td-board">
              {STAGES.map((s) => {
                const list = deals.filter((d) => d.stage === s.id)
                return (
                  <div key={s.id} className="td-col">
                    <div className="td-col-head"><Sq color={s.color} />{s.name}<span className="font-mono">{list.length}</span></div>
                    {list.length === 0 && <p className="ap-col-empty">{s.id === "won" ? "Wins land here" : s.id === "submitted" ? "Submitted applications wait here for the award" : "Nothing here"}</p>}
                    {list.map((d) => {
                      const t = tenderById(d.tenderId)
                      if (!t) return null
                      const preparing = d.stage === "preparing"
                      return (
                        <div key={d.id} className={cn("td-card ap-card", d.stage === "lost" && "is-lost")}>
                          <div className="flex items-start justify-between gap-2">
                            <a href={`#/tenders/${t.id}`}><b>{t.title}</b></a>
                            <DropdownMenu>
                              <DropdownMenuTrigger render={<button type="button" className="td-icon-btn" aria-label={`Actions for ${t.title}`} />}><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="w-44">
                                <DropdownMenuItem onClick={() => go(`/tenders/${t.id}`)}>Open tender</DropdownMenuItem>
                                <DropdownMenuItem onClick={() => go(appPath(t.id))}>Open application</DropdownMenuItem>
                                {STAGES.filter((x) => x.id !== d.stage).map((x) => <DropdownMenuItem key={x.id} onClick={() => void move(d.id, x.id).catch(() => {})}>Move to {x.name}</DropdownMenuItem>)}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onClick={() => void remove(d.id).then((gone) => { if (gone) toast(`${t.title} removed`, { action: { label: "Undo", onClick: () => void restore(gone).catch(() => {}) } }) }, () => {})}>Remove</DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                          <small className="inline-flex items-center gap-1.5"><Flag code={t.country} />{t.buyer}</small>
                          {d.note && <small className="ap-note">{d.note}</small>}
                          <div className="mt-3 flex items-center justify-between font-mono text-[12px]">
                            <span>{money(t)}</span>
                            <span>{isClosed(t) ? "Closed" : deadline(t)}</span>
                          </div>
                          {preparing
                            ? <>
                                <AppNote d={d} />
                                <Button className="td-btn is-small is-go mt-3 w-full" onClick={() => go(appPath(t.id))}>{isApproved(d) ? "Submit" : "Review and submit"}</Button>
                              </>
                              : d.stage === "won" || d.stage === "lost" ? null
                              : <>
                                  {d.reference && <small className="ap-ref">Ref. <code>{d.reference}</code></small>}
                                  <div className="mt-2">
                                    {t.chance === null ? <span className="font-mono text-[11px]">No win estimate</span>
                                      : <div className="flex items-center gap-2"><Meter value={t.chance} max={100} segments={20} /><span className="font-mono text-[11px]">{t.chance}% estimated</span></div>}
                                    <small>{chanceBasis(t)}</small>
                                  </div>
                                </>}
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </>
  )
}
