/* Settings: the org's Keenable Monitors (GET /v1/monitors). The topics watched between searches, the pages found, and
   what the agent made of them, live while it works. docs/monitors.md */
import { useCallback, useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "../api"
import { Px, Starburst, Tag, TextLink, Win } from "../ds"
import { useRun } from "../runs"
import type { Run } from "../runs"
import { useStore } from "../store"
import { Md } from "./Md"

type Topic = { query: string; status: string; since: string | null }
type Page = { url: string; title: string | null; topic: string | null; state: "waiting" | "queued" | "sent" | "failed" | string; run: string | null; found_at: string; sent_at: string | null }
type View = {
  state: "on" | "off" | "no_plan" | "paused"; paused_at: string | null; topics: Topic[]; topics_by: "user" | "agent"; max_topics: number
  pages: Page[]; runs: { today: number; per_day: number }
}

const TOPIC: Record<string, [label: string, tone: "new" | "line"]> = {
  active: ["Watching", "new"], starting: ["Starting", "line"], paused: ["Paused", "line"], disabled: ["Turning back on", "line"], stopping: ["Stopping", "line"],
}
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, "") } catch { return url } }

export function MonitorsCard() {
  const { setPaywall } = useStore()
  const [view, setView] = useState<View | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const load = useCallback(() => api<View>("/v1/monitors").then((v) => { setView(v); setFailed(false) }, () => setFailed(true)), [])
  useEffect(() => {
    void load()
    const t = window.setInterval(() => void load(), 10_000)
    return () => window.clearInterval(t)
  }, [load])

  /** PATCH /v1/monitors: the API applies it at once and answers with the new view. */
  const change = async (body: { paused?: boolean; topics?: string[] }, done: string) => {
    setBusy(true)
    try { setView(await api<View>("/v1/monitors", { method: "PATCH", json: body })); toast.success(done); return true }
    catch (e) { toast.error(e instanceof Error ? e.message : "Could not save"); return false }
    finally { setBusy(false) }
  }

  const watching = view?.topics.filter((t) => t.status === "active").length ?? 0
  const status = view?.state === "paused" ? `Paused since ${when(view.paused_at!)}`
    : view?.state === "on" ? `${watching ? `Watching ${watching} topic${watching > 1 ? "s" : ""}` : "Not watching yet"} · ${view.runs.today} of ${view.runs.per_day} agent runs today` : undefined
  const action = view?.state === "on" ? <button className="td-win-action" disabled={busy} onClick={() => void change({ paused: true }, "Monitors paused")}>Pause</button>
    : view?.state === "paused" ? <button className="td-win-action" disabled={busy} onClick={() => void change({ paused: false }, "Monitors resumed")}>Resume</button>
    : undefined

  return (
    <Win title={<span className="inline-flex items-center gap-2"><Px icon="globe" size={14} />monitors</span>} status={status} action={action} className="ap-span-2">
      <div className="grid gap-5">
        <p className="td-muted !text-[14px]">Between searches, we watch the web for newly published notices on these topics. New pages go to your agent, which keeps the open tenders that fit and tells you about the best ones.</p>
        {failed && !view && <p className="td-muted !text-[14px]">Could not load the monitors. Retrying.</p>}
        {view?.state === "off" && <p className="td-muted !text-[14px]">The watch is switched off on this server for now. Searches work as usual.</p>}
        {view?.state === "no_plan" && <TextLink onClick={() => setPaywall(true)}>Comes with the plan</TextLink>}
        {view?.state === "paused" && <p className="td-muted !text-[14px]">Paused: nothing is watched and your agent gets no new pages. Pages that still arrive wait until you resume.</p>}
        {view && view.topics.length === 0 && (view.state === "on" || view.state === "paused") && (
          <p className="td-muted !text-[14px]">No topics yet. Your agent picks them at its next search, or you can write them yourself.</p>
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

        {view && view.state !== "off" && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <TextLink onClick={() => setEditing(true)}>{view.topics.length ? "Edit topics" : "Write topics"}</TextLink>
            <small className="td-muted text-[13px]">{view.topics_by === "user"
              ? "You set these: searches keep them. Remove them all to let your agent pick again."
              : "Your agent picked these from your profile, and updates them at a search when your profile changes."}</small>
          </div>
        )}

        {!!view?.pages.length && <Pages pages={view.pages} capped={view.runs.today >= view.runs.per_day} />}
      </div>
      {editing && view && <EditTopics view={view} busy={busy} onClose={() => setEditing(false)}
        onSave={async (topics) => { if (await change({ topics }, topics.length ? "Topics saved" : "Topics removed: your next search picks new ones")) setEditing(false) }} />}
    </Win>
  )
}

/** Up to max_topics sentences. Saving marks them as the user's; none hands them back to the agent. */
function EditTopics({ view, busy, onClose, onSave }: { view: View; busy: boolean; onClose: () => void; onSave: (topics: string[]) => void }) {
  const [topics, setTopics] = useState(() => Array.from({ length: view.max_topics }, (_, i) => view.topics.filter((t) => t.status !== "stopping")[i]?.query ?? ""))
  const filled = topics.map((t) => t.trim()).filter(Boolean)
  const tooShort = filled.some((t) => t.length < 10)
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-lg">
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!busy && !tooShort) onSave(filled) }}>
          <DialogHeader>
            <DialogTitle>Monitor topics</DialogTitle>
            <DialogDescription>One sentence each, in plain words: what a newly published notice you would bid for looks like. Up to {view.max_topics}. Leave them all empty and your next search picks new ones.</DialogDescription>
          </DialogHeader>
          {topics.map((t, i) => (
            <textarea key={i} rows={2} maxLength={300} value={t} placeholder={i ? "Optional" : "e.g. Public tender notices for GPU cloud computing services in the Nordics"}
              onChange={(e) => setTopics((ts) => ts.map((x, j) => (j === i ? e.target.value : x)))}
              className="w-full rounded border border-[var(--g1)] p-2 text-[14px]" />
          ))}
          {tooShort && <small className="text-[13px] text-[#b3261e]">A topic needs at least 10 characters.</small>}
          <DialogFooter>
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" disabled={busy || tooShort} className="bg-[#f25410] text-white hover:bg-[#ff7a3d]">{busy ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
