import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError, filePath } from "../api"
import { askAgent } from "../ask"
import { agentBlockReason, isApproved, language, METHOD, progress, review, REVIEW } from "../application"
import type { AppDoc, Application, Deal } from "../data"
import { Crumbs, Meter, Px, Sq, Starburst, TextLink, Win } from "../ds"
import { Md } from "../components/Md"
import { isLive, type Run, runPath, useRun } from "../runs"
import { useLive } from "../live"
import { Activity } from "../components/Activity"
import { useStore } from "../store"
import { dateLong, deadline } from "../tenders"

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
const dateTime = (iso: string) => Number.isNaN(Date.parse(iso)) ? "date unknown"
  : new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })

function Done({ deal }: { deal: Deal }) {
  const s = deal.submission?.status === "submitted" ? deal.submission : null
  const at = deal.submitted_at ?? s?.submitted_at ?? deal.changed["submission.md"]
  const ref = deal.reference ?? s?.reference
  return (
    <Win title="submitted" status={s ? "Submitted by your agent · submission.md" : undefined}>
      <div className="ap-submitted">
        <Sq color="#000114" />
        <p><b>Submitted{at ? ` on ${dateTime(at)}` : ""}.</b> {ref ? <>Reference <code>{ref}</code>. </> : null}We watch for the award and tell you.</p>
      </div>
      {s?.notes && <div className="ap-run-note"><Md text={s.notes} /></div>}
    </Win>
  )
}

/** The open question. A secret is typed into a plain password input, read once on send and cleared: never in React state. */
function Ask({ run, onSent }: { run: Run; onSent: () => void }) {
  const q = run.question!
  const box = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [])
  const answer = (text: string) => {
    setBusy(true)
    api(`${runPath(run.id)}/answer`, { json: { question: q.id, text } }).then(() => {
      if (box.current) box.current.value = ""
      setSent(true); onSent()
    }, (e) => {
      if (e instanceof ApiError && e.status === 409) { toast.error("That question is closed. Showing the latest."); onSent() }
      else toast.error(e instanceof ApiError && e.status !== 404 ? e.message : "Could not reach the agent. Try again.")
    }).finally(() => setBusy(false))
  }
  const send = () => {
    const el = box.current
    if (!el || !el.value.trim() || busy) return
    const text = el.value
    if (q.secret) el.value = ""
    answer(text)
  }
  if (sent) return <div className="ap-preparing"><Starburst /><div><b>Sent. The agent goes on.</b></div></div>
  return (
    <div className="ap-ask-you">
      <span className="ap-ask-flag"><Sq color="#fff" blink />The agent needs you</span>
      {q.kind === "confirm" || q.kind === "yesno" ? (
        <>
          <p className="ap-ask-summary">{q.text}</p>
          <div className="ap-ask-row">
            <Button className="td-btn is-small" disabled={busy} onClick={() => answer("no")}>No</Button>
            <Button className="td-btn is-primary" disabled={busy} onClick={() => answer("yes")}>Yes</Button>
          </div>
        </>
      ) : (
        <form autoComplete="off" onSubmit={(e) => { e.preventDefault(); send() }}>
          <label htmlFor="ap-answer" className="ap-ask-q">{q.text}</label>
          <div className="ap-ask-row">
            <input ref={box} id="ap-answer" className="ap-answer" type={q.secret ? "password" : "text"} autoComplete="off" spellCheck={false} maxLength={2000} data-1p-ignore data-lpignore="true" />
            <Button type="submit" className="td-btn is-primary" disabled={busy}>{busy ? <Starburst /> : "Send"}</Button>
          </div>
          {q.secret && <small className="ap-ask-hint">Goes to the agent for this run only. Never saved, never shown again.</small>}
        </form>
      )}
    </div>
  )
}

const ACCEPT = ".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.md,.txt"
/** The documents kind when application.md doesn't give one. */
const kindOf = (doc: AppDoc) => doc.kind ?? (/certif|iso|soc ?2|\bc5\b/i.test(doc.name) ? "certificate" : /annual|financial|accounts|balance/i.test(doc.name) ? "annual_report"
  : /regist|extract/i.test(doc.name) ? "register_extract" : /insur/i.test(doc.name) ? "insurance" : /reference/i.test(doc.name) ? "reference_letter" : "other")
const fileName = (path: string) => path.split("/").pop() ?? path

