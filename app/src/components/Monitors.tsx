/* Settings: the org's Keenable Monitors (GET /v1/monitors). The topics watched between searches, the pages found, and
   what the agent made of them, live while it works. docs/monitors.md */
import { useEffect, useState } from "react"
import { api } from "../api"
import { Px, Starburst, Tag, TextLink, Win } from "../ds"
import { useRun } from "../runs"
import type { Run } from "../runs"
import { useStore } from "../store"
import { Md } from "./Md"

type Topic = { query: string; status: string; since: string | null }
type Page = { url: string; title: string | null; topic: string | null; state: "waiting" | "queued" | "sent" | "failed" | string; run: string | null; found_at: string; sent_at: string | null }
type View = { state: "on" | "off" | "no_plan"; topics: Topic[]; pages: Page[]; runs: { today: number; per_day: number } }

const TOPIC: Record<string, [label: string, tone: "new" | "line"]> = {
  active: ["Watching", "new"], starting: ["Starting", "line"], paused: ["Paused", "line"], disabled: ["Turning back on", "line"], stopping: ["Stopping", "line"],
}
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, "") } catch { return url } }

export function MonitorsCard() {
  const { setPaywall } = useStore()
  const [view, setView] = useState<View | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let stop = false
    const load = () => api<View>("/v1/monitors").then((v) => { if (!stop) { setView(v); setFailed(false) } }, () => { if (!stop) setFailed(true) })
    void load()
    const t = window.setInterval(load, 10_000)
    return () => { stop = true; window.clearInterval(t) }
  }, [])

  const watching = view?.topics.filter((t) => t.status === "active").length ?? 0
  const status = view?.state === "on" ? `${watching ? `Watching ${watching} topic${watching > 1 ? "s" : ""}` : "Not watching yet"} · ${view.runs.today} of ${view.runs.per_day} agent runs today` : undefined

  return (
    <Win title={<span className="inline-flex items-center gap-2"><Px icon="globe" size={14} />monitors</span>} status={status} className="ap-span-2">
      <div className="grid gap-5">
        <p className="td-muted !text-[14px]">Between searches, we watch the web for newly published notices on these topics. New pages go to your agent, which keeps the open tenders that fit and tells you about the best ones.</p>
        {failed && !view && <p className="td-muted !text-[14px]">Could not load the monitors. Retrying.</p>}
        {view?.state === "off" && <p className="td-muted !text-[14px]">The watch is switched off on this server for now. Searches work as usual.</p>}
        {view?.state === "no_plan" && <TextLink onClick={() => setPaywall(true)}>Comes with the plan</TextLink>}
        {view && view.topics.length === 0 && view.state === "on" && (
          <p className="td-muted !text-[14px]">No topics yet. Your agent picks them at its next search. <TextLink href="#/">Search again from Tenders</TextLink></p>
        )}

        {!!view?.topics.length && (
          <ul className="ap-list">
            {view.topics.map((t) => {
              const [label, tone] = TOPIC[t.status] ?? [t.status, "line"]
              return (
                <li key={t.query}>
                  <span><b>{t.query}</b><small>{t.since ? `Since ${when(t.since)}` : "Starts within a minute"}</small></span>
                  <Tag tone={tone}>{label}</Tag>
                </li>
              )
            })}
          </ul>
        )}

        {!!view?.pages.length && <Pages pages={view.pages} capped={view.runs.today >= view.runs.per_day} />}
      </div>
    </Win>
  )
}

/** Pages not yet checked, then one block per agent run, newest first. */
function Pages({ pages, capped }: { pages: Page[]; capped: boolean }) {
  const waiting = pages.filter((p) => p.state === "waiting" || p.state === "queued")
  const refused = pages.filter((p) => p.state === "failed")
  const runs = [...new Set(pages.filter((p) => p.state === "sent" && p.run).map((p) => p.run!))].slice(0, 5)
  return (
    <div className="grid gap-4">
      <b className="text-[15px] font-medium">Pages found</b>
      {!!waiting.length && (
        <Group title={capped ? `${waiting.length} waiting: your agent checks these once a run frees up (daily limit)` : <><Starburst /> {waiting.length} new, your agent checks them within a minute</>}>
          <PageList pages={waiting} />
        </Group>
      )}
      {runs.map((id) => <RunGroup key={id} id={id} pages={pages.filter((p) => p.run === id)} />)}
      {!!refused.length && <Group title={`${refused.length} not checked: the agent refused them`}><PageList pages={refused} /></Group>}
    </div>
  )
}

/** One triage run: live while the agent works, then what it found. */
function RunGroup({ id, pages }: { id: string; pages: Page[] }) {
  const { run, lost } = useRun(id, 5_000)
  const r = run as (Run & { summary?: string; ended?: string }) | null
  const n = `${pages.length} page${pages.length > 1 ? "s" : ""}`
  const title = lost === "gone" ? `Checked ${n}` // the agent restarted and forgot the run
    : !r ? `Checking ${n}…`
    : r.status === "running" || r.status === "waiting" ? <><Starburst /> Your agent is checking {n}</>
    : r.status === "failed" ? `The check of ${n} failed${r.errors?.[0] ? `: ${r.errors[0]}` : ""}`
    : `Checked ${n}${r.ended ? ` · ${when(r.ended)}` : ""}`
  return (
    <Group title={title}>
      <PageList pages={pages} />
      {r?.status === "done" && r.summary && (
        <details className="mt-2">
          <summary className="cursor-pointer text-[13px] text-[var(--muted)]">What your agent found</summary>
          <div className="mt-2 text-[14px]"><Md text={r.summary} /></div>
        </details>
      )}
    </Group>
  )
}

const Group = ({ title, children }: { title: React.ReactNode; children: React.ReactNode }) => (
  <div className="rounded border border-[var(--g1)] p-3">
    <div className="mb-1 inline-flex items-center gap-2 text-[14px] font-medium">{title}</div>
    {children}
  </div>
)

const PageList = ({ pages }: { pages: Page[] }) => (
  <ul className="ap-list">
    {pages.map((p) => (
      <li key={p.url}>
        <span className="min-w-0">
          <a href={p.url} target="_blank" rel="noreferrer" className="block truncate text-[14px] font-medium hover:underline">{p.title || p.url}</a>
          <small>{host(p.url)} · found {when(p.found_at)}{p.topic ? ` · ${p.topic}` : ""}</small>
        </span>
      </li>
    ))}
  </ul>
)
