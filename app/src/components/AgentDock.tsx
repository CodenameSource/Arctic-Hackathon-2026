import { useEffect, useRef, useState } from "react"
import type { TenderDocumentsView } from "../../../agent/tender-document-links"
import { askAgent, type ChatPage } from "../ask"
import { api } from "../api"
import { guessWorkspaceDocumentKind, possibleRequirement, uploadWorkspaceDocument, WORKSPACE_FILE_ACCEPT, WORKSPACE_FILE_MAX } from "../workspace-documents"
import type { Tender } from "../data"
import { Md } from "./Md"
import { Px } from "../ds"
import { attemptFormEdits, clearFormSelection, goToFormSection, rememberFormSelection, formContext, useFormContext, useFormSelection } from "../form-agent-bridge"
import { fieldText, formAction, type ExpectedFormEdit, type FormChatAction, type FormDraftField } from "../../../agent/form-chat-contract"
import "./agent-dock.css"

type Context = { page: ChatPage; tender?: string; section?: string; original?: string; label: string; requirements?: string[] }
type Proposal = { action:FormChatAction; tender:string; edits?:ExpectedFormEdit[]; result?:string }
type Attachment = { file: File; key: string; tender: string; label: string; requirements: string[]; requirement: string; documentId?: string }
type AttachmentReceipt = Pick<Attachment,"tender"|"label"|"requirement"> & { documentId:string; name:string; unlinked?:boolean }
type Entry = { sourceForm?:string; id: string; text: string; label: string; reply?: string; error?: string; proposal?:Proposal; attachment?:AttachmentReceipt }
const editLabel = (f:FormDraftField) => {
  if (f === "registration") return "Register"
  if (f === "insurer") return "Insurer"
  if (f === "attachment") return "Reference attachment"
  if (f === "equipment") return "Technical equipment"
  const [,row,column] = f.split(".").map((part)=>Number(part))
  if (f.startsWith("coverage.")) return `Coverage ${Math.floor(row / 2) + 1} · ${row % 2 ? "Amount" : "Type"}`
  return `Reference ${row + 1} · ${["Client","Service","Period","Value"][column]}`
}
const sectionLabel = {register:"Register", versicherungen:"Insurance", referenzen:"References", technik:"Technical equipment", ausschlussgruende:"Exclusion grounds"}
const LIMIT = 7400

export function chatContext(path: string, tenders: Tender[]): Context {
  const [route, query] = path.split("?", 2)
  const [, id, view] = route.match(/^\/tenders\/([\w-]{1,64})(?:\/(application|official-form|partners|people)(?:\/[\w-]+)?)?$/) ?? []
  const tender = tenders.find((t) => t.id === id)
  if (tender) {
    const page = view === "official-form" ? "document" : view === "application" ? "application"
      : view === "people" || view === "partners" || new URLSearchParams(query).get("view") === "people" ? "buyer" : "tender"
    const section = page === "document" ? new URLSearchParams(query).get("section") : null
    const original = page === "document" ? new URLSearchParams(query).get("original") : null
    const name = tender.buyer || tender.title
    return { page, tender: tender.id, requirements: tender.reqs.map(({ name }) => name), label: (page === "document" ? "Form" : page === "application" ? "Application" : page === "buyer" ? "Buyer" : "Tender") + " · " + name,
      ...(original && /^[a-f0-9]{32}$/.test(original) ? { original } : {}),
      ...(section && !original && /^(register|versicherungen|referenzen|technik|ausschlussgruende)$/.test(section) ? { section } : {}) }
  }
  const page = route === "/settings" ? "settings" : route === "/profile" ? "profile" : route === "/deals" ? "deals" : "tenders"
  return { page, label: "No tender" }
}