/** A document only the company has: upload it (the agent sends it with the bid), or say you send it yourself. */
function Provide({ deal, doc }: { deal: Deal; doc: AppDoc }) {
  const { provide, unprovide } = useStore()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const state = review(deal, doc)
  const got = deal.provided?.find((x) => x.name === doc.name)
  const choose = () => input.current?.click()
  const upload = (f: File | undefined) => {
    if (!f) return
    setBusy(true)
    provide(deal.id, doc.name, f, kindOf(doc)).then(() => toast.success(`Uploaded: ${doc.name}`), () => {})
      .finally(() => { setBusy(false); if (input.current) input.current.value = "" })
  }
  const mine = () => void provide(deal.id, doc.name).then(() => toast.success("Noted: you send it yourself"), () => {})
  const undo = () => void unprovide(deal.id, doc.name).catch(() => {})
  const picker = <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => upload(e.target.files?.[0])} />
  const uploadBtn = (label: string, primary: boolean) =>
    <Button className={primary ? "td-btn is-primary" : "td-btn is-small"} disabled={busy} onClick={choose}>{busy ? <Starburst /> : label}</Button>

  if (state === "provided" && got?.file) return (
    <div className="ap-needs">
      <p className="ap-need-done"><Sq color="#000114" /><span><b>Uploaded {fileName(got.file)}</b> on {dateLong(got.at)}. The agent sends it with your bid.</span></p>
      <div className="ap-ask-row">{uploadBtn("Replace the file", false)}<TextLink onClick={undo}>Undo</TextLink></div>
      {picker}
    </div>
  )
  if (state === "yours") return (
    <div className="ap-needs">
      <p className="ap-need-done"><Sq color="#000114" /><span><b>You send this one yourself.</b> {doc.needed === "now" ? "Use guided submission, or upload it for the agent." : "Send it if the buyer asks."}</span></p>
      <div className="ap-ask-row">{uploadBtn("Upload it instead", false)}<TextLink onClick={undo}>Undo</TextLink></div>
      {picker}
    </div>
  )
  if (state === "later") return (
    <div className="ap-needs">
      <span className="ap-need-tag is-later">Only if the buyer asks</span>
      <p><b>Nothing to do now.</b> The buyer asks for it only after the bids are in. If you already have it, upload it so it's ready.</p>
      <div className="ap-ask-row">{uploadBtn("Upload it now", false)}</div>
      {picker}
    </div>
  )
  return (
    <div className="ap-needs">
      <span className="ap-need-tag">Needed to submit</span>
      <p><b>{got?.file ? "The uploaded file is missing." : "Only your company has this."}</b> Upload it and the agent sends it with your bid.</p>
      <div className="ap-ask-row">
        {uploadBtn("Upload the file", true)}
        <Button className="td-btn is-small" disabled={busy} onClick={mine}>I'll send it myself</Button>
      </div>
      <small className="td-muted">PDF, Word, Excel, an image or text, up to 20 MB.</small>
      {picker}
    </div>
  )
}

/** The one thing to do next, with its button: review a draft, provide a document, approve. Once approved, the submit box takes over. */
function Next({ deal, docs, onPick }: { deal: Deal; docs: AppDoc[]; onPick: (i: number) => void }) {
  const { approveAll } = useStore()
  if (deal.submitted_at || deal.submission?.status === "submitted") return null
  const states = docs.map((d) => review(deal, d))
  const needsReview = (r: string) => r === "drafted" || r === "changed" || r === "missing" || r === "reapprove"
  const toReview = states.filter(needsReview).length
  const open = states.filter((r) => r === "needs-you").length
  const i = toReview ? states.findIndex(needsReview) : states.indexOf("needs-you")
  const step = toReview ? {
    title: `Review ${toReview} draft${toReview > 1 ? "s" : ""}`,
    text: "Read the current drafts, then approve them or ask the agent to revise or restore a file.",
    cta: <Button className="td-btn is-primary" onClick={() => onPick(i)}>Review the {docs[i].name.toLowerCase()}</Button>,
  } : open ? {
    title: `Provide ${open} document${open > 1 ? "s" : ""} only your company has`,
    text: "Upload each one, or tell us you'll send it yourself.",
    cta: <Button className="td-btn is-primary" onClick={() => onPick(i)}>Start with the {docs[i].name.toLowerCase()}</Button>,
  } : !deal.approved_at && progress(deal).all ? {
    title: "Approve the application",
    text: "Approve the whole application to see how to submit.",
    cta: <Button className="td-btn is-primary" onClick={() => void approveAll(deal.id).then(() => toast.success("Application approved"), () => {})}>Approve the application</Button>,
  } : null
  if (!step) return null
  return (
    <div className="ap-next">
      <span className="td-label">Next step</span>
      <div><b>{step.title}</b><p>{step.text}</p></div>
      {step.cta}
    </div>
  )
}

