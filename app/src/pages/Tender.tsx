import BuyerDocumentsPage, { BuyerDocumentsRequirements, useBuyerDocuments, matchingBuyerForm } from "./BuyerDocuments"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { BuyerMapPage, BuyerMapSection, RequirementEvidence } from "../components/BuyerMap"
import { partnersLink, useBuyerMap } from "../buyer-map"
import { Md } from "../components/Md"
import { TenderSummary } from "../components/TenderSummary"
import ChemnitzFormReview, { chemnitzFormPath, chemnitzFormSection, supportsChemnitzForm } from "./ChemnitzFormReview"
import { type Req } from "../data"
import { Flag, Meter, Px, Starburst, TextLink, Win } from "../ds"
import { api, ApiError, filePath } from "../api"
import { askAgent } from "../ask"
import { useActivity } from "../activity"
import { AgentNote } from "../components/AgentNote"
import { appPath, isApproved, progress } from "../application"
import { useStore } from "../store"
import { counts, dateLong, deadline, go, isClosed, money, STATE } from "../tenders"

const draftActions = new Set(["Fill it for me", "Draft it", "Prepare it"])

async function readDraft(path: string) {
  try {
    const text = await api<unknown>(filePath(path))
    return typeof text === "string" && text.trim() ? text : null
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  }
}

