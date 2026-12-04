import { useEffect, useRef, useState } from "react"
import { askAgent, type ChatPage } from "../ask"
import type { Tender } from "../data"
import { Md } from "./Md"
import { Px } from "../ds"
import { attemptFormEdits, clearFormSelection, goToFormSection, rememberFormSelection, formContext, useFormContext, useFormSelection } from "../form-agent-bridge"
import { fieldText, formAction, type ExpectedFormEdit, type FormChatAction, type FormDraftField } from "../../../agent/form-chat-contract"
import "./agent-dock.css"

type Context = { page: ChatPage; tender?: string; section?: string; label: string }
type Proposal = { action:FormChatAction; tender:string; edits?:ExpectedFormEdit[]; result?:string }
type Entry = { sourceForm?:string; id: string; text: string; label: string; reply?: string; error?: string; proposal?:Proposal }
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
    const name = tender.buyer || tender.title
    return { page, tender: tender.id, label: (page === "document" ? "Form" : page === "application" ? "Application" : page === "buyer" ? "Buyer" : "Tender") + " · " + name,
      ...(section && /^(register|versicherungen|referenzen|technik|ausschlussgruende)$/.test(section) ? { section } : {}) }
  }
  const page = route === "/settings" ? "settings" : route === "/profile" ? "profile" : route === "/deals" ? "deals" : "tenders"
  return { page, label: "No tender" }
}

export function AgentDock({ open, onClose, context, gate }: {
  open: boolean; onClose: () => void; context: Context; gate: () => boolean
}) {
  const formRoute = `${context.page}/${context.tender ?? ""}`
  const routeScope = useRef({ key:formRoute })
  if (routeScope.current.key !== formRoute) routeScope.current = { key:formRoute }
  const [draft, setDraft] = useState("")
  const [history, setHistory] = useState<Entry[]>([])
  const [sending, setSending] = useState(false)
  const draftView = useFormContext(context.page === "document" ? context.tender : undefined)
  const selection = useFormSelection(draftView?.tenderId)
  const limit = draftView ? (selection ? 1800 : 2400) : LIMIT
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

  async function send(fillFromSources = false) {
    if (fillFromSources && (!draftView || draftView.readOnly || draft.trim())) return
    const text = fillFromSources ? "Fill from profile & documents" : draft.trim()
    if (!text || text.length > limit || inFlight.current || gate()) return
    const sentFrom = routeScope.current
    const id = crypto.randomUUID()
    const { label, ...active } = context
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
      {draftView && !draftView.readOnly && <button type="button" disabled={!!draft.trim() || sending}
        onClick={() => void send(true)}><span>Fill from profile &amp; documents</span><span aria-hidden="true">+</span></button>}
      {prompts.map((prompt) => <button key={prompt} type="button" disabled={!!draft.trim()} onClick={() => {
        if (draft.trim()) return
        setDraft(prompt)
        input.current?.focus({ preventScroll: true })
      }}><span>{prompt}</span><span aria-hidden="true">+</span></button>)}
    </div>}
      {history.map(({ id, text, label, reply, error, proposal }) => <div className="ct-dock-turn" key={id}>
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
      <div className="ct-dock-input">
        <textarea rows={2} aria-label="Message" placeholder="Ask a question…" value={draft} maxLength={limit}
          ref={input} onChange={(e) => setDraft(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() }
          }} />
        <div className="ct-dock-send-row">
          <button type="submit" className="ct-dock-send" disabled={sending || !draft.trim() || draft.trim().length > limit}>
            Send <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.4" /></svg>
          </button>
        </div>
      </div>
      {draft.trim().length > limit && <small role="status">Shorten the message to send it with the draft.</small>}
    </form>
  </aside>
}