/** The agent's submit run while it runs or waits for you: its progress, and the question it asks. */
function Live({ id, run, onAnswered }: { id?: string; run: Run | null; onAnswered: () => void }) {
  const streamed = useLive(id ? `run:${id}` : undefined).events.length > 0
  const q = run?.status === "waiting" ? run.question ?? null : null
  const ref = useRef<HTMLDivElement>(null)
  const qid = q?.id
  useEffect(() => {
    if (!qid) return
    ref.current?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" })
    const was = document.title
    document.title = `Agent needs you · ${was}`
    return () => { document.title = was }
  }, [qid])
  const log = run?.log ?? []
  return (
    <div ref={ref}>
      <Win title={q ? "agent · waiting for you" : "agent · submitting"} lead className={q ? "ap-run is-waiting" : "ap-run"}
        status={q ? "It waits 15 minutes for your answer, then stops" : "Keep this page open: the agent asks you here when it needs you"}>
        {q ? <Ask key={q.id} run={run!} onSent={onAnswered} /> : (
          <div className="ap-preparing">
            <Starburst />
            <div>
              <b>{run ? "The agent is submitting your application" : "Starting the agent…"}</b>
              <p>It opens the portal, uploads the approved files in order and fills in the form. It asks you here for the login, any code and a final yes.</p>
            </div>
          </div>
        )}
        {streamed ? <Activity follow={`run:${id}`} live={!q} /> : log.length > 0 && (
          <ol className="ap-log ap-run-log" aria-label="Progress">
            {log.map((l, i) => {
              const last = i === log.length - 1 && !q
              return <li key={i} className={last ? "is-live" : undefined}><time>{String(i + 1).padStart(2, "0")}</time><span>{l}{last && <i className="ap-caret" />}</span></li>
            })}
          </ol>
        )}
      </Win>
    </div>
  )
}

/** The guided path: steps, files in order, and the receipt. `alt`: the agent could submit it, so this is the other way. */
function Manual({ deal, app, title, dir, alt }: { deal: Deal; app: Application; title: string; dir: string; alt: boolean }) {
  const { submitted } = useStore()
  const [done, setDone] = useState<Set<number>>(new Set())
  const [reference, setReference] = useState("")
  const [saving, setSaving] = useState(false)
  const w = app.where
  const btn = alt ? "td-btn is-small ap-go" : "td-btn is-primary ap-go"
  const cta = !w ? null
    : app.method === "email" ? <a className={btn} href={`mailto:${w}?subject=${encodeURIComponent(title)}`}>Write the email</a>
    : /^https?:\/\//.test(w) ? <a className={btn} href={w} target="_blank" rel="noreferrer">Open the portal</a>
    : null
  const confirm = () => {
    if (!reference.trim()) return
    setSaving(true)
    submitted(deal.id, reference).then(() => toast.success("Marked as submitted"), () => {}).finally(() => setSaving(false))
  }
  return (
    <>
      <div className={alt ? "ap-submit-head ap-or" : "ap-submit-head"}>
        {alt ? (
          <div>
            <b>Submit it yourself</b>
            <p>Follow the portal steps with the approved files and any required company documents. Then enter the receipt below.</p>
          </div>
        ) : (
          <div>
            <b>{HOW[app.method]}</b>
            <p>We don't log in or send anything for you. Once it's in, enter the receipt below.{w && !cta ? ` Address: ${w}.` : ""}</p>
          </div>
        )}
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
                {d.state === "drafted" && d.file ? <Button className="td-btn is-small" onClick={() => void download(dir, d, i + 1)}>Download</Button> : <span className="td-label" style={{ color: REVIEW[review(deal, d)].color }}>{REVIEW[review(deal, d)].label}</span>}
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
    </>
  )
}

