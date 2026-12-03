import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { COMPANY, MARKETS } from "../data"
import { Meter, Px, Sq, Tag, Win } from "../ds"

const SECTIONS = 10
const FILLED = 9

export default function Profile() {
  const ask = () => {
    navigator.clipboard?.writeText(`Add a reference for a public buyer to our Tendora profile (${COMPANY.missing}).`).catch(() => {})
    toast.success("Prompt copied. Paste it into your agent.")
  }
  return (
    <>
      <section className="ap-head">
        <div>
          <span className="td-label">Profile · filled by your agent</span>
          <h1 className="ap-h1">{COMPANY.name}</h1>
        </div>
        <div className="ap-progress">
          <div className="flex justify-between text-[13px]"><span className="td-muted !text-[13px]">Profile complete</span><span className="font-mono">{FILLED} / {SECTIONS}</span></div>
          <Meter value={FILLED} max={SECTIONS} segments={30} />
          <div className="ap-missing">
            <span className="inline-flex items-center gap-2 text-[13px]"><Sq color="#ff9f0a" />Missing: {COMPANY.missing}</span>
            <Button className="td-btn is-small" onClick={ask}>Ask my agent</Button>
          </div>
        </div>
      </section>

      <section className="ap-section ap-profile">
        <Win title="company.md" status="Last update by your agent: 2 min ago">
          <dl className="ap-kv">
            <div><dt>Name</dt><dd>{COMPANY.name}</dd></div>
            <div><dt>Website</dt><dd><a className="underline" href={`https://${COMPANY.site}`}>{COMPANY.site}</a></dd></div>
            <div><dt>Headquarters</dt><dd>{COMPANY.hq}</dd></div>
            <div><dt>Founded</dt><dd>{COMPANY.founded}</dd></div>
          </dl>
        </Win>

        <Win title="offer.md">
          <ul className="td-bullets">{COMPANY.offer.map((o) => <li key={o}>{o}</li>)}</ul>
          <div>
            <span className="td-label mb-2">Contracts wanted</span>
            <div className="ap-tags">{COMPANY.contracts.map((c) => <span key={c} className="ap-chip">{c}</span>)}</div>
          </div>
        </Win>

        <Win title="search-terms.md" lead status="Derived by the agent from your profile. Edit any time." className="ap-span-2">
          <div className="grid gap-5 md:grid-cols-3">
            <div>
              <span className="td-label mb-2">Terms</span>
              <div className="ap-tags">{COMPANY.terms.map((t) => <span key={t} className="ap-chip is-on">{t}</span>)}</div>
            </div>
            <div>
              <span className="td-label mb-2">CPV codes</span>
              <ul className="ap-codes">{COMPANY.cpv.map(([code, name]) => <li key={code}><code>{code}</code>{name}</li>)}</ul>
            </div>
            <div>
              <span className="td-label mb-2">Markets</span>
              <div className="ap-tags">{MARKETS.map((m) => <span key={m.id} className="ap-chip">{m.name}</span>)}</div>
              <span className="td-label mb-2 mt-4">Excluded</span>
              <div className="ap-tags">{COMPANY.excluded.map((x) => <span key={x} className="ap-chip is-off">{x}</span>)}</div>
            </div>
          </div>
        </Win>

        <Win title="references.md" status={`${COMPANY.references.length} references · none for a public buyer yet`}>
          <ul className="ap-list">
            {COMPANY.references.map((r) => <li key={r.name}><div><b>{r.name}</b><small>{r.what}</small></div><span className="font-mono text-[12px]">{r.since}</span></li>)}
          </ul>
        </Win>

        <Win title="finance.md">
          <ul className="ap-list">
            {COMPANY.finance.map(([k, v, when]) => <li key={k}><div><b>{v}</b><small>{k}</small></div><span className="font-mono text-[12px]">{when}</span></li>)}
          </ul>
        </Win>

        <Win title="certificates.md">
          <div className="ap-certs">{COMPANY.certificates.map((c) => <span key={c}><Px icon="cert" size={18} />{c}</span>)}</div>
        </Win>

        <Win title="documents" status="Your agent uploads these. Nothing leaves without your OK.">
          <ul className="ap-list">
            {COMPANY.documents.map((d) => (
              <li key={d.file}>
                <span className="inline-flex items-center gap-3"><Px icon="doc" size={16} /><code className="text-[13px]">{d.file}</code></span>
                {d.state === "old" ? <Tag tone="line">Renew</Tag> : <span className="td-label !text-[#34c759]">OK</span>}
              </li>
            ))}
          </ul>
        </Win>
      </section>
    </>
  )
}