export default function TenderPage({ id, view, showPeople, formSection, buyerOriginal }: { id: string; view?: string; showPeople?: boolean; formSection?: string; buyerOriginal?: string }) {
  const { deals, apply, tenders, reload, paywall, gate, me } = useStore()
  const t = tenders.find((x) => x.id === id)
  const buyerMap = useBuyerMap(t?.id)
  const {state: buyerDocuments} = useBuyerDocuments(t, me?.org.id)
  useEffect(() => {
    if (!showPeople || view) return
    const heading = document.getElementById("buyer-map-heading")
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: "start" })
  }, [showPeople, view])
  const [busy, setBusy] = useState<string | null>(null)
  const [unavailable, setUnavailable] = useState<string[]>([])
  const [review, setReview] = useState<{ name: string; text: string } | null>(null)
  const reviewTrigger = useRef<HTMLButtonElement>(null)
  const activity = useActivity()
  const reqRef = (r: Req) => `req:${id}:${r.name}`
  const asking = (r: Req) => activity.some((a) => a.ref === reqRef(r) && a.status === "working")
  // The Apply draft survives Esc (it lives here, not in the dialog) and the trip to CREEM checkout (sessionStorage).
  const [draft] = useState(() => { try { const d = JSON.parse(sessionStorage.getItem("ct.apply") ?? "null"); return d?.id === id ? d : null } catch { return null } })
  const [applying, setApplying] = useState<boolean>(!!draft?.open)
  const [contact, setContact] = useState<string>(draft?.contact ?? "")
  const [confirmed, setConfirmed] = useState<boolean>(!!draft?.confirmed)
  useEffect(() => sessionStorage.setItem("ct.apply", JSON.stringify({ id, open: applying, contact, confirmed })), [id, applying, contact, confirmed])

  if (!t) return (
    <section className="ap-section">
      <div className="td-empty"><Px icon="doc" size={36} /><b>Tender not found</b><TextLink href="#/">Back to tenders</TextLink></div>
    </section>
  )

  const officialForm = supportsChemnitzForm(t)
  if (view === "official-form") return officialForm && !buyerOriginal ? <ChemnitzFormReview tender={t} target={formSection} /> : <BuyerDocumentsPage tender={t} orgId={me?.org.id} originalId={buyerOriginal} />
  if (view && view !== "official-form") return <BuyerMapPage tender={t} model={buyerMap} view={view} />

  const c = counts(t), closed = isClosed(t)
  const deal = deals.find((d) => d.tenderId === t.id)
  const prog = deal?.application ? progress(deal) : null
  const requirement = buyerMap.map?.requirement
  const open = t.reqs.filter((r) => r.state !== "met")
  const completed = t.reqs.filter((r) => r.state === "met")
  const featured = requirement && open.find((r) => r.name.toLowerCase() === requirement.name.toLowerCase())
  const ordered = featured ? [featured, ...open.filter((r) => r !== featured)] : open
  const availableDraft = (r: Req) => r.draft && !unavailable.includes(r.draft) ? r.draft : undefined
  const previousDrafts = officialForm ? ordered.flatMap((r) => {
    const path = availableDraft(r)
    return path && chemnitzFormSection(r.name) ? [{ name: r.name, path }] : []
  }) : []
  const canFindPartner = (r: Req) => !closed && (buyerMap.map?.partners.length ?? 0) > 0
    && (r === featured || /^find a partner$/i.test(r.action?.label ?? ""))

  const dir = `tenders/${t.id}/`
  const file = `${dir}tender.md`
  const draftPrompt = (r: Req) => [
    `Prepare a draft for the requirement named ${JSON.stringify(r.name)} in ${file}.`,
    `Use the organisation file tools. Look for an existing Markdown draft for this exact requirement in ${dir}drafts/ and reuse it if you can identify it. Preserve human edits.`,
    `Save the draft with write_file under ${dir}drafts/ and read it back with read_file before handing it off.`,
    "Use only facts supported by the tender and organisation files. Mark each unverified fact with [CONFIRM]. Never assume that exclusion grounds do not apply or confirm, sign or submit anything on the company's behalf.",
    `Once the draft is saved and readable, reread ${file} and add a draft field to that same requirement in its YAML front matter (for example, draft: drafts/declaration.md). Update this field even when eligibility stays open. Preserve the requirement's state, action and other tender content.`,
    "If saving fails, leave the draft reference as it was. Summarize the outcome without file paths.",
  ].join("\n")
  // The turn shows in the notification center and, with its answer, under the requirement (AgentNote).
  const act = async (r: Req) => {
    if (busy || gate() || asking(r)) return
    const label = r.action?.label ?? "Ask agent"
    const drafting = draftActions.has(label)
    try {
      await askAgent(drafting ? draftPrompt(r)
        : `${label}: the requirement "${r.name}" of the tender in ${file}. Put any document you draft in ${dir}drafts/, update the requirement in ${file} if its state changes, and tell me in two sentences what you did or what you need from me.`,
      `${label}: ${r.name}…`, reqRef(r))
    } catch { return } // the notification center says why
    const updated = await reload()
    if (!drafting) return
    // A draft counts once it is saved, linked from the requirement and readable: then "Review draft" opens it.
    setBusy(r.name)
    try {
      if (!updated) throw new Error("Could not check the saved draft. Reload the page to try again.")
      const path = updated.find((t) => t.id === id)?.reqs.find((req) => req.name === r.name)?.draft
      if (!path) throw new Error("No saved draft was found. Try again.")
      if (!(await readDraft(path))) {
        setUnavailable((paths) => [...paths, path])
        throw new Error("No readable draft was found. Try again.")
      }
      setUnavailable((paths) => paths.filter((p) => p !== path))
    } catch (e) {
      toast.error(e instanceof Error && !(e instanceof TypeError) ? e.message : "Could not check the draft. Try again.")
    } finally { setBusy(null) }
  }
  const openDraft = async (name: string, path: string, trigger: HTMLButtonElement) => {
    if (busy) return
    setBusy(name)
    reviewTrigger.current = trigger
    try {
      const text = await readDraft(path)
      if (text) setReview({ name, text })
      else {
        setUnavailable((paths) => [...paths, path])
        toast.error("This draft is unavailable.")
      }
    } catch {
      toast.error("Could not open the draft. Try again.")
    } finally { setBusy(null) }
  }
  const submit = async () => {
    if (gate()) return
    let r
    try { r = await apply(t.id, contact) } catch { return }
    setApplying(false); setContact(""); setConfirmed(false)
    if (r.agent === "started") toast.success("The agent is drafting your application")
    else toast(r.agent === "offline" ? "Added to your deals. The agent is not connected yet." : "Added to your deals. The agent didn't answer: try again from the application.")
    go(appPath(t.id))
  }

  const procedure = t.type.trim()
  const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()
  const titleWords = ` ${normalize(t.title)} `
  const procedureWords = normalize(procedure)
  const aliases = [
    ["rfi", "request for information"], ["rfp", "request for proposal", "request for proposals"],
    ["rfq", "request for quotation", "request for quotes"], ["eoi", "expression of interest"],
    ["pin", "prior information notice"],
  ].find((group) => group.includes(procedureWords)) ?? [procedureWords]
  const showProcedure = procedureWords && !aliases.some((kind) => titleWords.includes(` ${kind} `))
  const originalTitle = t.titleOriginal && normalize(t.titleOriginal) !== normalize(t.title) ? t.titleOriginal : ""

  return (
    <>
      <section className="ap-head is-tender bm-tender-head tender-summary-head">
        <div>
          <a className="td-btn is-small ap-go" href="#/"><span aria-hidden="true">←</span> Tenders</a>
          <h1 className="ap-h1">{t.title}</h1>
          <div className="tender-title-meta">
            <span>{t.buyer}</span>
            <span className="tender-country"><Flag code={t.country} />{t.country}</span>
            {showProcedure && <span className="tender-procedure">{procedure}</span>}
          </div>
          {originalTitle && <p className="td-muted mt-2 !text-[15px]">{originalTitle}</p>}
        </div>
      </section>

      <TenderSummary tender={t} openCount={open.length} closed={closed} />

      <section className="ap-section ap-tender-grid bm-tender-grid">
        <Win title={`requirements · ${c.met} / ${t.reqs.length} met`}>
          {ordered.length > 0 && <ul className="td-reqs ap-reqs">
            {ordered.map((r) => {
              const st = STATE[r.state]
              const path = availableDraft(r)
              const formTarget = officialForm ? chemnitzFormSection(r.name) : undefined
              const original = !formTarget && buyerDocuments.status === "ready" ? matchingBuyerForm(r.name, buyerDocuments.record.documents) : undefined
              return (
                <li key={r.name}>
                  <i className="ap-state" style={{ background: st.color, color: st === STATE.likely ? "#000114" : undefined }} aria-label={st.label}>{st.glyph}</i>
                  <div className="bm-req-name">
                    <b>{r.name}</b>
                    {r.note && <small>{r.note}</small>}
                    {path && <small>{st.label}</small>}
                    {r === featured && requirement && <RequirementEvidence requirement={requirement} />}
                    <AgentNote refKey={reqRef(r)} />
                  </div>
                  <span className="ap-effort">{r === featured ? "" : r.effort}</span>
                  {formTarget ? (
                    <a className="td-btn is-small is-go" href={chemnitzFormPath(t.id, formTarget)}>Review form</a>
                  ) : original?.originalId ? (
                    <a className="td-btn is-small is-go" href={`#/tenders/${t.id}/official-form?original=${original.originalId}`}>Review form</a>
                  ) : path ? (
                      <Button className="td-btn is-small is-go" disabled={busy !== null} aria-busy={busy === r.name}
                        onClick={(e) => void openDraft(r.name, path, e.currentTarget)}>
                        {officialForm ? "Review draft" : "Review internal draft"}
                      </Button>
                    )
                    : !closed && canFindPartner(r)
                      ? <a className="bm-link bm-strong" href={partnersLink(t.id)}>Find a partner</a>
                    : !closed ? (
                      <Button className={r.action?.auto ? "td-btn is-small is-go" : "td-btn is-small is-act"} disabled={busy !== null || asking(r)} aria-busy={busy === r.name || asking(r)}
                        aria-label={r.action?.label ?? "Ask agent"} onClick={() => void act(r)}>
                        {busy === r.name || asking(r) ? <Starburst /> : r.action?.label ?? "Ask agent"}
                      </Button>
                    )
                    : <span className="td-label" style={{ color: st.color }}>{st.label}</span>}
                </li>
              )
            })}
          </ul>}
          {previousDrafts.length > 0 && <details className="bm-done">
            <summary>Previous drafts</summary>
            <ul className="td-reqs ap-reqs">
              {previousDrafts.map(({ name, path }) => <li key={name}>
                <span aria-hidden />
                <div className="bm-req-name"><b>{name}</b></div>
                <span aria-hidden />
                <Button className="td-btn is-small" disabled={busy !== null} aria-busy={busy === name}
                  aria-label={`Review previous draft: ${name}`}
                  onClick={(e) => void openDraft(name, path, e.currentTarget)}>Review draft</Button>
              </li>)}
            </ul>
          </details>}
          {completed.length > 0 && <details className="bm-done"><summary>{completed.length} completed requirement{completed.length === 1 ? "" : "s"}</summary>
            <ul className="td-reqs ap-reqs">
              {completed.map((r) => <li key={r.name}>
                <i className="ap-state" style={{ background: STATE.met.color }} aria-hidden>{STATE.met.glyph}</i>
                <div><b>{r.name}</b><small>{r.note}</small></div>
                <span className="td-label !text-[#000114]">Met</span>
              </li>)}
            </ul>
          </details>}
          {!t.reqs.length && <p className="td-muted">No requirements listed.</p>}
          {!officialForm && <BuyerDocumentsRequirements tender={t} orgId={me?.org.id} allHref={chemnitzFormPath(t.id)} />}
        </Win>

        <div className="grid content-start gap-8">
          <Win title="apply">
            {closed ? (
              <p className="td-muted !text-[14px]">Closed on {dateLong(t.deadline)}. We watch for the award and the next round.</p>
            ) : deal ? (
              <>
                {deal.stage !== "preparing" ? <p className="!text-[15px]">{deal.submitted_at ? `Submitted on ${dateLong(deal.submitted_at)}${deal.reference ? `, reference ${deal.reference}` : ""}.` : `Status: ${deal.stage}.`}</p>
                  : !prog ? <p className="!text-[15px]">The agent is preparing the application. Drafts show up for your review as it writes them.</p>
                  : (
                    <div className="grid gap-2">
                      <Meter value={prog.approved} max={Math.max(prog.drafts, 1)} segments={Math.max(prog.drafts * 4, 4)} />
                      <p className="!text-[15px]">{prog.approved} of {prog.drafts} drafts approved{prog.open ? `, ${prog.open} document${prog.open > 1 ? "s" : ""} to provide` : ""}.</p>
                    </div>
                  )}
                <Button className={deal.stage === "preparing" ? "td-btn is-primary" : "td-btn is-outline"} onClick={() => go(appPath(t.id))}>{deal.stage !== "preparing" ? "Open the application" : isApproved(deal) ? "Submit the application" : "Review the application"}</Button>
              </>
            ) : (
              <>
                <p className="!text-[15px]">{open.length ? `${open.length} open requirement${open.length === 1 ? "" : "s"}` : "You meet every requirement."}</p>
                <Button className="td-btn is-primary" onClick={() => setApplying(true)}>Apply</Button>
              </>
            )}
          </Win>

          <Win title="why-it-fits.md">
            <ul className="td-bullets">{t.why.map((w) => <li key={w}>{w}</li>)}</ul>
          </Win>

        </div>
      </section>

      <BuyerMapSection tender={t} model={buyerMap} partnerShortcut={ordered.some(canFindPartner)} />
      {!buyerMap.map && !!t.people?.length && <details className="bm-history">
        <summary>Roles from the tender brief</summary>
        <ul className="ap-people">{t.people.map((p) => <li key={p.role + p.org}>
          <span className="ap-node" aria-hidden /><div><b>{p.role}</b><small>{p.org}</small><small className="ap-how">{p.how}</small></div>
        </li>)}</ul>
      </details>}

      <Dialog open={!!review} onOpenChange={(open) => { if (!open) setReview(null) }}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl" finalFocus={reviewTrigger} showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>{review?.name}</DialogTitle>
            <DialogDescription>Review the draft and verify each [CONFIRM] item before using it.</DialogDescription>
          </DialogHeader>
          {review && <div className="ap-draft"><Md text={review.text} /></div>}
          <DialogFooter showCloseButton />
        </DialogContent>
      </Dialog>

      <Dialog open={applying && !paywall} onOpenChange={(o) => { if (!o) setApplying(false) }}>
        <DialogContent className="sm:max-w-md">
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (confirmed) void submit() }}>
            <DialogHeader>
              <DialogTitle>Apply to {t.buyer}</DialogTitle>
              <DialogDescription>{t.title}. The agent prepares the documents. You review and submit.</DialogDescription>
            </DialogHeader>
            <div className="flex items-center justify-between border border-[#e7e7e7] px-3 py-2.5 text-sm">
              <span>{c.met} of {t.reqs.length} requirements met</span>
              <span className="font-mono text-[12px]">{money(t)} · {deadline(t)}</span>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ap-contact">Contact person for the buyer</Label>
              <Input id="ap-contact" placeholder="Name and email" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="off" />
            </div>
            <label className="flex items-start gap-3 text-sm"><Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(!!v)} className="td-check mt-0.5" /> Our profile and documents are up to date</label>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={!confirmed} className="bg-[#f25410] text-white hover:bg-[#ff7a3d]">Start application</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