/** Submit: on a portal, the agent does it with you in the loop (POST /v1/tenders/{id}/submit); the guided manual path stays below. */
function Submit({ deal, app, title, dir }: { deal: Deal; app: Application; title: string; dir: string }) {
  const { submit, reload } = useStore()
  const [busy, setBusy] = useState(false)
  const [started, setStarted] = useState<string>()
  const { run, lost, refresh } = useRun(deal.submitted_at ? undefined : deal.submit_run, 3000, reload)
  const s = deal.submission
  if (deal.submitted_at || s?.status === "submitted") return <Done deal={deal} />

  const live = !lost && isLive(run)
  if (busy || live || (started && started === deal.submit_run && !run && !lost)) return <Live id={deal.submit_run ?? started} run={live ? run : null} onAnswered={refresh} />

  const agent = app.method === "portal"
  const blocked = agent ? agentBlockReason(deal) : undefined
  const start = () => {
    setBusy(true)
    submit(deal.id).then((r) => {
      if (r.agent === "started" && r.run) setStarted(r.run.id)
      else toast.error(r.agent === "offline" ? "The agent is not connected yet. Submit it yourself below." : "The agent didn't answer. Try again in a minute.")
    }, (e) => {
      toast.error(e instanceof Error ? e.message : "Could not start the agent.")
      if (e instanceof ApiError && e.status === 409) void reload()
    })
      .finally(() => setBusy(false))
  }
  // Why the last run ended without a receipt: the agent's own note first.
  const why = s ? { title: s.status === "stopped" ? "The agent stopped before submitting" : "The agent couldn't submit it", text: s.notes }
    : lost === "gone" ? { title: "The agent restarted and lost this run", text: "Check the portal before you try again: it may have got part of the way." }
    : lost === "offline" ? { title: "Can't reach the agent right now", text: "Check the portal, then try again or submit it yourself." }
    : run?.status === "failed" ? { title: "The agent stopped", text: run.errors?.[0] ?? "" }
    : run?.status === "done" ? { title: "The agent finished", text: "Its report should show up here in a moment. Check the portal if it doesn't." }
    : null
  return (
    <Win title="submit" lead>
      {agent && why && (
        <div className="ap-outcome">
          <Sq color="#a1a1a1" />
          <div><b>{why.title}</b>{why.text && <Md text={why.text} />}</div>
        </div>
      )}
      {agent && (
        <div className="ap-submit-head">
          <div>
            <b>Let the agent submit it</b>
            <p>{blocked ?? "It opens the portal, uploads the approved files in order and fills in the form. It asks you here for the login, any code and a final yes. Your login is used for this run only and never saved."}</p>
          </div>
          <Button className="td-btn is-primary" disabled={!!blocked} onClick={start}>{why ? "Let the agent try again" : "Let the agent submit"}</Button>
        </div>
      )}
      {isApproved(deal) && <Manual deal={deal} app={app} title={title} dir={dir} alt={agent} />}
    </Win>
  )
}

export default function ApplicationPage({ id }: { id: string }) {
  const { tenders, deals, reload, apply, approve, approveAll } = useStore()
  const t = tenders.find((x) => x.id === id)
  const deal = deals.find((d) => d.tenderId === id)
  const app = deal?.application ?? null
  const { run } = useRun(deal && !deal.application ? deal.run : undefined, 5000, reload)
  const [pick, setPick] = useState<number | null>(null)
  const [asking, setAsking] = useState(false)
  const [change, setChange] = useState("")
  const [busy, setBusy] = useState(false)

  // Open the first draft that waits for review, else the first document.
  const docs = app?.docs ?? []
  const first = deal ? docs.findIndex((d) => ["drafted", "changed", "missing", "reapprove"].includes(review(deal, d))) : -1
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
        <Crumbs trail={[["Deals", "#/deals"], [t.title, `#/tenders/${t.id}`], ["Application"]]} />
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
            {deal.run && <Activity follow={`run:${deal.run}`} steps={10} live={!failed && !done} />}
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
          <div><dt>Approved</dt><dd>{p.approved} of {p.drafts}<small>{p.open ? `${p.open} document${p.open > 1 ? "s" : ""} to provide` : "Nothing else needed from you"}</small></dd></div>
        </dl>
        <Next deal={deal} docs={docs} onPick={(i) => { setPick(i); setAsking(false); requestAnimationFrame(() => document.querySelector(".ap-reader")?.scrollIntoView({ block: "nearest", behavior: "smooth" })) }} />
      </section>

      {(isApproved(deal) || deal.submit_run || deal.submitted_at || deal.submission?.status === "submitted") && (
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
                ? <span className="td-label !text-[#000114]">Approved {dateLong(deal.approved_at!)}</span>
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
            {doc.state === "needs-you" ? <Provide deal={deal} doc={doc} /> : (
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
                    {state !== "approved" && state !== "missing" && <Button className="td-btn is-small is-go" disabled={readable && !text} onClick={() => void approve(deal.id, doc.file!).catch(() => {})}>Approve</Button>}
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