export function AgentDock({ open, onClose, context, gate, attachmentsEnabled = false }: {
  open: boolean; onClose: () => void; context: Context; gate: () => boolean; attachmentsEnabled?: boolean
}) {
  const formRoute = `${context.page}/${context.tender ?? ""}/${context.original ?? ""}`
  const routeScope = useRef({ key:formRoute })
  if (routeScope.current.key !== formRoute) routeScope.current = { key:formRoute }
  const [draft, setDraft] = useState("")
  const [history, setHistory] = useState<Entry[]>([])
  const [sending, setSending] = useState(false)
  const [attachment,setAttachment] = useState<Attachment>()
  const [attaching,setAttaching] = useState(false)
  const [attachmentError,setAttachmentError] = useState("")
  const [unlinking,setUnlinking] = useState<string>()
  const [linked, setLinked] = useState<{ tender: string; data: TenderDocumentsView }>()
  const [attachmentVersion, refreshAttachments] = useState(0)
  const tenderLinks = (tender:string) => `/v1/tenders/${encodeURIComponent(tender)}/workspace-documents`
  const visibleLinks = linked?.tender === context.tender ? linked?.data : undefined
  useEffect(() => {
    const tender = context.tender
    if (!attachmentsEnabled || !open || !tender) return
    let cancelled = false
    void api<TenderDocumentsView>(tenderLinks(tender)).then((data) => {
      if (!cancelled) setLinked({ tender, data })
    }).catch(() => { /* Keep basic chat and upload usable; the mutation endpoint reports actual failures. */ })
    return () => { cancelled = true }
  }, [attachmentsEnabled, open, context.tender, attachmentVersion])
  const uploadInput = useRef<HTMLInputElement>(null)
  const attachTarget = useRef<Pick<Attachment,"tender"|"label"|"requirements"> | undefined>(undefined)
  const readyAttachment = !!attachment && context.tender === attachment.tender
  const suggestedRequirement = attachment && possibleRequirement(attachment.file.name,
    guessWorkspaceDocumentKind(attachment.file.name),attachment.requirements)

  const draftView = useFormContext(context.page === "document" ? context.tender : undefined)
  const selection = useFormSelection(draftView?.tenderId)
  const limit = draftView ? (selection ? 1800 : 2400) : context.original ? 2400 : LIMIT
  const inFlight = useRef(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const minimize = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (open) minimize.current?.focus({ preventScroll: true }) }, [open])
  const prompts = context.page === "document" || context.page === "application"
    ? ["What do I need to fill in?", "What evidence do I need?"]
    : context.tender ? ["Summarize this tender", "What do I need to qualify?"]
      : context.page === "settings" ? ["How do I set up my workspace?", "How does tender matching work?"]
        : ["How does tender matching work?", "How do I start a bid?"]
  useEffect(() => { if (open && log.current) log.current.scrollTop = log.current.scrollHeight }, [history, open])

  function pickAttachment() {
    if (!attachmentsEnabled || !context.tender || inFlight.current || attachment) return
    attachTarget.current = { tender:context.tender, label:context.label, requirements: context.requirements ?? [] }
    uploadInput.current?.click()
  }

  const workspaceLink = (tender:string, documentId:string) =>
    `${tenderLinks(tender)}/${encodeURIComponent(documentId)}`

  async function attachFile() {
    if (!attachmentsEnabled || !attachment || !readyAttachment || inFlight.current) return
    const pinned = attachment
    let documentId = pinned.documentId
    inFlight.current = true
    setAttaching(true);setAttachmentError("")
    try {
      if (!documentId) {
        const created = await uploadWorkspaceDocument(pinned.file,pinned.key)
        documentId = created.id
        if (!documentId) throw new Error("Missing uploaded document ID.")
        setAttachment({...pinned,documentId})
      }
      const attachedId = documentId
      await api(workspaceLink(pinned.tender,attachedId),{method:"PUT",json:{requirement:pinned.requirement || null}})
      setHistory((h)=>[...h,{id:crypto.randomUUID(),text:"",label:pinned.label,
        attachment:{tender:pinned.tender,label:pinned.label,requirement:pinned.requirement,documentId:attachedId,name:pinned.file.name}}])
      setAttachment(undefined)
      refreshAttachments((counter)=>counter+1)
    } catch (e) {
      setAttachmentError(documentId ? "File uploaded. Retry linking without uploading it again."
        : e instanceof Error ? e.message : "Could not upload the file.")
    } finally { inFlight.current = false;setAttaching(false) }
  }

  async function unlinkAttachment(id:string, receipt: AttachmentReceipt) {
    if (!attachmentsEnabled || context.tender !== receipt.tender || inFlight.current || unlinking) return
    inFlight.current = true
    setUnlinking(id);setAttachmentError("")
    try {
      await api(workspaceLink(receipt.tender,receipt.documentId),{method:"DELETE"})
      setHistory((h)=>h.map((entry)=>entry.attachment?.documentId===receipt.documentId && entry.attachment.tender===receipt.tender
        ? {...entry,attachment:{...entry.attachment,unlinked:true}}:entry))
      refreshAttachments((counter)=>counter+1)
    } catch {setAttachmentError("Could not unlink the file. Try again.")}
    finally {inFlight.current = false;setUnlinking(undefined)}
  }

  async function send(fillFromSources = false) {
    if (attachment && attachmentsEnabled) { if (!fillFromSources) await attachFile(); return }
    if (fillFromSources && (!draftView || draftView.readOnly || draft.trim())) return
    const text = fillFromSources ? "Fill from profile & documents" : draft.trim()
    if (!text || text.length > limit || inFlight.current || gate()) return
    const sentFrom = routeScope.current
    const id = crypto.randomUUID()
    const { label, requirements: _requirements, ...active } = context
    const section = selection?.section ?? draftView?.section
    const attached = { ...active, ...(section ? {section} : {}) }
    const last = draftView ? history.findLast((h)=>h.sourceForm === draftView.tenderId && h.reply) : undefined
    const previous = last ? (last.text.slice(0,200)+" / "+last.reply?.slice(0,220)) : undefined
    inFlight.current = true
    setSending(true)
    setHistory((h) => [...h, { id, label, text, ...(draftView ? {sourceForm:draftView.tenderId} : {}) }])
    setDraft("")
    if (selection) clearFormSelection(selection.tenderId, true)
    const finish = (patch: Partial<Entry>) => setHistory((h) => h.map((entry) => entry.id === id ? { ...entry, ...patch } : entry))
    try {
      const result = await askAgent(text, "Agent chat", undefined, { ...attached, ...(draftView ? {draft:{...formContext(draftView),...(selection ? {selectedText:selection.text} : {}),...(previous ? {previous} : {})}} : {}) }, fillFromSources)
      const action = formAction(result.action)
      let proposal:Proposal|undefined
      if (action && draftView && attached.tender) {
        if (action.kind === "open_section") proposal = {action,tender:attached.tender}
        else if (!draftView.readOnly) {
          const suggested = action.kind === "suggest_edit" ? [action] : action.edits
          const edits = suggested.flatMap(({field,value}) => {
            const expected = fieldText(draftView.fields,field)
            return expected === undefined ? [] : [{field,value,expected}]
          })
          if (edits.length === suggested.length && (!fillFromSources || edits.every(({expected}) => !expected.trim()))) proposal = {action,tender:attached.tender,edits}
        }
      }
      if (proposal?.edits && result.autoApply === true && routeScope.current === sentFrom &&
          proposal.edits.every(({expected}) => !expected.trim())) {
        const ok = attemptFormEdits(proposal.tender,proposal.edits)
        proposal.result = ok ? "Added to draft. Not saved." : "The draft changed. No edits applied."
      }
      finish({ reply: result.reply || (proposal ? "Here’s a suggestion." : "Done."), ...(proposal ? {proposal} : {}) })
    } catch (e) {
      finish({ error: e instanceof Error ? e.message : "The agent didn’t answer." })
    } finally { inFlight.current = false; setSending(false) }
  }
  function useProposal(id:string, proposal:Proposal) {
    if (proposal.tender !== draftView?.tenderId || proposal.result) return
    const action = proposal.action
    if (action.kind === "open_section") {
      if (matchMedia("(width < 1150px)").matches) {
        onClose()
        requestAnimationFrame(() => goToFormSection(proposal.tender, action.section))
      } else goToFormSection(proposal.tender, action.section)
      return
    }
    const edits = proposal.edits
    const ok = !!edits && attemptFormEdits(proposal.tender,edits)
    const result = ok ? "Added to draft. Not saved." : (edits?.length ?? 0) > 1
      ? "A field changed. No edits applied. Ask for a new suggestion."
      : "Field changed. Ask for a new suggestion."
    setHistory((h)=>h.map((e)=>e.id === id ? {...e,proposal:{...proposal,result}} : e))
  }

  return <aside id="agent-dock" className="ct-dock" hidden={!open} aria-label="Agent chat" onPointerDownCapture={rememberFormSelection} onKeyDown={(e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose() }
  }}>
    <header className="ct-dock-head">
      <div className="ct-dock-title"><Px icon="chat" size={16} /><h2>Agent</h2></div>
      <button ref={minimize} type="button" className="ct-dock-close" onClick={onClose} aria-label="Minimize chat" title="Minimize (Esc)">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 8h8" stroke="currentColor" strokeWidth="1.5" /></svg>
      </button>
    </header>
    <div className={history.length ? "ct-dock-log" : "ct-dock-log is-empty"} role="log" aria-label="Conversation" ref={log}>
    {!history.length && <div className="ct-dock-starters">
      <h3>{context.tender ? "Ask about this tender" : "Ask the agent"}</h3>
      {draftView && !draftView.readOnly && <button type="button" disabled={!!draft.trim() || sending || !!attachment}
        onClick={() => void send(true)}><span>Fill from profile &amp; documents</span><span aria-hidden="true">+</span></button>}
      {prompts.map((prompt) => <button key={prompt} type="button" disabled={!!draft.trim()} onClick={() => {
        if (draft.trim()) return
        setDraft(prompt)
        input.current?.focus({ preventScroll: true })
      }}><span>{prompt}</span><span aria-hidden="true">+</span></button>)}
    </div>}
      {attachmentsEnabled && !!visibleLinks?.links.length && <details className="ct-linked-documents">
        <summary>Attached documents ({visibleLinks.links.length})</summary>
        <ul>{visibleLinks.links.map((link) => {
          const document = visibleLinks.documents.find(({id}) => id === link.documentId)
          if (!document || !context.tender) return null
          const receipt = { tender:context.tender, label:context.label, requirement:link.requirement ?? "", documentId:document.id, name:document.name }
          return <li key={document.id}><b>{document.name}</b><small>{link.requirement || "General reference"}</small>
            <button type="button" className="ct-attachment-remove" disabled={!!unlinking || attaching || sending}
              aria-label={`Unlink ${document.name}`} onClick={()=>void unlinkAttachment(document.id,receipt)}>Unlink</button></li>
        })}</ul>
      </details>}
      {history.map(({ id, text, label, reply, error, proposal, attachment: receipt }) => receipt
        ? <div className="ct-dock-turn" key={id}><div className="ct-dock-me">
          <span className="td-label">{receipt.unlinked ? "Unlinked" : "Attached"} · {receipt.label}</span>
          <p>{receipt.name}</p>
          {!receipt.unlinked && <small>{receipt.requirement || "General reference"} · File not sent to agent</small>}
          {receipt.unlinked ? <small>The workspace copy was kept.</small>
            : context.tender === receipt.tender && <button className="ct-attachment-remove" type="button" disabled={!!unlinking || sending || attaching}
              onClick={()=>void unlinkAttachment(id,receipt)}>Unlink file</button>}
        </div></div>
        : <div className="ct-dock-turn" key={id}>
        <div className="ct-dock-me"><span className="td-label">You · {label}</span><p>{text}</p></div>
        <div className="ct-dock-answer">
          <span className="td-label">Agent</span>
          {reply ? <Md text={reply} linkSources /> : <p>{error || "Working…"}</p>}
          {proposal && <div className="ct-dock-proposal">
            {proposal.action.kind === "open_section"
              ? <span className="td-label">{sectionLabel[proposal.action.section]}</span>
              : proposal.edits?.map(({field,value}) => <div key={field}>
                <span className="td-label">{editLabel(field)}</span>
                <div className="ct-dock-proposed-text">{value}</div>
              </div>)}
            {proposal.result ? <small role="status">{proposal.result}</small> : <>
              <button type="button" disabled={proposal.tender !== draftView?.tenderId || (proposal.action.kind !== "open_section" && draftView?.readOnly)}
                onClick={() => useProposal(id,proposal)}>
                {proposal.action.kind === "open_section" ? "Go to section" : "Apply to draft"}
              </button>
              {proposal.tender !== draftView?.tenderId && <small>Return to this form to use the suggestion.</small>}
            </>}
          </div>}
        </div>
      </div>)}
    </div>
    <form className="ct-dock-compose" onSubmit={(e) => { e.preventDefault(); void send() }}>
      <div className="ct-dock-context" aria-live="polite">
        <span className="td-label">Context</span>
        <span className="ct-dock-scope" title={context.label}>{context.tender && <i aria-hidden="true" />}<span>{context.label}</span></span>
        {draftView && <small className="ct-dock-draft-label">Draft included</small>}
      </div>
      {selection && <div className="ct-dock-selected" aria-label="Selected form text">
        <span title={selection.text}>Selected text: {selection.text}</span>
        <button type="button" onClick={() => clearFormSelection(selection.tenderId)} aria-label="Remove selected text">×</button>
      </div>}
      {attachment && <div className="ct-attachment" aria-label="Pending attachment">
        <div className="ct-attachment-file">
          <b title={attachment.file.name}>{attachment.file.name}</b>
          <button type="button" className="ct-attachment-remove" disabled={attaching}
            onClick={()=>{setAttachment(undefined);setAttachmentError("")}}
            aria-label="Remove pending attachment">×</button>
        </div>
        <span>{attachment.label}</span>
        {!readyAttachment ? <small role="status">Return to this tender to attach the file, or remove it.</small>
        : <><label>Relevant to
          <select value={attachment.requirement} disabled={attaching}
            onChange={(e)=>setAttachment({...attachment,requirement:e.currentTarget.value})}>
            <option value="">General reference</option>
            {attachment.requirements.map((name)=><option key={name}>{name}</option>)}
          </select>
        </label>
        {suggestedRequirement && suggestedRequirement !== attachment.requirement && <small>
          Suggested from the file name: {suggestedRequirement}.{" "}
          <button type="button" className="ct-attachment-remove" disabled={attaching}
            onClick={()=>setAttachment({...attachment,requirement:suggestedRequirement})}>Use suggestion</button>
        </small>}
        <small>Saved as tender evidence, not sent to the agent.</small></>}
      </div>}
      {attachmentError && <p className="ct-attachment-error" role="alert">{attachmentError}</p>}
      <input ref={uploadInput} type="file" accept={WORKSPACE_FILE_ACCEPT} hidden aria-label="Choose completed document"
        onChange={(e)=>{
          const file=e.currentTarget.files?.[0], pinned=attachTarget.current
          e.currentTarget.value=""
          if (!attachmentsEnabled || !file || !pinned) return
          if (file.size === 0) {setAttachmentError("Choose a non-empty file.");return}
          if (file.size > WORKSPACE_FILE_MAX) {setAttachmentError("Files can be up to 20 MB.");return}
          setAttachment({...pinned,file,key:crypto.randomUUID(),requirement:""})
          setAttachmentError("")
        }} />
      <div className="ct-dock-input">
        <textarea rows={2} aria-label="Message" placeholder="Ask a question…" value={draft} maxLength={limit}
          ref={input} onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!attachment) void send() }
          }} />
        <div className="ct-dock-send-row">
          {attachmentsEnabled && context.tender && visibleLinks && <button type="button" className="ct-attach-button" aria-label="Attach completed document" title="Attach completed document"
            disabled={sending || attaching || !!attachment} onClick={pickAttachment}>
            <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="m20 11-8.6 8.6a5 5 0 0 1-7.1-7.1l8.4-8.4a3.5 3.5 0 1 1 5 5l-8.4 8.4a2 2 0 0 1-2.8-2.8l7.5-7.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
          </button>}
          <button type="submit" className="ct-dock-send" disabled={sending || attaching || (attachment ? !readyAttachment : !draft.trim() || draft.trim().length > limit)}>
            {attachment ? attaching ? "Attaching…" : "Attach file" : "Send"} <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        </div>
      </div>
      {draft.trim().length > limit && <small role="status">Shorten the message to send it with the draft.</small>}
    </form>
  </aside>
}
