export const FORM_SECTIONS = ["register","versicherungen","referenzen","technik","ausschlussgruende"] as const
export type FormSection = (typeof FORM_SECTIONS)[number]
export type FormDraftField = "registration" | "insurer" | "attachment" | "equipment" | `coverage.${number}` | `references.${number}.${number}`
export type FormDraftFields = { registration:string; insurer:string; attachment:string; equipment:string; coverage:string[]; references:string[][] }
export type FormEdit = { field:FormDraftField; value:string }
export type ExpectedFormEdit = FormEdit & { expected:string }
export type FormChatAction = { kind:"open_section"; section:FormSection } | ({ kind:"suggest_edit" } & FormEdit) | { kind:"suggest_edits"; edits:FormEdit[] }
export type FormContext = { section?:FormSection; fields:Partial<Record<FormDraftField,string>>; omitted?:boolean; previous?:string; selectedText?:string; readOnly:boolean }

const MAX_SELECTION = 360
export const MAX_FORM_EDITS = 6

/** Selection is optional quoted source wording, not an instruction. */
export function compactFormSelection(value:unknown):string|undefined {
  if (typeof value !== "string") return
  return value.replace(/[\x00-\x1f\x7f\s]+/g, " ").trim().slice(0,MAX_SELECTION).trim() || undefined
}

export function formSection(v:unknown): v is FormSection {
  return typeof v === "string" && (FORM_SECTIONS as readonly string[]).includes(v)
}
export function formField(v:unknown): v is FormDraftField {
  return typeof v === "string" && /^(?:registration|insurer|attachment|equipment|coverage\.[0-3]|references\.(?:[0-9]|[12][0-9])\.[0-3])$/.test(v)
}
export function fieldText(fields:FormDraftFields, field:FormDraftField):string|undefined {
  if (field.startsWith("coverage.")) return fields.coverage[Number(field.split(".")[1])]
  if (field.startsWith("references.")) {
    const [,i,j] = field.split(".")
    return fields.references[Number(i)]?.[Number(j)]
  }
  return fields[field as "registration"|"insurer"|"attachment"|"equipment"]
}
const MAX_DRAFT = 3000
/** The UI and the API apply the same bound. Large working copies are explicitly marked as partial. */
export function compactFormFields(value: unknown): Pick<FormContext,"fields"|"omitted"> {
  const fields:FormContext["fields"] = {}
  let omitted = false, size = 0
  if (!value || typeof value !== "object" || Array.isArray(value)) return {fields}
  for (const [k,v] of Object.entries(value)) {
    if (!formField(k) || typeof v !== "string" || !v) continue
    const excerpt = v.slice(0, k === "equipment" ? 1400 : 240)
    const room = MAX_DRAFT - size
    const serialized = JSON.stringify({[k]:excerpt}).length
    if (serialized > room) { omitted = true; continue }
    fields[k] = excerpt
    size += serialized
    if (excerpt !== v) omitted = true
  }
  return {fields,...(omitted ? {omitted} : {})}
}
function formEdit(value:unknown):FormEdit|undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return
  const b = value as Record<string,unknown>
  if (formField(b.field) && typeof b.value === "string" && b.value.trim().length &&
      b.value.length <= (b.field === "equipment" ? 1800 : 512) &&
      (b.field === "equipment" || !/[\r\n]/.test(b.value)))
    return {field:b.field,value:b.value.trim()}
}
export function formAction(value:unknown):FormChatAction|undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return
  const b = value as Record<string,unknown>
  if (b.kind === "open_section" && formSection(b.section)) return {kind:"open_section",section:b.section}
  if (b.kind === "suggest_edit") {
    const edit = formEdit(b)
    if (edit) return {kind:"suggest_edit",...edit}
  }
  if (b.kind === "suggest_edits" && Array.isArray(b.edits) && b.edits.length >= 2 && b.edits.length <= MAX_FORM_EDITS) {
    const edits:FormEdit[] = []
    const fields = new Set<FormDraftField>()
    for (const value of b.edits) {
      const edit = formEdit(value)
      if (!edit || fields.has(edit.field)) return
      fields.add(edit.field); edits.push(edit)
    }
    if (JSON.stringify(edits).length <= 3200) return {kind:"suggest_edits",edits}
  }
}

/** Check every expected value against the one current draft before copying and changing any field. */
export function applyFormEdits<T extends FormDraftFields>(current:T, edits:readonly ExpectedFormEdit[]):T|undefined {
  if (edits.length < 1 || edits.length > MAX_FORM_EDITS) return
  const seen = new Set<FormDraftField>()
  for (const edit of edits) {
    if (!formEdit(edit) || seen.has(edit.field) || typeof edit.expected !== "string" || fieldText(current,edit.field) !== edit.expected) return
    seen.add(edit.field)
  }
  const next = {...current,coverage:[...current.coverage],references:current.references.map(row=>[...row])}
  for (const {field,value} of edits) {
    const [,i,j] = field.split(".")
    if (field.startsWith("coverage.")) next.coverage[Number(i)] = value
    else if (field.startsWith("references.")) next.references[Number(i)][Number(j)] = value
    else next[field as "registration"|"insurer"|"attachment"|"equipment"] = value
  }
  return next
}
export function extractFormAction(raw:string) {
  const tail = raw.match(/\n?```ct-form-action\s*\n([\s\S]*?)\n```\s*$/)
  if (!tail || tail.index === undefined) return {reply:raw}
  let action:FormChatAction|undefined
  if (tail[1].length <= 4096) try { action = formAction(JSON.parse(tail[1])) } catch { /* malformed proposal is ignored */ }
  return {reply:raw.slice(0,tail.index).trim(),...(action ? { action } : {})}
}
