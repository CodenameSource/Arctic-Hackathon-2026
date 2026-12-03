import { useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { type Req } from "../data"
import { Fit, Meter, Px, Sq, Starburst, TextLink, Win } from "../ds"
import { useStore } from "../store"
import { counts, dateLong, deadline, go, isClosed, money, STATE, tenderById } from "../tenders"

export default function TenderPage({ id }: { id: string }) {
  const t = tenderById(id)
  const { deals, apply } = useStore()
  const [busy, setBusy] = useState<string | null>(null)
  const [done, setDone] = useState<string[]>([])
  const [applying, setApplying] = useState(false)
  const [contact, setContact] = useState("")      // survives Esc: lives here, not in the dialog
  const [confirmed, setConfirmed] = useState(false)

  if (!t) return (
    <section className="ap-section">
      <div className="td-empty"><Px icon="doc" size={36} /><b>Tender not found</b><TextLink href="#/">Back to tenders</TextLink></div>
    </section>
  )

  const c = counts(t), closed = isClosed(t)
  const deal = deals.find((d) => d.tenderId === t.id)
  const open = t.reqs.filter((r) => r.state !== "met" && !done.includes(r.name))

  const act = (r: Req) => {
    setBusy(r.name)
    const work = new Promise((res) => setTimeout(res, 1600)).then(() => { setBusy(null); if (r.action?.auto) setDone((d) => [...d, r.name]) })
    toast.promise(work, r.action?.auto
      ? { loading: `${r.action.label}: ${r.name}…`, success: "Done. It is in your documents.", error: "Try again" }
      : { loading: "Looking for options…", success: "3 options are in your inbox and on WhatsApp", error: "Try again" })
  }
  const submit = () => {
    apply(t.id); setApplying(false); setContact(""); setConfirmed(false)
    toast.success("The agent is preparing your application", { action: { label: "Open deals", onClick: () => go("/deals") } })
  }

  return (
    <>
      <section className="ap-head is-tender">
        <div>
          <a href="#/" className="ap-back">← Tenders</a>
          <span className="td-label">{t.buyer} · {t.country} · {t.type}</span>
          <h1 className="ap-h1">{t.title}</h1>
        </div>
      </section>

      <section className="ap-section !pt-0">
        <dl className="td-specs ap-facts">
          <div><dt>Value</dt><dd>{money(t)}{t.valueNote && <small>{t.valueNote}</small>}</dd></div>
          <div><dt>Deadline</dt><dd>{deadline(t)}<small>{dateLong(t.deadline)}{t.deadlineNote ? ` · ${t.deadlineNote}` : ""}</small></dd></div>
          <div><dt>Fit</dt><dd><Fit value={t.fit} /><small>{t.fit} of 5</small></dd></div>
          <div><dt>Chance</dt><dd>{closed ? "—" : `${t.chance}%`}<small>If you close the open items</small></dd></div>
          <div><dt>Effort to qualify</dt><dd>{closed ? "—" : t.effort}<small>{open.length ? `${open.length} open item${open.length > 1 ? "s" : ""}` : "Nothing open"}</small></dd></div>
        </dl>
      </section>

      <section className="ap-section ap-tender-grid">
        <Win title={`requirements · ${t.reqs.length}`} status={`${c.met + done.length} met · ${c.likely - done.filter((n) => t.reqs.find((r) => r.name === n)?.state === "likely").length} likely · ${c.hard} hard`}>
          <div className="flex items-center gap-3">
            <Meter value={c.met + done.length} max={t.reqs.length} segments={t.reqs.length * 4} />
            <span className="font-mono text-[12px]">{c.met + done.length} / {t.reqs.length} met</span>
          </div>
          <ul className="td-reqs ap-reqs">
            {t.reqs.map((r) => {
              const ok = r.state === "met" || done.includes(r.name)
              const st = ok ? STATE.met : STATE[r.state]
              return (
                <li key={r.name}>
                  <Sq color={st.color} />
                  <div>
                    <b>{r.name}</b>
                    <small>{ok && r.state !== "met" ? "Done by the agent" : r.note}</small>
                  </div>
                  <span className="ap-effort">{ok ? "" : r.effort}</span>
                  {ok ? <span className="td-label !text-[#34c759]">Met</span>
                    : r.action && !closed ? (
                      <Button className={r.action.auto ? "td-btn is-small is-go" : "td-btn is-small"} disabled={busy === r.name} onClick={() => act(r)}>
                        {busy === r.name ? <Starburst /> : r.action.label}
                      </Button>
                    ) : <span className="td-label" style={{ color: st.color }}>{st.label}</span>}
                </li>
              )
            })}
          </ul>
        </Win>

        <div className="grid content-start gap-8">
          <Win title="apply" lead={deal?.stage === "preparing" && !deal.ready}
            status={closed ? "This tender is closed" : deal ? "You applied. Track it on the deal board." : "The agent prepares everything. You submit."}>
            {closed ? (
              <p className="td-muted !text-[14px]">Closed on {dateLong(t.deadline)}. We watch for the award and the next round.</p>
            ) : deal ? (
              <>
                <p className="!text-[15px]">{deal.stage === "preparing" ? (deal.ready ? "Application ready for your review." : "The agent is preparing your application.") : `Status: ${deal.stage}.`}</p>
                <Button className="td-btn is-outline" onClick={() => go("/deals")}>Open deal board</Button>
              </>
            ) : (
              <>
                <p className="!text-[15px]">{open.length ? `${open.length} item${open.length > 1 ? "s" : ""} still open. The agent closes the ones it can before the deadline.` : "You meet every requirement."}</p>
                <Button className="td-btn is-primary" onClick={() => setApplying(true)}>Apply</Button>
              </>
            )}
          </Win>

          <Win title="why-it-fits.md">
            <ul className="td-bullets">{t.why.map((w) => <li key={w}>{w}</li>)}</ul>
          </Win>

          <Win title="people" status="Public information only">
            <ul className="ap-people">
              {t.people.map((p) => (
                <li key={p.role + p.org}>
                  <span className="ap-node" aria-hidden />
                  <div><b>{p.role}</b><small>{p.org}</small><small className="ap-how">{p.how}</small></div>
                </li>
              ))}
            </ul>
          </Win>

          <TextLink href={t.source.url}>Open the notice · {t.source.name}</TextLink>
        </div>
      </section>

      <Dialog open={applying} onOpenChange={(o) => { if (!o) setApplying(false) }}>
        <DialogContent className="sm:max-w-md">
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (confirmed) submit() }}>
            <DialogHeader>
              <DialogTitle>Apply to {t.buyer}</DialogTitle>
              <DialogDescription>{t.title}. The agent prepares the documents. You review and submit.</DialogDescription>
            </DialogHeader>
            <div className="flex items-center justify-between border border-[#e7e7e7] px-3 py-2.5 text-sm">
              <span>{c.met + done.length} of {t.reqs.length} requirements met</span>
              <span className="font-mono text-[12px]">{money(t)} · {deadline(t)}</span>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ap-contact">Contact person for the buyer</Label>
              <Input id="ap-contact" placeholder="Name and email" value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="off" />
            </div>
            <label className="flex items-start gap-3 text-sm"><Checkbox checked={confirmed} onCheckedChange={(v) => setConfirmed(!!v)} className="td-check mt-0.5" /> Our profile and documents are up to date</label>
            <DialogFooter>
              <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
              <Button type="submit" disabled={!confirmed} className="bg-[#2f0ac2] text-white hover:bg-[#6244f2]">Start application</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
