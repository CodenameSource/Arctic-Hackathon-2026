import { Pencil } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { api } from "../api"
import { Md } from "../components/Md"
import { OrgMark } from "../components/OrgMark"
import { Meter, Px, Sq, Win } from "../ds"
import { useStore } from "../store"

/** profile.md → section id → markdown (the API's format: one `## <id>` block per section). */
const sectionsOf = (md: string) => new Map(md.split(/^## +/m).slice(1).map((p) => {
  const nl = p.indexOf("\n")
  return [(nl < 0 ? p : p.slice(0, nl)).trim().toLowerCase(), nl < 0 ? "" : p.slice(nl + 1).trim()] as const
}))

const STATUS = { done: "Done", partial: "Partial", missing: "Missing" } as const

/** The company's picture: upload or remove it here, or let an agent set it. Without one the app shows the name's first letter. */
function Picture() {
  const { me, reload } = useStore()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  if (!me) return null
  const send = async (file: File | null) => {
    if (input.current) input.current.value = ""
    if (file && file.size > 2 * 1024 * 1024) return void toast.error("The picture can be up to 2 MB.")
    setBusy(true)
    try {
      await api("/v1/profile/picture", file ? { method: "PUT", body: file, headers: { "content-type": file.type || "application/octet-stream" } } : { method: "DELETE" })
      await reload()
      toast.success(file ? "Picture updated." : "Picture removed.")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the picture.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="ap-picture">
      <OrgMark name={me.org.name} picture={me.org.picture} className="is-large" />
      <div className="ap-picture-actions">
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) void send(file) }} />
        <button type="button" className="td-link" disabled={busy} onClick={() => input.current?.click()}>{me.org.picture ? "Change picture" : "Add a picture"}</button>
        {me.org.picture && <button type="button" className="td-link" disabled={busy} onClick={() => void send(null)}>Remove</button>}
        <span className="td-muted !text-[12px]">PNG, JPEG or WebP, up to 2 MB</span>
      </div>
    </div>
  )
}

/** The company name, with a pen to rename it in place. Enter or leaving the field saves, Escape cancels. */
function Name() {
  const { me, reload } = useStore()
  const [draft, setDraft] = useState<string | null>(null)
  // The new name shows at once while it saves; a failed save reopens the field with it.
  const [saving, setSaving] = useState<string | null>(null)
  // Enter and Escape both leave the field; only a blur saves, so a save never runs twice.
  const cancel = useRef(false)
  if (!me) return null
  const save = async () => {
    const name = draft?.trim() ?? ""
    setDraft(null)
    if (!name || name === me.org.name) return
    setSaving(name)
    try {
      await api("/v1/org", { method: "PATCH", json: { name } })
      await reload()
      toast.success("Company renamed.")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not rename the company.")
      setDraft(name)
    } finally {
      setSaving(null)
    }
  }
  if (draft !== null) return (
    <input autoFocus className="ap-h1 ap-name-input" value={draft} maxLength={120} aria-label="Company name"
      onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (cancel.current) { cancel.current = false; setDraft(null) } else void save() }}
      onKeyDown={(e) => { if (e.key === "Escape") cancel.current = true; if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur() }} />
  )
  return (
    <div className="ap-name">
      <h1 className="ap-h1">{saving ?? me.org.name}</h1>
      <button type="button" disabled={saving !== null} onClick={() => setDraft(me.org.name)} title="Rename the company" aria-label="Rename the company"
        className="inline-flex size-8 shrink-0 items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--g1)] hover:text-current">
        <Pencil size={18} />
      </button>
    </div>
  )
}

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
          <Picture />
          <span className="td-label">Profile · filled by your agent</span>
          <Name />
        </div>
        <div className="ap-progress">
          <div className="flex justify-between text-[13px]"><span className="td-muted !text-[13px]">Profile complete</span><span className="font-mono">{me.progress.done} / {me.progress.required}</span></div>
          <Meter value={me.progress.done} max={me.progress.required} segments={30} />
          {me.next && (
            <div className="ap-missing">
              <span className="inline-flex items-center gap-2 text-[13px]"><Sq color="#f25410" />{open ? `${open.id}: ${open.why ?? "missing"}` : me.next.say.split(".")[0]}</span>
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
