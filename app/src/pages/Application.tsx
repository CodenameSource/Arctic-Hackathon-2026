import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { api, askAgent } from "../api"
import { isApproved, language, METHOD, progress, review, REVIEW } from "../application"
import type { AppDoc, Application, Deal } from "../data"
import { Meter, Px, Sq, Starburst, TextLink, Win } from "../ds"
import { Md } from "../components/Md"
import { useStore } from "../store"
import { dateLong, deadline } from "../tenders"

type Run = { id: string; status: "running" | "done" | "failed"; errors?: string[] }
const filePath = (path: string) => `/v1/files/${path.split("/").map(encodeURIComponent).join("/")}`

/** The apply run while there is no application.md yet. null: no run, or the API can't say (404, 503); the store reloads every 30 s anyway. */
function useRun(deal: Deal | undefined, reload: () => Promise<void>) {
  const [run, setRun] = useState<Run | null>(null)
  const id = deal && !deal.application ? deal.run : undefined
  useEffect(() => {
    if (!id) return
    let stop = false, timer = 0
    const poll = () => api<Run>(`/v1/agent/runs/${encodeURIComponent(id)}`).then((r) => {
      if (stop) return
      setRun(r)
      if (r.status === "running") timer = window.setTimeout(poll, 5000)
      else void reload()
    }, () => {})
    void poll()
    return () => { stop = true; window.clearTimeout(timer) }
  }, [id, reload])
  return run?.id === id ? run : null
}

/** A text file of the org; reloads when `version` (its change time) moves. undefined: loading, null: missing. */
function useText(path: string | null, version?: string) {
  const key = `${path} ${version}`
  const [got, setGot] = useState<{ key: string; text: string | null }>()
  useEffect(() => {
    if (!path) return
    let live = true
    api<unknown>(filePath(path)).then((t) => { if (live) setGot({ key, text: typeof t === "string" ? t : JSON.stringify(t, null, 2) }) }, () => { if (live) setGot({ key, text: null }) })
    return () => { live = false }
  }, [path, key])
  return got?.key === key ? got.text : undefined
}

