/* The company's documents: upload, arrange in folders, search. The agent reads them when it prepares a bid.
   Folders are paths like "Finance/2025"; "" is the top. Moving a document only changes its folder, never its file. */
import { ChevronRight, MoreHorizontal, Search } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { api } from "../api"
import { KINDS } from "../application"
import { Px, Win } from "../ds"
import { useStore } from "../store"

type Doc = { id: string; name: string; kind: string; folder: string; size: number | null; path: string; created_at: string }
type Listing = { folders: string[]; documents: Doc[] }
/** One question in a dialog: a name to type, or only a yes. */
type Ask = { title: string; text?: string; value?: string; go: string; danger?: boolean; done: (value: string) => Promise<unknown> }

const MAX_FILE = 20 * 1024 * 1024
const ACCEPT = ".pdf,.docx,.xlsx,.png,.jpg,.jpeg,.md,.txt"
// Drags inside the page carry what moves; files from the computer carry "Files".
const DOC_DRAG = "application/x-crispy-document", FOLDER_DRAG = "application/x-crispy-folder"
// Which folders are open in the tree, kept in the browser between visits.
const OPEN_KEY = "ct.documents.open"
const readOpen = () => { try { return new Set<string>(JSON.parse(localStorage.getItem(OPEN_KEY) ?? "[]")) } catch { return new Set<string>() } }

const within = (folder: string, root: string) => !root || folder === root || folder.startsWith(`${root}/`)
const base = (folder: string) => folder.slice(folder.lastIndexOf("/") + 1)
const parent = (folder: string) => folder.includes("/") ? folder.slice(0, folder.lastIndexOf("/")) : ""
const join = (folder: string, name: string) => folder ? `${folder}/${name}` : name
const kindName = (kind: string) => kind.replace(/_/g, " ")
const size = (b: number | null) => b === null ? "" : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
const message = (e: unknown, fallback: string) => e instanceof Error ? e.message : fallback

/** A first guess from the file name; the user can change it from the document's menu. */
function guessKind(name: string) {
  const n = name.toLowerCase()
  return /iso|certif|zertifi|attest/.test(n) ? "certificate"
    : /annual|jahresab|bilan|jaarrek|financial statement/.test(n) ? "annual_report"
    : /register|extract|handelsreg|kbo|kvk|kbis/.test(n) ? "register_extract"
    : /insur|versicher|assur|verzeker/.test(n) ? "insurance"
    : /reference|referenz|référence/.test(n) ? "reference_letter"
    : "other"
}

/** Every word must match the name, kind or folder, as the API's search does. */
const matches = (d: Doc, q: string) => {
  const text = `${d.name} ${kindName(d.kind)} ${d.folder}`.toLowerCase()
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w))
}

