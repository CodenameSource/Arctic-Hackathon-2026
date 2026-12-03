import { useEffect, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { api } from "../api"
import { Meter, Px, Sq, Win } from "../ds"
import { useStore } from "../store"

/** profile.md → section id → markdown (the API's format: one `## <id>` block per section). */
const sectionsOf = (md: string) => new Map(md.split(/^## +/m).slice(1).map((p) => {
  const nl = p.indexOf("\n")
  return [(nl < 0 ? p : p.slice(0, nl)).trim().toLowerCase(), nl < 0 ? "" : p.slice(nl + 1).trim()] as const
}))

/** Just enough markdown for what agents write: ### headings, - bullets, paragraphs, **bold**. React escapes the rest. */
function Md({ text }: { text: string }) {
  const inline = (s: string) => s.split(/\*\*(.+?)\*\*/g).map((x, i) => i % 2 ? <b key={i}>{x}</b> : x)
  const blocks: React.ReactNode[] = []
  let items: string[] = []
  const flush = () => { if (items.length) blocks.push(<ul key={blocks.length} className="td-bullets">{items.map((x, i) => <li key={i}>{inline(x)}</li>)}</ul>); items = [] }
  for (const line of text.split("\n")) {
    const l = line.trim()
    if (/^[-*] /.test(l)) { items.push(l.slice(2)); continue }
    flush()
    if (!l) continue
    blocks.push(/^#{1,6} /.test(l) ? <b key={blocks.length} className="ap-md-h">{inline(l.replace(/^#+ /, ""))}</b> : <p key={blocks.length}>{inline(l)}</p>)
  }
  flush()
  return <div className="ap-md">{blocks}</div>
}

const STATUS = { done: "Done", partial: "Partial", missing: "Missing" } as const

export default function Profile() {
  const { me } = useStore()
  const [md, setMd] = useState<string | null>(null)
  const [terms, setTerms] = useState<string | null>(null)
  useEffect(() => {
    api<string>("/v1/files/profile.md").then(setMd, () => setMd(""))
    api<string>("/v1/files/search-terms.md").then(setTerms, () => setTerms(""))
  }, [me])
  if (!me) return null

  const content = sectionsOf(md ?? "")
  const open = me.sections.find((s) => s.required && s.status !== "done")
  const ask = () => {
    navigator.clipboard?.writeText(`Update our Crispy Tenders profile: ${me.next?.say ?? "check it is complete and current"} Follow ${window.location.origin}/setup.md.`).catch(() => {})
    toast.success("Prompt copied. Paste it into your agent.")
  }
  return (
    <>
      <section className="ap-head">
        <div>
          <span className="td-label">Profile · filled by your agent</span>
          <h1 className="ap-h1">{me.org.name}</h1>
        </div>
        <div className="ap-progress">
          <div className="flex justify-between text-[13px]"><span className="td-muted !text-[13px]">Profile complete</span><span className="font-mono">{me.progress.done} / {me.progress.required}</span></div>
          <Meter value={me.progress.done} max={me.progress.required} segments={30} />
          {me.next && (
            <div className="ap-missing">
              <span className="inline-flex items-center gap-2 text-[13px]"><Sq color="#ff9f0a" />{open ? `${open.id}: ${open.why ?? "missing"}` : me.next.say.split(".")[0]}</span>
              <Button className="td-btn is-small" onClick={ask}>Ask my agent</Button>
            </div>
          )}
        </div>
      </section>

      <section className="ap-section ap-profile">
        {me.sections.map((s) => (
          <Win key={s.id} title={`${s.id}.md`} status={s.status === "done" ? undefined : `${STATUS[s.status]}${s.why ? ` · ${s.why}` : ""}${s.required ? "" : " · optional"}`}>
            {md === null ? <p className="td-muted !text-[14px]">Loading…</p>
              : content.get(s.id) ? <Md text={content.get(s.id)!} />
              : <p className="td-muted !text-[14px]">Your agent hasn't written this yet.</p>}
          </Win>
        ))}

        <Win title="search-terms.md" status="Derived by the agent from your profile" className="ap-span-2">
          {terms ? <Md text={terms.replace(/^# .*\n/, "")} /> : <p className="td-muted !text-[14px]">{terms === null ? "Loading…" : "The agent writes these on its first search."}</p>}
        </Win>

        <Win title="documents" status="Your agent uploads these. Nothing leaves without your OK." className="ap-span-2">
          <ul className="ap-list">
            {me.documents.map((d) => (
              <li key={d.id}>
                <span className="inline-flex items-center gap-3"><Px icon="doc" size={16} /><code className="text-[13px]">{d.name}</code></span>
                <span className="td-label">{d.kind.replace(/_/g, " ")}</span>
              </li>
            ))}
            {me.documents.length === 0 && <li><span className="td-muted !text-[14px]">No documents yet. Certificates, annual reports and register extracts help with requirements.</span></li>}
          </ul>
        </Win>
      </section>
    </>
  )
}