function Where({ app }: { app: Application }) {
  const w = app.where
  if (!w) return <small>Where: not known yet</small>
  if (app.method === "email") return <small><a className="ap-where" href={`mailto:${w}`}>{w}</a></small>
  if (/^https?:\/\//.test(w)) return <small><a className="ap-where" href={w} target="_blank" rel="noreferrer">{w.replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "")}</a></small>
  return <small>{w}</small>
}

/** Saves an approved draft under its submission number, e.g. 01-cover-letter.md. */
async function download(dir: string, doc: AppDoc, n: number) {
  try {
    const text = await api<unknown>(filePath(dir + doc.file))
    const url = URL.createObjectURL(new Blob([typeof text === "string" ? text : JSON.stringify(text, null, 2)], { type: "text/plain;charset=utf-8" }))
    const a = Object.assign(document.createElement("a"), { href: url, download: `${String(n).padStart(2, "0")}-${doc.file!.split("/").pop()}` })
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) { toast.error(e instanceof Error ? e.message : "Could not download the file") }
}

const HOW: Record<Application["method"], string> = {
  portal: "You submit it on the buyer's portal.", email: "You send it to the buyer by email.", post: "You send it to the buyer by post.", unknown: "The notice doesn't say how to submit: check it before the deadline.",
}

/** Guided submission: we prepared everything, the company submits it itself and confirms with the receipt. */
function Submit({ deal, app, title, dir }: { deal: Deal; app: Application; title: string; dir: string }) {
  const { submitted } = useStore()
  const [done, setDone] = useState<Set<number>>(new Set())
  const [reference, setReference] = useState("")
  const [saving, setSaving] = useState(false)
  if (deal.submitted_at) return (
    <Win title="submitted">
      <div className="ap-submitted">
        <Sq color="#34c759" />
        <p><b>Submitted on {dateLong(deal.submitted_at)}.</b> {deal.reference ? <>Reference <code>{deal.reference}</code>. </> : null}We watch for the award and tell you.</p>
      </div>
    </Win>
  )
  const w = app.where
  const cta = !w ? null
    : app.method === "email" ? <a className="td-btn is-primary ap-go" href={`mailto:${w}?subject=${encodeURIComponent(title)}`}>Write the email</a>
    : /^https?:\/\//.test(w) ? <a className="td-btn is-primary ap-go" href={w} target="_blank" rel="noreferrer">Open the portal</a>
    : null
  const confirm = () => {
    if (!reference.trim()) return
    setSaving(true)
    submitted(deal.id, reference).then(() => toast.success("Marked as submitted"), () => {}).finally(() => setSaving(false))
  }
  return (
    <Win title="submit" lead>
      <div className="ap-submit-head">
        <div>
          <b>We prepared everything. {HOW[app.method]}</b>
          <p>We don't log in or send anything for you. Once it's in, enter the receipt below.{w && !cta ? ` Address: ${w}.` : ""}</p>
        </div>
        {cta}
      </div>
      <div className="ap-submit-grid">
        <div>
          <span className="td-label">Steps</span>
          <ol className="ap-steps-list">
            {app.steps.map((s, i) => (
              <li key={i}>
                <label><Checkbox className="td-check mt-0.5" checked={done.has(i)} onCheckedChange={(v) => setDone((d) => { const n = new Set(d); if (v) n.add(i); else n.delete(i); return n })} /><span>{s}</span></label>
              </li>
            ))}
            {app.steps.length === 0 && <li className="td-muted !text-[14px]">The agent listed no steps. Follow the notice.</li>}
          </ol>
        </div>
        <div>
          <span className="td-label">Files, in this order</span>
          <ol className="ap-files">
            {app.docs.map((d, i) => (
              <li key={i}>
                <span className="ap-doc-n">{String(i + 1).padStart(2, "0")}</span>
                <span><b>{d.name}</b>{d.state === "needs-you" && <small>From you{d.note ? `: ${d.note}` : ""}</small>}</span>
                {d.state === "drafted" && d.file ? <Button className="td-btn is-small" onClick={() => void download(dir, d, i + 1)}>Download</Button> : <span className="td-label !text-[#ff9f0a]">Yours</span>}
              </li>
            ))}
          </ol>
        </div>
      </div>
      <form className="ap-confirm" onSubmit={(e) => { e.preventDefault(); confirm() }}>
        <div className="grid flex-1 gap-1.5">
          <Label htmlFor="ap-reference">Receipt or reference number</Label>
          <Input id="ap-reference" placeholder="From the portal's confirmation" value={reference} onChange={(e) => setReference(e.target.value)} autoComplete="off" />
        </div>
        <Button type="submit" className="td-btn is-primary" disabled={!reference.trim() || saving}>I submitted it</Button>
      </form>
    </Win>
  )
}

export default function ApplicationPage({ id }: { id: string }) {
  const { tenders, deals, reload, apply, approve, approveAll } = useStore()
  const t = tenders.find((x) => x.id === id)
  const deal = deals.find((d) => d.tenderId === id)
  const app = deal?.application ?? null
  const run = useRun(deal, reload)
  const [pick, setPick] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)
  const [change, setChange] = useState("")
  const [busy, setBusy] = useState(false)

  // Open the first draft that waits for review, else the first document.
  const docs = app?.docs ?? []
  const first = deal ? docs.findIndex((d) => review(deal, d) === "drafted" || review(deal, d) === "changed") : -1
  const sel = pick != null && pick < docs.length ? pick : Math.max(first, 0)
  const doc: AppDoc | undefined = docs[sel]
  const dir = `tenders/${id}/`
  const readable = doc?.state === "drafted" && !!doc.file && /\.(md|txt|json)$/i.test(doc.file)
  const text = useText(readable ? dir + doc.file : null, doc?.file ? deal?.changed[doc.file] : undefined)

  if (!t) return (
    <section className="ap-section">
      <div className="td-empty"><Px icon="doc" size={36} /><b>Tender not found</b><TextLink href="#/">Back to tenders</TextLink></div>
    </section>
  )
  const head = (
    <section className="ap-head is-tender">
      <div>
        <a href={`#/tenders/${t.id}`} className="ap-back">← Tender</a>
        <span className="td-label">Application · {t.buyer}</span>
        <h1 className="ap-h1">{t.title}</h1>
      </div>
    </section>
  )
  if (!deal) return (
    <>
      {head}
      <section className="ap-section !pt-0">
        <div className="td-empty"><Px icon="doc" size={36} /><b>You haven't applied yet</b><TextLink href={`#/tenders/${t.id}`}>Open the tender to apply</TextLink></div>
      </section>
    </>
  )

  const retry = () => apply(t.id).then((r) => {
    if (r.agent === "started") toast.success("The agent is preparing your application")
    else toast.error(r.agent === "offline" ? "The agent is not connected yet." : "The agent didn't answer. Try again in a minute.")
  }, () => {})

  if (!app) {
    const failed = run?.status === "failed", done = run?.status === "done"
    return (
      <>
        {head}
        <section className="ap-section !pt-0">
          <Win title="application.md" lead={!failed && !done} className="ap-waiting">
            {failed || done ? (
              <div className="grid justify-items-start gap-3">
                <b>{failed ? "The agent stopped before the application was ready" : "The agent finished without an application"}</b>
                {failed && run.errors?.[0] && <small className="td-muted !text-[13px]">{run.errors[0]}</small>}
                <Button className="td-btn is-small" onClick={() => void retry()}>Try again</Button>
              </div>
            ) : (
              <div className="ap-preparing">
                <Starburst />
                <div>
                  <b>The agent is preparing your application</b>
                  <p>It reads the tender, your profile and documents, drafts what it can and lists what only you can provide. This takes a few minutes. The page updates by itself.</p>
                  {!run && <TextLink onClick={() => void retry()}>Nothing after a while? Start the agent again</TextLink>}
                </div>
              </div>
            )}
          </Win>
        </section>
      </>
    )
  }

  const p = progress(deal)
  const state = doc ? review(deal, doc) : null
  const approval = doc?.file ? deal.approved?.find((a) => a.file === doc.file) : undefined
  const send = () => {
    if (!doc?.file || !change.trim()) return
    setBusy(true)
    askAgent(`Revise ${dir}${doc.file} ("${doc.name}"), a draft of our application to the tender in ${dir}tender.md. What to change: ${change.trim()}\nRewrite only that file and keep the rest of it. Update ${dir}application.md if the documents or steps change. Tell me in one sentence what you changed.`,
      `Asking the agent to revise ${doc.name}…`)
      .then(() => { setAsking(false); setChange(""); return reload() }, () => {}).finally(() => setBusy(false))
  }

  return (
    <>
      {head}
      <section className="ap-section !pt-0">
        <dl className="td-specs ap-facts is-4">
          <div><dt>Submit on</dt><dd>{METHOD[app.method]}<Where app={app} /></dd></div>
          <div><dt>Language</dt><dd>{language(app.language)}{app.language && <small>Write the bid in this language</small>}</dd></div>
          <div><dt>Deadline</dt><dd>{deadline(t)}<small>{dateLong(t.deadline)}{t.deadlineNote ? ` · ${t.deadlineNote}` : ""}</small></dd></div>
          <div><dt>Approved</dt><dd>{p.approved} of {p.drafts}<small>{p.needs ? `${p.needs} document${p.needs > 1 ? "s" : ""} from you` : "Nothing needed from you"}</small></dd></div>
        </dl>
      </section>

      {(isApproved(deal) || deal.submitted_at) && (
        <section className="ap-section">
          <Submit deal={deal} app={app} title={t.title} dir={dir} />
        </section>
      )}

      <section className="ap-section ap-app-grid">
        <div className="grid content-start gap-8">
          <Win title={`documents · ${docs.length}`} status="In submission order">
            <ol className="ap-docs">
              {docs.map((d, i) => {
                const r = REVIEW[review(deal, d)]
                return (
                  <li key={i}>
                    <button type="button" aria-current={i === sel} onClick={() => { setPick(i); setAsking(false) }}>
                      <span className="ap-doc-n">{String(i + 1).padStart(2, "0")}</span>
                      <Sq color={r.color} />
                      <span><b>{d.name}</b>{d.note && <small>{d.note}</small>}</span>
                      <span className="td-label" style={{ color: r.color }}>{r.label}</span>
                    </button>
                  </li>
                )
              })}
              {docs.length === 0 && <li className="td-muted !text-[14px] px-6 py-4">The agent hasn't listed any documents yet.</li>}
            </ol>
            <div className="ap-approve">
              <div className="grid gap-1.5">
                <Meter value={p.approved} max={Math.max(p.drafts, 1)} segments={Math.max(p.drafts * 4, 4)} />
                <span className="font-mono text-[12px]">{p.approved} / {p.drafts} drafts approved</span>
              </div>
              {isApproved(deal)
                ? <span className="td-label !text-[#34c759]">Approved {dateLong(deal.approved_at!)}</span>
                : <Button className="td-btn is-primary" disabled={!p.all} title={p.all ? undefined : "Approve each draft first"} onClick={() => void approveAll(deal.id).then(() => toast.success("Application approved"), () => {})}>Approve all</Button>}
            </div>
          </Win>

          {app.notes && (
            <Win title="before-you-submit.md">
              <Md text={app.notes} />
            </Win>
          )}
        </div>

        {doc && (
          <Win title={doc.file ?? doc.name} lead={state === "drafted" || state === "changed"} className="ap-reader"
            status={state === "approved" && approval ? `Approved ${dateLong(approval.at)}` : state === "changed" && approval ? `Changed since you approved it on ${dateLong(approval.at)}` : REVIEW[state!].label}>
            <div>
              <span className="td-label">{String(sel + 1).padStart(2, "0")} · {doc.name}</span>
              {doc.note && <p className="td-muted mt-1 !text-[14px]">{doc.note}</p>}
            </div>
            {state === "needs-you" ? (
              <div className="ap-needs">
                <p><b>Only your company can provide this.</b> When you have it, give it to your agent: it goes in your deal room with your other documents.</p>
                <TextLink href="#/profile">Your documents</TextLink>
              </div>
            ) : (
              <>
                <div className="ap-draft">
                  {!readable ? <p className="td-muted !text-[14px]">No preview for this file type.</p>
                    : text === undefined ? <p className="td-muted !text-[14px]">Loading…</p>
                    : text === null ? <p className="td-muted !text-[14px]">The agent hasn't written this file yet.</p>
                    : /\.md$/i.test(doc.file!) ? <Md text={text} /> : <pre className="ap-pre">{text}</pre>}
                </div>
                {asking ? (
                  <form className="ap-ask" onSubmit={(e) => { e.preventDefault(); send() }}>
                    <Textarea autoFocus rows={3} maxLength={2000} value={change} onChange={(e) => setChange(e.target.value)} placeholder="What should the agent change?" />
                    <div className="ap-actions">
                      <Button type="button" className="td-btn is-small" onClick={() => setAsking(false)}>Cancel</Button>
                      <Button type="submit" className="td-btn is-small is-go" disabled={busy || !change.trim()}>{busy ? <Starburst /> : "Send to the agent"}</Button>
                    </div>
                  </form>
                ) : (
                  <div className="ap-actions">
                    <Button className="td-btn is-small" disabled={busy} onClick={() => setAsking(true)}>Ask for changes</Button>
                    {state !== "approved" && <Button className="td-btn is-small is-go" disabled={readable && !text} onClick={() => void approve(deal.id, doc.file!).catch(() => {})}>Approve</Button>}
                  </div>
                )}
              </>
            )}
          </Win>
        )}
      </section>
    </>
  )
}
