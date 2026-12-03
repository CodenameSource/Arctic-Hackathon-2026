import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { BuyerMapPage, BuyerMapSection, Evidence, RequirementEvidence } from "../components/BuyerMap"
import { partnersLink, useBuyerMap } from "../buyer-map"
import { type Req } from "../data"
import { Fit, Flag, Meter, Px, Starburst, TextLink, Win } from "../ds"
import { askAgent } from "../api"
import { appPath, isApproved, progress } from "../application"
import { useStore } from "../store"
import { counts, dateLong, deadline, go, isClosed, money, STATE } from "../tenders"

export default function TenderPage({ id, view, showPeople }: { id: string; view?: string; showPeople?: boolean }) {
  const { deals, apply, tenders, reload, paywall, gate } = useStore()
  const t = tenders.find((x) => x.id === id)
  const buyerMap = useBuyerMap(t?.id)
  useEffect(() => {
    if (!showPeople || view) return
    const heading = document.getElementById("buyer-map-heading")
    heading?.focus({ preventScroll: true })
    heading?.scrollIntoView({ block: "start" })
  }, [showPeople, view])
  const [busy, setBusy] = useState<string | null>(null)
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

  if (view) return <BuyerMapPage tender={t} model={buyerMap} view={view} />

  const c = counts(t), closed = isClosed(t)
  const deal = deals.find((d) => d.tenderId === t.id)
  const prog = deal?.application ? progress(deal) : null
  const requirement = buyerMap.map?.requirement
  const open = t.reqs.filter((r) => r.state !== "met")
  const completed = t.reqs.filter((r) => r.state === "met")
  const featured = requirement && open.find((r) => r.name.toLowerCase() === requirement.name.toLowerCase())
  const ordered = featured ? [featured, ...open.filter((r) => r !== featured)] : open
  const canFindPartner = (r: Req) => !closed && (buyerMap.map?.partners.length ?? 0) > 0
    && (r === featured || /^find a partner$/i.test(r.action?.label ?? ""))

  const file = `tenders/${t.id}/tender.md`
  const act = (r: Req) => {
    if (gate()) return
    setBusy(r.name)
    askAgent(`${r.action?.label ?? "Help with"}: the requirement "${r.name}" of the tender in ${file}. Put any document you draft in tenders/${t.id}/drafts/, update the requirement in ${file} if its state changes, and tell me in two sentences what you did or what you need from me.`,
      `${r.action?.label ?? "Asking the agent"}: ${r.name}…`)
      .then(() => reload(), () => {}).finally(() => setBusy(null))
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

  return (
    <>
      <section className="ap-head is-tender bm-tender-head">
        <div>
          <a href="#/" className="ap-back">← Tenders</a>
          <span className="td-label inline-flex items-center gap-1.5">{t.buyer} · <Flag code={t.country} />{t.country} · {t.type}</span>
          <h1 className="ap-h1">{t.title}</h1>
          {t.titleOriginal && <p className="td-muted mt-2 !text-[15px]">{t.titleOriginal}</p>}
        </div>
      </section>

      <section className="ap-section !pt-0">
        <dl className="td-specs ap-facts bm-facts">
          <div><dt>Value</dt><dd>{money(t)}{t.valueNote && <small>{t.valueNote}</small>}</dd></div>
          <div><dt>Deadline</dt><dd>{deadline(t)}<small>{dateLong(t.deadline)}{t.deadlineNote ? ` · ${t.deadlineNote}` : ""}</small></dd></div>
          <div><dt>Fit</dt><dd><Fit value={t.fit} /><small>{t.fit} of 5</small></dd></div>
          <div><dt>Chance to win</dt><dd>{closed ? "—" : `${t.chance}%`}<small>{t.odds?.basis ?? "If you close the open items"}</small></dd></div>
          <div><dt>Work to qualify</dt><dd>{closed ? "—" : t.effort}<small>{open.length ? `${open.length} open item${open.length > 1 ? "s" : ""}` : "Nothing open"}</small></dd></div>
        </dl>
      </section>

      <section className="ap-section ap-tender-grid bm-tender-grid">
        <Win title={`requirements · ${c.met} / ${t.reqs.length} met`}>
          {ordered.length > 0 && <ul className="td-reqs ap-reqs">
            {ordered.map((r) => {
              const st = STATE[r.state]
              return (
                <li key={r.name}>
                  <i className="ap-state" style={{ background: st.color, color: st === STATE.likely ? "#000114" : undefined }} aria-label={st.label}>{st.glyph}</i>
                  <div className="bm-req-name">
                    <b>{r.name}</b>
                    <small>{r.note}</small>
                    {r === featured && requirement && <RequirementEvidence requirement={requirement} />}
                  </div>
                  <span className="ap-effort">{r === featured ? "" : r.effort}</span>
                  {!closed ? canFindPartner(r)
                    ? <a className="bm-link bm-strong" href={partnersLink(t.id)}>Find a partner</a>
                    : <Button className={r.action?.auto ? "td-btn is-small is-go" : "td-btn is-small"} disabled={busy === r.name} onClick={() => act(r)}>
                        {busy === r.name ? <Starburst /> : r.action?.label ?? "Ask agent"}
                      </Button>
                    : <span className="td-label" style={{ color: st.color }}>{st.label}</span>}
                </li>
              )
            })}
          </ul>}
          {completed.length > 0 && <details className="bm-done"><summary>{completed.length} completed requirement{completed.length === 1 ? "" : "s"}</summary>
            <ul className="td-reqs ap-reqs">
              {completed.map((r) => <li key={r.name}>
                <i className="ap-state" style={{ background: STATE.met.color }} aria-hidden>{STATE.met.glyph}</i>
                <div><b>{r.name}</b><small>{r.note}</small></div>
                <span className="td-label !text-[#000114]">Met</span>
              </li>)}
            </ul>
          </details>}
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

          {t.source.url && <div><Evidence source={{ label: `Open notice · ${t.source.name}`, url: t.source.url }} /></div>}
        </div>
      </section>

      <BuyerMapSection tender={t} model={buyerMap} partnerShortcut={ordered.some(canFindPartner)} />
      {!buyerMap.map && !!t.people?.length && <details className="bm-history">
        <summary>Roles from the tender brief</summary>
        <ul className="ap-people">{t.people.map((p) => <li key={p.role + p.org}>
          <span className="ap-node" aria-hidden /><div><b>{p.role}</b><small>{p.org}</small><small className="ap-how">{p.how}</small></div>
        </li>)}</ul>
      </details>}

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