export default function Documents() {
  const { reload } = useStore()
  const [list, setList] = useState<Listing | null>(null)
  const [picked, setPicked] = useState("")
  const [expanded, setExpanded] = useState(readOpen)
  const [q, setQ] = useState("")
  const [ask, setAsk] = useState<Ask | null>(null)
  const [uploading, setUploading] = useState(0)
  const [dropOn, setDropOn] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)

  const load = useCallback(() => api<Listing>("/v1/documents").then(setList, (e) => {
    toast.error(message(e, "Could not load your documents."))
    setList((l) => l ?? { folders: [], documents: [] })
  }), [])
  useEffect(() => { void load() }, [load])
  // A folder that was renamed or deleted elsewhere: back to the top.
  const folder = list?.folders.includes(picked) ? picked : ""

  const saveOpen = (next: Set<string>) => { setExpanded(next); localStorage.setItem(OPEN_KEY, JSON.stringify([...next])) }
  const toggle = (f: string) => { const next = new Set(expanded); if (!next.delete(f)) next.add(f); saveOpen(next) }
  /** Going into a folder opens it and the folders above it, so it shows in the tree. */
  const setFolder = (f: string) => {
    setPicked(f)
    const path = f ? f.split("/").map((_, i, a) => a.slice(0, i + 1).join("/")) : []
    if (path.some((p) => !expanded.has(p))) saveOpen(new Set([...expanded, ...path]))
  }

  /** Runs a change, then reads the list again; the store too, since onboarding counts documents. */
  const change = async (run: () => Promise<unknown>, done?: string) => {
    try { await run(); if (done) toast.success(done) }
    catch (e) { toast.error(message(e, "That didn't work. Try again.")) }
    finally { await load(); void reload() }
  }

  const upload = async (files: File[], to = folder) => {
    const fits = files.filter((f) => f.size <= MAX_FILE)
    for (const f of files) if (f.size > MAX_FILE) toast.error(`${f.name}: files can be up to 20 MB.`)
    if (!fits.length) return
    setUploading((n) => n + fits.length)
    let sent = 0
    for (const file of fits) {
      const form = new FormData()
      form.set("file", file); form.set("kind", guessKind(file.name)); form.set("folder", to)
      try { await api("/v1/documents", { body: form, headers: { "idempotency-key": crypto.randomUUID() } }); sent++ }
      catch (e) { toast.error(`${file.name}: ${message(e, "upload failed")}`) }
      finally { setUploading((n) => n - 1) }
    }
    if (sent) toast.success(`${sent === 1 ? fits[0].name : `${sent} documents`} uploaded${to ? ` to ${base(to)}` : ""}.`)
    await load(); void reload()
  }

  const patch = (d: Doc, body: Partial<Doc>, done?: string) => change(() => api(`/v1/documents/${d.id}`, { method: "PATCH", json: body }), done)
  const open = async (d: Doc) => {
    const tab = window.open("", "_blank") // before the await, or the browser blocks it as a popup
    try {
      const { url } = await api<{ url: string | null }>(`/v1/documents/${d.id}`)
      if (!url) throw new Error("The file is missing.")
      if (tab) tab.location.href = url; else window.location.href = url
    } catch (e) { tab?.close(); toast.error(message(e, "Could not open the document.")) }
  }
  const moveFolder = (from: string, to: string) => change(async () => {
    await api("/v1/documents/folders", { method: "PATCH", json: { from, to } })
    if (within(folder, from)) setFolder(to + folder.slice(from.length))
  }, `Moved to ${to}.`)

  const newFolder = (under = folder) => setAsk({
    title: under ? `New folder in ${base(under)}` : "New folder", value: "", go: "Create",
    done: (name) => change(async () => { await api("/v1/documents/folders", { json: { path: join(under, name) } }); setFolder(join(under, name)) }),
  })
  const renameFolder = (f: string) => setAsk({
    title: `Rename ${base(f)}`, value: base(f), go: "Rename",
    done: (name) => name === base(f) ? Promise.resolve() : moveFolder(f, join(parent(f), name)),
  })
  const deleteFolder = (f: string) => setAsk({
    title: `Delete ${base(f)}?`, text: "Only empty folders can be deleted: move or delete their documents first.", go: "Delete", danger: true,
    done: () => change(() => api(`/v1/documents/folders?path=${encodeURIComponent(f)}`, { method: "DELETE" }), "Folder deleted."),
  })
  const renameDoc = (d: Doc) => setAsk({
    title: "Rename document", value: d.name, go: "Rename",
    done: (name) => name === d.name ? Promise.resolve() : patch(d, { name }),
  })
  const deleteDoc = (d: Doc) => setAsk({
    title: `Delete ${d.name}?`, text: "This can't be undone. Your agent can no longer use it in bids.", go: "Delete", danger: true,
    done: () => change(() => api(`/v1/documents/${d.id}`, { method: "DELETE" }), "Document deleted."),
  })

  /** Drop targets: a folder takes files from the computer, documents and other folders. */
  const dropProps = (target: string) => ({
    onDragOver: (e: React.DragEvent) => {
      const t = e.dataTransfer.types
      if (!t.includes("Files") && !t.includes(DOC_DRAG) && !t.includes(FOLDER_DRAG)) return
      e.preventDefault(); e.stopPropagation(); setDropOn(target)
    },
    onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOn((d) => d === target ? null : d) },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault(); e.stopPropagation(); setDropOn(null)
      const doc = e.dataTransfer.getData(DOC_DRAG), dragged = e.dataTransfer.getData(FOLDER_DRAG)
      const d = doc && list?.documents.find((x) => x.id === doc)
      if (d) { if (d.folder !== target) void patch(d, { folder: target }, `Moved ${d.name} to ${target ? base(target) : "Documents"}.`) }
      else if (dragged) { if (!within(target, dragged) && parent(dragged) !== target) void moveFolder(dragged, join(target, base(dragged))) }
      else if (e.dataTransfer.files.length) void upload([...e.dataTransfer.files], target)
    },
  })

  if (!list) return <section className="ap-section"><p className="td-muted !text-[14px]">Loading…</p></section>

  const searching = q.trim().length > 0
  const shown = list.documents.filter((d) => searching ? matches(d, q) : d.folder === folder).sort((a, b) => a.name.localeCompare(b.name))
  const subfolders = searching ? [] : list.folders.filter((f) => parent(f) === folder)
  const count = (f: string) => list.documents.filter((d) => within(d.folder, f)).length
  const hasSubfolders = (f: string) => list.folders.some((x) => parent(x) === f)
  // A folder shows when every folder above it is open.
  const visible = (f: string) => { for (let p = parent(f); p; p = parent(p)) if (!expanded.has(p)) return false; return true }
  const crumbs = folder ? folder.split("/") : []

  return (
    <>
      <section className="ap-head">
        <div>
          <span className="td-label">Documents · your deal room</span>
          <h1 className="ap-h1">Documents</h1>
          <p className="td-muted mt-3 max-w-[56ch] !text-[15px]">Certificates, annual reports, register extracts, references. Your agent reads them to answer a tender's requirements. Nothing leaves without your OK.</p>
        </div>
        <label className="ap-doc-search">
          <Search size={16} aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, kind or folder" aria-label="Search documents"
            onKeyDown={(e) => { if (e.key === "Escape") setQ("") }} />
        </label>
      </section>

      <section className="ap-section ap-library">
        <Win title="folders" action={<button className="td-win-action" onClick={() => newFolder()}>New folder</button>}>
          <ul className="ap-tree">
            <li>
              <button type="button" aria-current={!searching && folder === "" ? "true" : undefined} className={dropOn === "" ? "ap-tree-item is-drop" : "ap-tree-item"}
                onClick={() => { setFolder(""); setQ("") }} {...dropProps("")}>
                <Px icon="folder" size={16} /><span>Documents</span><small>{list.documents.length}</small>
              </button>
            </li>
            {list.folders.filter(visible).map((f) => (
              <li key={f} style={{ paddingLeft: (f.split("/").length - 1) * 16 }}>
                {hasSubfolders(f)
                  ? <button type="button" className="ap-tree-toggle" aria-expanded={expanded.has(f)} aria-label={`${expanded.has(f) ? "Close" : "Open"} ${base(f)}`} onClick={() => toggle(f)}>
                      <ChevronRight size={14} />
                    </button>
                  : <span className="ap-tree-toggle" aria-hidden />}
                <button type="button" draggable aria-current={!searching && folder === f ? "true" : undefined} className={dropOn === f ? "ap-tree-item is-drop" : "ap-tree-item"}
                  onClick={() => { setFolder(f); setQ("") }} onDragStart={(e) => e.dataTransfer.setData(FOLDER_DRAG, f)} {...dropProps(f)}>
                  <Px icon="folder" size={16} /><span>{base(f)}</span><small>{count(f) || ""}</small>
                </button>
                <FolderMenu f={f} onNew={newFolder} onRename={renameFolder} onDelete={deleteFolder} />
              </li>
            ))}
          </ul>
        </Win>

        <div {...dropProps(folder)} className={dropOn === folder && !searching ? "ap-drop is-drop" : "ap-drop"}>
          <Win
            title={searching ? `search · ${shown.length} found` : (
              <span className="ap-doc-crumbs">
                <button type="button" onClick={() => setFolder("")}>documents</button>
                {crumbs.map((c, i) => <span key={i}> / <button type="button" onClick={() => setFolder(crumbs.slice(0, i + 1).join("/"))}>{c}</button></span>)}
              </span>
            )}
            action={<button className="td-win-action" onClick={() => input.current?.click()}>Upload</button>}
            status={uploading ? `Uploading ${uploading} document${uploading === 1 ? "" : "s"}…` : "PDF, DOCX, XLSX, PNG, JPG, MD or TXT, up to 20 MB. Drop files anywhere here."}
          >
            <input ref={input} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void upload(files) }} />
            <ul className="ap-list">
              {subfolders.map((f) => (
                <li key={f} {...dropProps(f)} className={dropOn === f ? "is-drop" : undefined}>
                  <button type="button" className="ap-doc-name" onClick={() => setFolder(f)}>
                    <Px icon="folder" size={18} /><span><b>{base(f)}</b><small>{count(f)} document{count(f) === 1 ? "" : "s"}</small></span>
                  </button>
                  <FolderMenu f={f} onNew={newFolder} onRename={renameFolder} onDelete={deleteFolder} />
                </li>
              ))}
              {shown.map((d) => (
                <li key={d.id} draggable onDragStart={(e) => e.dataTransfer.setData(DOC_DRAG, d.id)}>
                  <button type="button" className="ap-doc-name" onClick={() => void open(d)} title="Open">
                    <Px icon="doc" size={16} />
                    <span>
                      <b>{d.name}</b>
                      <small>{[kindName(d.kind), size(d.size), day(d.created_at), searching ? `in ${d.folder || "Documents"}` : ""].filter(Boolean).join(" · ")}</small>
                    </span>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger render={<button type="button" className="td-icon-btn" aria-label={`Actions for ${d.name}`} />}><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onClick={() => void open(d)}>Open</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => renameDoc(d)}>Rename</DropdownMenuItem>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>Move to</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent className="max-h-72 overflow-y-auto">
                          {["", ...list.folders].filter((f) => f !== d.folder).map((f) => (
                            <DropdownMenuItem key={f} onClick={() => void patch(d, { folder: f }, `Moved to ${f || "Documents"}.`)}>{f || "Documents (top)"}</DropdownMenuItem>
                          ))}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => setAsk({
                            title: "Move to a new folder", text: "A name, or a path like Finance/2025.", value: "", go: "Move",
                            done: (path) => patch(d, { folder: path }, `Moved to ${path}.`),
                          })}>New folder…</DropdownMenuItem>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSub>
                        <DropdownMenuSubTrigger>Kind</DropdownMenuSubTrigger>
                        <DropdownMenuSubContent>
                          <DropdownMenuRadioGroup value={d.kind} onValueChange={(kind) => void patch(d, { kind: String(kind) })}>
                            {KINDS.map((k) => <DropdownMenuRadioItem key={k} value={k} className="capitalize">{kindName(k)}</DropdownMenuRadioItem>)}
                          </DropdownMenuRadioGroup>
                        </DropdownMenuSubContent>
                      </DropdownMenuSub>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => deleteDoc(d)}>Delete</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              ))}
              {!subfolders.length && !shown.length && (
                <li className="ap-doc-empty">
                  {searching ? <span className="td-muted !text-[14px]">No document matches “{q.trim()}”.</span>
                    : <button type="button" onClick={() => input.current?.click()}>
                        <Px icon="doc" size={28} />
                        <b>{folder ? "This folder is empty" : "No documents yet"}</b>
                        <small>Drop files here, or click to upload. Certificates, annual reports and register extracts help with requirements.</small>
                      </button>}
                </li>
              )}
            </ul>
          </Win>
        </div>
      </section>

      <AskDialog ask={ask} close={() => setAsk(null)} />
    </>
  )
}

