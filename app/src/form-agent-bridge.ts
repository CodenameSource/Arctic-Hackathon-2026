import { useEffect, useRef, useSyncExternalStore, type RefObject } from "react"
import { compactFormFields, compactFormSelection, formSection, type ExpectedFormEdit, type FormContext, type FormDraftField, type FormDraftFields, type FormSection } from "../../agent/form-chat-contract"
export type {FormDraftField, FormDraftFields, FormSection}

type Mount = {
  tenderId:string; section?:FormSection; fields:FormDraftFields; readOnly:boolean
  apply:(edits:readonly ExpectedFormEdit[])=>boolean
  go:(section:FormSection)=>void
}
type FormState = {tenderId:string; section?:FormSection; fields:FormDraftFields; readOnly:boolean}
let current:FormState|null = null
let mount:Mount|null = null
const listeners = new Set<()=>void>()
const subscribe = (fn:()=>void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
const publish = (next:FormState|null) => { current = next; for (const fn of listeners) fn() }

type FormSelection = { tenderId:string; text:string; section?:FormSection }
let selection:FormSelection|null = null
let captureSelection:(()=>void)|null = null
let dismissSelection:(()=>void)|null = null
const PAINT = "ct-agent-quote"
const updateSelection = (next:FormSelection|null) => {
  if (next?.tenderId === selection?.tenderId && next?.text === selection?.text && next?.section === selection?.section) return
  selection = next
  for (const fn of listeners) fn()
}
const snapshotSelection = () => selection
export function useFormSelection(id:string|undefined) {
  const view = useSyncExternalStore(subscribe,snapshotSelection)
  return view?.tenderId === id ? view : null
}
export function clearFormSelection(id:string, keepHighlight = false) {
  if (selection?.tenderId !== id) return
  updateSelection(null)
  if (!keepHighlight) dismissSelection?.()
}
export function rememberFormSelection() { captureSelection?.() }

/** Only buyer wording within the mounted form is eligible. Empty / outside selection never replaces the visible chip. */
export function useFormSelectionCapture(tenderId:string, root:RefObject<HTMLDivElement|null>, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const element = root.current
    if (!element) return
    const doc = element.ownerDocument
    let previous:FormSelection|undefined
    const registry = typeof Highlight === "function" ? CSS.highlights : undefined
    const dismiss = () => {
      registry?.delete(PAINT)
      previous = undefined
      const native = doc.getSelection()
      if (native?.rangeCount && !native.isCollapsed && element.contains(native.getRangeAt(0).commonAncestorContainer)) native.removeAllRanges()
      if (selection?.tenderId === tenderId) updateSelection(null)
    }
    const outside = (event:PointerEvent) => {
      if (!(event.target instanceof Element) || event.target.closest("#agent-dock, [aria-controls='agent-dock']")) return
      if (registry?.has(PAINT) || selection?.tenderId === tenderId) dismiss()
    }
    const grab = () => {
      const selected = doc.getSelection()
      if (!selected || selected.rangeCount !== 1 || selected.isCollapsed) { previous = undefined; return }
      const range = selected.getRangeAt(0)
      const owner = (node:Node) => node instanceof Element ? node : node.parentElement
      const wording = (node:Node) => owner(node)?.closest(".cf-translation-wording")
      // Native drags can start or end in a label's padding, outside the wording span.
      const sheet = owner(range.startContainer)?.closest(".sheet")
      if (!sheet || !element.contains(sheet) || owner(range.endContainer)?.closest(".sheet") !== sheet) { previous = undefined; return }
      const walker = doc.createTreeWalker(sheet, NodeFilter.SHOW_TEXT)
      const chunks:string[] = []
      const ranges:Range[] = []
      let size = 0, node:Node|null
      while ((node=walker.nextNode())) {
        if (!wording(node) || !range.intersectsNode(node)) continue
        const value = node.nodeValue ?? ""
        const start = node === range.startContainer ? range.startOffset : 0
        const end = node === range.endContainer ? range.endOffset : value.length
        const part = value.slice(start,end)
        if (!part.trim()) continue
        if (registry) {
          const paint = doc.createRange()
          paint.setStart(node,start)
          paint.setEnd(node,end)
          ranges.push(paint)
        }
        if (size < 480) { chunks.push(part.slice(0,480-size)); size += part.length + 1 }
      }
      if (registry && ranges.length) registry.set(PAINT,new Highlight(...ranges))
      const text = compactFormSelection(chunks.join(" "))
      const section = formSection(sheet.id) ? sheet.id : undefined
      if (text && (text !== previous?.text || section !== previous?.section)) updateSelection({tenderId,text,section})
      previous = text ? {tenderId,text,section} : undefined
    }
    captureSelection = grab
    dismissSelection = dismiss
    doc.addEventListener("selectionchange",grab)
    doc.addEventListener("pointerdown",outside,true)
    element.addEventListener("pointerup",grab,true)
    element.addEventListener("keyup",grab,true)
    return () => {
      doc.removeEventListener("selectionchange",grab)
      doc.removeEventListener("pointerdown",outside,true)
      element.removeEventListener("pointerup",grab,true)
      element.removeEventListener("keyup",grab,true)
      if (captureSelection === grab) { dismiss(); captureSelection = null; dismissSelection = null }
    }
  }, [root,tenderId,enabled])
}

export function useFormAgentBridge(input:Mount, enabled = true) {
  const latest = useRef(input)
  useEffect(() => {
    if (!enabled) return
    latest.current = input
    mount = input
    const last = current
    if (!last || last.tenderId !== input.tenderId || last.readOnly !== input.readOnly || last.section !== input.section ||
        JSON.stringify(last.fields) !== JSON.stringify(input.fields)) {
      publish({tenderId:input.tenderId,readOnly:input.readOnly,section:input.section,fields:input.fields})
    }
  })
  useEffect(() => () => {
    if (mount === latest.current) { mount = null; publish(null) }
  }, [enabled])
}
export function useFormContext(id:string|undefined) {
  const view = useSyncExternalStore(subscribe, () => current)
  return view?.tenderId === id ? view : null
}
export function formContext(state:FormState):FormContext {
  const { registration, insurer, coverage, references, attachment, equipment } = state.fields
  const flattened:Record<string,string> = {equipment,registration,insurer,attachment}
  coverage.forEach((value,i)=> { flattened[`coverage.${i}`] = value })
  references.forEach((row,i)=> row.forEach((value,j)=> { flattened[`references.${i}.${j}`] = value }))
  return {...compactFormFields(flattened),readOnly:state.readOnly}
}
export function attemptFormEdits(id:string, edits:readonly ExpectedFormEdit[]) {
  return !!mount && mount.tenderId === id && !mount.readOnly && mount.apply(edits)
}
export function goToFormSection(id:string, section:FormSection) {
  if (!mount || mount.tenderId !== id) return false
  mount.go(section)
  return true
}
