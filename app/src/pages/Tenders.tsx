import { useMemo, useState } from "react"
import { toast } from "sonner"
import { api } from "../api"
import { MARKETS } from "../data"
import { Fit, Flag, MarketFlags, Px, Sq, TextLink, Win, WorldMap } from "../ds"
import { cn } from "@/lib/utils"
import { agentState } from "../search"
import { useStore } from "../store"
import { counts, daysLeft, deadline, go, isClosed, money, STATE, status } from "../tenders"

const VIEWS = [
  { id: "all", name: "All matches", note: "Every open tender that fits" },
  { id: "soon", name: "Closing soon", note: "Deadline within 30 days" },
  { id: "fit", name: "Best fit", note: "Fit of 4 or 5" },
] as const
type View = (typeof VIEWS)[number]["id"]

const ORDER = ["met", "likely", "unknown", "hard"]

export default function Tenders() {
  const { deals, tenders: TENDERS, me, setPaywall, gate, reload } = useStore()
  const [view, setView] = useState<View>("all")
  const [market, setMarket] = useState<string | null>(null)

  const open = TENDERS.filter((t) => !isClosed(t))
  const shown = useMemo(() => TENDERS
    .filter((t) => !market || t.market === market)
    .filter((t) => view === "all" ? true : view === "soon" ? !isClosed(t) && daysLeft(t) <= 30 : t.fit >= 4)
    .sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)) || daysLeft(a) - daysLeft(b)), [TENDERS, view, market])
  const pins = MARKETS.map((m) => ({ id: m.id, name: m.name, matches: open.filter((t) => t.market === m.id).length }))
  const applied = new Set(deals.filter((d) => d.stage !== "lost").map((d) => d.tenderId))
  const soon = open.filter((t) => daysLeft(t) <= 30).length
  const live = deals.filter((d) => d.stage === "preparing" || d.stage === "submitted").length
  const title = (id: string) => TENDERS.find((t) => t.id === id)?.title ?? "a tender"
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" })
  const log = [
    ...TENDERS.filter((t) => t.found).map((t) => [t.found!, `Found: ${t.title}`]),
    ...deals.filter((d) => d.applied_at).map((d) => [d.applied_at!, `Applied: ${title(d.tenderId)}`]),
  ].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 8).reverse()
  const agent = me && agentState(me, TENDERS.length)

  // Search again with the current profile: one search a day (the API answers 429 search_cooldown before search.again_at).
  const [starting, setStarting] = useState(false)
  const againAt = me?.search?.again_at ?? null
  const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })
  const why = !me?.complete ? "Complete your profile first"
    : agent?.working ? "A search is under way"
    : me.search?.state === "offline" ? "The agent isn't connected"
    : againAt ? `One search a day. Next one ${when(againAt)}`
    : null
  async function searchAgain() {
    if (gate()) return
    setStarting(true)
    try {
      await api("/v1/search", { method: "POST" })
      toast("Search started. New matches show up here in a few minutes.")
      await reload()
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not start the search") }
    finally { setStarting(false) }
  }

  return (
    <>
      <section className="ap-head">
        <div>
          <span className="td-label">Tenders · {me?.org.name}</span>
          <h1 className="ap-h1">{open.length} open tender{open.length === 1 ? "" : "s"} you can win</h1>
        </div>
        <dl className="ap-stats">
          <div><dt>Closing in 30 days</dt><dd>{soon}</dd></div>
          <div><dt>Open deals</dt><dd>{live}</dd></div>
          <div><dt>Markets</dt><dd>{pins.filter((p) => p.matches).length}</dd></div>
        </dl>
      </section>

      {me?.billing.paywall && (
        <section className="ap-section !pt-8">
          <p className="ap-hint">
            <span>Your first search is free. To apply with your agent, subscribe{me.billing.price ? ` for ${me.billing.price}` : ""}.</span>
            <TextLink onClick={() => setPaywall(true)}>See the plan</TextLink>
          </p>
        </section>
      )}

      <section className="ap-map-row">
        <Win title="markets.map" status={market ? `Showing ${MARKETS.find((m) => m.id === market)?.name} · click again to clear` : "Click a market to show only its tenders"} bodyClassName="ap-map-body">
          <WorldMap pins={pins} active={market} onPick={setMarket} />
          <ul className="ap-markets">
            {MARKETS.map((m) => {
              const n = pins.find((p) => p.id === m.id)!.matches
              return (
                <li key={m.id}>
                  <button type="button" aria-pressed={market === m.id} onClick={() => setMarket(market === m.id ? null : m.id)}>
                    <span className="flex items-start gap-2.5"><MarketFlags market={m.id} /><span><b>{m.name}</b><small>{m.source}</small></span></span>
                    <span className={cn("font-mono", !n && "text-[#a1a1a1]")}>{n}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Win>
        <Win title="agent.log" bodyClassName="!p-0" status={againAt ? `Next search ${when(againAt)}` : undefined}
          action={<button type="button" className="td-win-action" disabled={!!why || starting} title={why ?? "Search for new tenders with your current profile"} onClick={() => void searchAgain()}>{starting ? "Starting…" : "Search again"}</button>}>
          <ol className="ap-log">
            {log.map(([time, line]) => <li key={time + line}><time>{day(time)}</time><span>{line}</span></li>)}
            <li className="is-live"><time>now</time><span>{agent?.line ?? "Loading…"}<i className="ap-caret" /></span></li>
          </ol>
        </Win>
      </section>

      <section className="ap-section">
        <Win title={`tenders · ${shown.filter((t) => !isClosed(t)).length} open`}>
          <div className="ap-tabs" role="tablist" aria-label="View">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" role="tab" aria-selected={view === v.id} title={v.note} onClick={() => setView(v.id)}>{v.name}</button>
            ))}
          </div>
          {shown.length === 0 ? (
            <div className="td-empty">
              <Px icon="globe" size={36} />
              {TENDERS.length ? <>
                <b>No tenders in this view</b>
                <button type="button" className="td-link" onClick={() => { setView("all"); setMarket(null) }}>Show all tenders<span aria-hidden className="td-arrow">→</span></button>
              </> : agent ? <>
                <b>{agent.empty.title}</b>
                <p className="td-muted -mt-2 !text-[14px]">{agent.empty.text}</p>
                {!me?.complete && <a href="#/profile" className="td-link">Open profile<span aria-hidden className="td-arrow">→</span></a>}
              </> : null}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="td-table ap-tenders">
                <thead><tr><th>Tender</th><th>Fit</th><th>Value</th><th>Deadline</th><th>Requirements</th><th>Work to qualify</th></tr></thead>
                <tbody>
                  {shown.map((t) => {
                    const s = status(t), closed = isClosed(t), d = daysLeft(t)
                    return (
                      <tr key={t.id} className={cn("cursor-pointer", closed && "is-closed")} onClick={() => go(`/tenders/${t.id}`)}>
                        <td>
                          <a href={`#/tenders/${t.id}`} onClick={(e) => e.stopPropagation()}><b title={t.titleOriginal}>{t.title}</b></a>
                          <small>{t.buyer} · <Flag code={t.country} />{t.country} · {t.type}{applied.has(t.id) && <span className="td-tag is-ink">In deals</span>}</small>
                        </td>
                        <td><Fit value={t.fit} /></td>
                        <td className="font-mono text-[14px] whitespace-nowrap">{money(t)}</td>
                        <td className="ap-deadline"><b className={cn("td-price", !closed && d <= 14 && "!text-[#f25410]")}>{deadline(t)}</b>{t.deadlineNote && !closed && <small title={t.deadlineNote}>{t.deadlineNote}</small>}</td>
                        <td className="whitespace-nowrap">{closed || !t.reqs.length ? <span className="inline-flex items-center gap-2 text-[13px]"><Sq color={s.color} />{s.label}</span> : (
                          <span className="grid gap-1.5" aria-label={`${counts(t).met} of ${t.reqs.length} requirements met, ${s.label}`}>
                            <span className="ap-reqbar">{[...t.reqs].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state)).map((r, i) => <i key={i} style={{ background: STATE[r.state].color }} />)}</span>
                            <small className="!mt-0">{counts(t).met}/{t.reqs.length} met · {s.label}</small>
                          </span>
                        )}</td>
                        <td className="font-mono text-[13px] whitespace-nowrap">{closed ? "—" : t.effort}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Win>
      </section>
    </>
  )
}