function FolderMenu({ f, onNew, onRename, onDelete }: { f: string; onNew: (under: string) => void; onRename: (f: string) => void; onDelete: (f: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<button type="button" className="td-icon-btn" aria-label={`Actions for folder ${base(f)}`} />}><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem onClick={() => onNew(f)}>New folder inside</DropdownMenuItem>
        <DropdownMenuItem onClick={() => onRename(f)}>Rename</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={() => onDelete(f)}>Delete</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function AskDialog({ ask, close }: { ask: Ask | null; close: () => void }) {
  return (
    <Dialog open={!!ask} onOpenChange={(o) => { if (!o) close() }}>
      <DialogContent className="sm:max-w-md">
        {ask && <AskForm key={`${ask.title}\n${ask.value}`} ask={ask} close={close} />}
      </DialogContent>
    </Dialog>
  )
}

function AskForm({ ask, close }: { ask: Ask; close: () => void }) {
  const [value, setValue] = useState(ask.value ?? "")
  const [busy, setBusy] = useState(false)
  const typed = ask.value !== undefined
  const submit = async () => {
    if (busy || (typed && !value.trim())) return
    setBusy(true)
    try { await ask.done(value.trim()); close() } finally { setBusy(false) }
  }
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit() }}>
      <DialogHeader>
        <DialogTitle>{ask.title}</DialogTitle>
        {ask.text && <DialogDescription>{ask.text}</DialogDescription>}
      </DialogHeader>
      {typed && <Input autoFocus value={value} maxLength={120} onChange={(e) => setValue(e.target.value)} aria-label="Name" />}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
        <Button type="submit" disabled={busy || (typed && !value.trim())} variant={ask.danger ? "destructive" : "default"}
          className={ask.danger ? undefined : "bg-[#f25410] text-white hover:bg-[#ff7a3d]"}>{ask.go}</Button>
      </DialogFooter>
    </form>
  )
}
