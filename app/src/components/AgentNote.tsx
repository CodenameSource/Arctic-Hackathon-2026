/* The agent's answer where it was asked: under a requirement, its live step while it works, then what it did and the
   files it wrote, which open in place. From the notification center's list (activity.ts), so it survives a reload. */
import { useEffect, useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { api } from "../api"
import { upsert, useActivity } from "../activity"
import { feed, useLive } from "../live"
import { Md } from "./Md"

const filePath = (path: string) => `/v1/files/${path.split("/").map(encodeURIComponent).join("/")}`
const name = (path: string) => path.split("/").pop() ?? path
/** Org paths in the agent's text, made short: the tender's own files by their path in it. */
const tidy = (s: string) => s.replace(/`?tenders\/[\w-]+\/([^\s`]*[^\s`.,;:)])`?/g, "$1")

/** One org file, read in a dialog. */
function FileView({ path, onClose }: { path: string; onClose: () => void }) {
  const [text, setText] = useState<string | null>()
  useEffect(() => {
    let live = true
    api<unknown>(filePath(path)).then((t) => live && setText(typeof t === "string" ? t : JSON.stringify(t, null, 2)), () => live && setText(null))
    return () => { live = false }
  }, [path])
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-mono text-[13px]">{name(path)}</DialogTitle></DialogHeader>
        {text === undefined ? <p className="td-muted">Loading…</p> : text === null ? <p className="td-muted">Can't open this file.</p>
          : /\.md$/i.test(path) ? <div className="ap-md"><Md text={text} /></div> : <pre className="whitespace-pre-wrap text-[13px]">{text}</pre>}
      </DialogContent>
    </Dialog>
  )
}

function Step({ follow }: { follow: string }) {
  const items = feed(useLive(follow).events).filter((i) => i.kind === "step")
  const last = items[items.length - 1]
  return <span>{last ? last.text : "Starting…"}{items.length > 1 && <em> · step {items.length}</em>}</span>
}

/** The latest turn about `refKey`: working, or its answer until dismissed. */
export function AgentNote({ refKey }: { refKey: string }) {
  const a = useActivity().find((x) => x.ref === refKey)
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<string>()
  if (!a) return null
  if (a.status === "working") return <div className="an-note is-working"><span className="td-label">Agent</span><Step follow={a.follow} /><i className="ap-caret" /></div>
  const text = (a.status === "failed" ? a.error ?? a.reply : a.reply) ?? ""
  return (
    <div className={a.status === "failed" ? "an-note is-failed" : "an-note"}>
      <div className="an-top">
        <span className="td-label">{a.status === "failed" ? "Agent · stopped" : "Agent · done"}</span>
        <button type="button" className="an-x" aria-label="Dismiss" onClick={() => upsert(a.id, { kind: a.kind, ref: undefined, read: true })}>×</button>
      </div>
      <div className={open ? "an-text is-open" : "an-text"}><Md text={tidy(text)} /></div>
      <div className="an-actions">
        {a.files?.map((f) => <button key={f} type="button" className="an-file" onClick={() => setFile(f)}>{name(f)}</button>)}
        {text.length > 220 && <button type="button" className="an-more" onClick={() => setOpen((o) => !o)}>{open ? "Less" : "Read all"}</button>}
      </div>
      {file && <FileView path={file} onClose={() => setFile(undefined)} />}
    </div>
  )
}

