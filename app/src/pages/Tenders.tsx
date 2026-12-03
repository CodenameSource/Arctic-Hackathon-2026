import { useMemo, useState } from "react"
import { AGENT_LOG, COMPANY, MARKETS, TENDERS } from "../data"
import claude from "../brands/claude.svg"
import { Fit, Flag, MarketFlags, Px, Sq, Win, WhatsAppLogo, WorldMap } from "../ds"
import { cn } from "@/lib/utils"
import { useStore } from "../store"
import { counts, daysLeft, deadline, go, isClosed, money, STATE, status } from "../tenders"

const VIEWS = [
  { id: "all", name: "All matches", note: "Every open tender that fits" },
  { id: "soon", name: "Closing soon", note: "Deadline within 30 days" },
  { id: "fit", name: "Best fit", note: "Fit of 4 or 5" },
] as const
type View = (typeof VIEWS)[number]["id"]

export default function Tenders() {
  const { deals } = useStore()
  const [view, setView] = useState<View>("all")
  const [market, setMarket] = useState<string | null>(null)

  const open = TENDERS.filter((t) => !isClosed(t))
  const shown = useMemo(() => TENDERS
    .filter((t) => !market || t.market === market)
    .filter((t) => view === "all" ? true : view === "soon" ? !isClosed(t) && daysLeft(t) <= 30 : t.fit >= 4)
    .sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)) || daysLeft(a) - daysLeft(b)), [view, market])
  const pins = MARKETS.map((m) => ({ id: m.id, name: m.name, matches: open.filter((t) => t.market === m.id).length }))
  const applied = new Set(deals.filter((d) => d.stage !== "lost").map((d) => d.tenderId))
  const soon = open.filter((t) => daysLeft(t) <= 30).length
  const watched = MARKETS.reduce((a, m) => a + m.watched, 0)

  return (
    <>
      <section className="ap-head">
        <div>
          <span className="td-label">Tenders · {COMPANY.name}</span>
          <h1 className="ap-h1">{open.length} open tenders you can win</h1>
        </div>
        <dl className="ap-stats">
          <div><dt>Closing in 30 days</dt><dd>{soon}</dd></div>
          <div><dt>Applied</dt><dd>{deals.filter((d) => d.stage !== "lost").length}</dd></div>
          <div><dt>Notices read</dt><dd>{watched.toLocaleString("en")}</dd></div>
        </dl>
      </section>

      <section className="ap-map-row">
        <Win title="markets.map" status={market ? `Showing ${MARKETS.find((m) => m.id === market)?.name} · click again to clear` : undefined} bodyClassName="ap-map-body">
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
        <Win title="agent.log" bodyClassName="!p-0">
          <ol className="ap-log">
            {AGENT_LOG.map(([time, line, icon]) => <li key={time + line}><time>{time}</time><LogIcon icon={icon} /><span>{line}</span></li>)}
            <li className="is-live"><time>now</time><Sq color="#2f0ac2" blink /><span>Watching {MARKETS.length} markets<i className="ap-caret" /></span></li>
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
              <b>No tenders in this view</b>
              <button type="button" className="td-link" onClick={() => { setView("all"); setMarket(null) }}>Show all tenders<span aria-hidden className="td-arrow">→</span></button>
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
                          <a href={`#/tenders/${t.id}`} onClick={(e) => e.stopPropagation()}><b>{t.title}</b></a>
                          <small>{t.buyer} · <Flag code={t.country} />{t.country} · {t.type}{applied.has(t.id) && <span className="td-tag is-ink">In deals</span>}</small>
                        </td>
                        <td><Fit value={t.fit} /></td>
                        <td className="font-mono text-[14px] whitespace-nowrap">{money(t)}</td>
                        <td className="whitespace-nowrap"><b className={cn("td-price", !closed && d <= 14 && "!text-[#ff3b30]")}>{deadline(t)}</b>{t.deadlineNote && !closed && <small>{t.deadlineNote}</small>}</td>
                        <td className="whitespace-nowrap">{closed ? <span className="inline-flex items-center gap-2 text-[13px]"><Sq color={s.color} />{s.label}</span> : (
                          <span className="grid gap-1.5" aria-label={`${counts(t).met} of ${t.reqs.length} requirements met, ${s.label}`}>
                            <span className="ap-reqbar">{[...t.reqs].sort((a, b) => "mlh".indexOf(a.state[0]) - "mlh".indexOf(b.state[0])).map((r) => <i key={r.name} style={{ background: STATE[r.state].color }} />)}</span>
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

/** Who or where a log line comes from, so the log scans without reading it. */
function LogIcon({ icon }: { icon: string }) {
  if (icon === "claude") return <img src={claude} alt="" className="size-4" />
  if (icon === "whatsapp") return <WhatsAppLogo size={16} />
  if (icon === "doc" || icon === "globe") return <Px icon={icon} size={14} />
  return <Flag code={icon} />
}
