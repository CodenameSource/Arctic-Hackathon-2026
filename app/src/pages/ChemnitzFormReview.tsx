import { applyFormEdits, formSection } from "../../../agent/form-chat-contract"
import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import type { Tender } from "../data"
import { api, ApiError } from "../api"
import { useStore } from "../store"
import { useFormAgentBridge, useFormSelectionCapture, type FormDraftFields } from "../form-agent-bridge"
import { emptyOfficialForm, isOfficialFormNotice, MAX_REFERENCE_ROWS, type OfficialFormAnswers, type OfficialFormVersion, type FormReviewMarker } from "../../../agent/official-form-working-copy"
import { FormTranslations, German } from "./FormTranslation"
import "./chemnitz-form-review.css"

export const CHEMNITZ_FORM_URL = "https://www.evergabe.de/unterlagen/1222415/download/2446597?award_procedure_id=3484646&id=3484646"
const FORM_TITLE = "Formblatt Eigenerklärung Eignung"
export const CHEMNITZ_CLAUSE = "Ich versichere, dass keine Ausschlussgründe nach §§ 123, 124 GWB auf mich zutreffen."
const SECTIONS = [
  ["register", "Berufs- oder Handelsregister"],
  ["versicherungen", "Versicherungen"],
  ["referenzen", "Referenzen"],
  ["technik", "Technische Ausrüstung"],
  ["ausschlussgruende", "Nichtvorliegen von Ausschlussgründen"],
] as const
export type ChemnitzSection = (typeof SECTIONS)[number][0]

export function supportsChemnitzForm(tender: Tender) {
  return isOfficialFormNotice(tender.source.url)
}

export function chemnitzFormSection(requirement: string): ChemnitzSection | undefined {
  if (/exclusion grounds|ausschlussgründe/i.test(requirement)) return "ausschlussgruende"
  if (/trade register|commercial register|handelsregister|berufsregister/i.test(requirement)) return "register"
  if (/professional liability insurance|berufshaftpflichtversicherung|versicherungen/i.test(requirement)) return "versicherungen"
  if (/(?:inference|public.sector).*references|referenzen/i.test(requirement)) return "referenzen"
  if (/technical equipment|technische ausrüstung/i.test(requirement)) return "technik"
}

export function chemnitzFormPath(id: string, section?: ChemnitzSection) {
  return `#/tenders/${id}/official-form${section ? `?section=${section}` : ""}`
}

type Check = FormReviewMarker

function ExclusionReview({ result, onResult, disabled }: { result: Check; onResult: (value: Check) => void; disabled: boolean }) {
  const [asking, setAsking] = useState(false)
  const openButton = useRef<HTMLButtonElement>(null)
  const confirmButton = useRef<HTMLButtonElement>(null)
  const followupButton = useRef<HTMLButtonElement>(null)
  const manageFocus = useRef(false)
  useEffect(() => {
    if (!manageFocus.current) return
    if (!asking) openButton.current?.focus({ preventScroll: true })
    else (result === "follow-up" ? followupButton : confirmButton).current?.focus({ preventScroll: true })
  }, [asking, result])

  const show = (next: boolean) => { manageFocus.current = true; setAsking(next) }
  const choose = (value: Check) => { onResult(value); show(false) }

  return <div className="rev">
    {asking ? <div id="cf-exclusion-choices" role="group" aria-labelledby="cf-exclusion-question" onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); show(false) }
    }}>
      <p className="rev-q" id="cf-exclusion-question">Can you confirm this as an authorized representative?</p>
      <div className="rev-acts">
        <Button type="button" className="td-btn is-primary is-sm" ref={confirmButton} onClick={() => choose("confirm")}>Can confirm</Button>
        <Button type="button" variant="outline" className="td-btn is-line is-sm" ref={followupButton} onClick={() => choose("follow-up")}>Flag for follow-up</Button>
        <Button type="button" variant="outline" className="td-btn is-line is-sm" onClick={() => show(false)}>Cancel</Button>
      </div>
    </div> : <div className={result ? "rev-out" : undefined}>
      {result && <p role="status">{result === "confirm" ? "Can confirm" : "Follow-up needed"}</p>}
      <Button type="button" variant="outline" className="td-btn is-line is-sm" data-review-trigger disabled={disabled} ref={openButton} onClick={() => show(true)}>
        {result ? "Change" : "Review declaration"}
      </Button>
    </div>}
  </div>
}

const COLS = ["Auftraggeber", "Leistung", "Zeitraum", "Wert"]
const COLUMNS_EN = ["Client", "Service", "Period", "Value"]

export default function ChemnitzFormReview({ tender, target }: { tender: Tender; target?: string }) {
  const root = useRef<HTMLDivElement>(null)
  const { me } = useStore()
  const [answers, setAnswers] = useState(emptyOfficialForm)
  const answersNow = useRef(answers)
  const [saved, setSaved] = useState<OfficialFormVersion | null>(null)
  const [loaded, setLoaded] = useState(false)
  const formChatEnabled = loaded && !!saved && (me?.formChatPilot === true || me?.supportedFormChat === true)
  useFormSelectionCapture(tender.id, root, formChatEnabled)
  const [saveBusy, setSaveBusy] = useState(false)
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [loadAttempt, setLoadAttempt] = useState(0)
  const endpoint = `/v1/tenders/${encodeURIComponent(tender.id)}/official-form-draft`
  const disabled = !saved || saved.readOnly
  const working = { ...answers }
  const dirty = JSON.stringify(working) !== JSON.stringify(saved?.answers ?? emptyOfficialForm())
  const { registration, insurer, coverage, insuranceOptions, attachment, equipment, references, internalReview: review } = answers
  const replaceAnswers = (next: OfficialFormAnswers) => {
    answersNow.current = next
    setAnswers(next)
  }
  const setField = <K extends keyof OfficialFormAnswers>(name: K, value: OfficialFormAnswers[K]) => {
    replaceAnswers({ ...answersNow.current, [name]: value })
    setMessage("")
  }
  const [landed, setLanded] = useState<string>()
  const [activeSection, setActiveSection] = useState<ChemnitzSection>()
  const nextRow = useRef<number | null>(null)
  const completeReferences = references.filter((row) => row.every((cell) => cell.trim())).length
  const states: Record<ChemnitzSection, boolean> = {
    register: !!registration.trim(), versicherungen: !!insurer.trim(),
    referenzen: completeReferences >= 2 || !!attachment.trim(), technik: !!equipment.trim(),
    ausschlussgruende: review === "confirm",
  }
  const firstOpen = SECTIONS.find(([id]) => !states[id])?.[0]
  const open = SECTIONS.filter(([id]) => !states[id]).length
  const back = `#/tenders/${tender.id}`

  useEffect(() => {
    let active = true
    api<OfficialFormVersion>(endpoint).then((draft) => {
      if (!active) return
      setSaved(draft)
      replaceAnswers(draft.answers ?? emptyOfficialForm())
    }).catch(() => {
      if (active) setError("Could not load the working copy. Retry to start editing.")
    }).finally(() => { if (active) setLoaded(true) })
    return () => { active = false }
  }, [endpoint, loadAttempt])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = "" }
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [dirty])

  async function saveDraft() {
    if (disabled || !saved || !dirty || saveBusy) return
    setSaveBusy(true)
    setError("")
    setMessage("")
    try {
      const updated = await api<OfficialFormVersion>(endpoint, { method: "PUT", json: { answers: working, revision: saved.revision } })
      setSaved(updated)
      setMessage("Draft saved.")
    } catch (e) {
      setError(e instanceof ApiError && e.code === "working_copy_changed"
        ? "Someone saved a newer draft. Your edits are still here. Copy them before reopening the saved draft."
        : e instanceof ApiError && e.code === "working_copy_locked"
          ? "This application has left preparation. Your unsaved edits are still here."
          : "Could not save your draft. Your edits are still here.")
    } finally { setSaveBusy(false) }
  }

  function land(id?: string) {
    if (!id || !SECTIONS.some(([key]) => key === id)) return
    const section = root.current?.querySelector<HTMLElement>("#" + id)
    if (!section) return
    setLanded(id)
    if (formSection(id)) setActiveSection(id)
    section.scrollIntoView({ block: "start" })
    const focusTarget = id === "ausschlussgruende"
      ? section.nextElementSibling?.querySelector<HTMLElement>("[data-review-trigger], .rev-acts button")
      : section.querySelector<HTMLElement>("input, textarea")
    focusTarget?.focus({ preventScroll: true })
  }
  const bridgeFields: FormDraftFields = { registration, insurer, coverage, references, attachment, equipment }
  const bridgeReadOnly = disabled || saveBusy || !loaded
  useFormAgentBridge({
    tenderId: tender.id,
    section: activeSection,
    fields: bridgeFields,
    readOnly: bridgeReadOnly,
    go: (section) => { land(section) },
    apply: (edits) => {
      if (bridgeReadOnly) return false
      const next = applyFormEdits(answersNow.current,edits)
      if (!next) return false
      replaceAnswers(next)
      setMessage("")
      setError("")
      return true
    },
  }, formChatEnabled)
  useEffect(() => { if (loaded) land(target) }, [target, loaded])
  useEffect(() => {
    if (nextRow.current === null) return
    root.current?.querySelector<HTMLInputElement>(`[data-reference-row="${nextRow.current}"] input`)?.focus()
    nextRow.current = null
  }, [references.length])

  function addReference() {
    nextRow.current = references.length
    setField("references", [...references, COLS.map(() => "")])
  }
  const sheetClass = (id: string) => id === landed ? "sheet target flash" : "sheet"
  function renderStatus(index: number) {
    const [id] = SECTIONS[index]
    const filled = states[id]
    return <p className="st" data-s={filled ? "done" : "pending"}>
      <span className="n">0{index + 1}</span>
      <i className={filled ? "sq done" : "sq"} aria-hidden="true"></i>
      <span>{filled ? "Draft entered" : "Open"}</span>
    </p>
  }

  return <FormTranslations><div className="cf-document" ref={root} onFocusCapture={(event) => {
  const section = event.target instanceof Element ? event.target.closest("section.sheet[id]")?.id : undefined
  if (formSection(section)) setActiveSection(section)
}}>
<header className="bar">
  <div className="bar-in">
    <a className="td-btn is-line is-sm bar-back" href={back} onClick={(event) => {
      if (dirty && !window.confirm("Leave without saving this working copy?")) event.preventDefault()
    }}><span aria-hidden="true">←</span> Back to tender</a>
    <div className="src">
      <span className="td-label">Stadt Chemnitz · Verfahren 18/27/0001 · Official buyer form</span>
      <p className="src-title"><span className="td-tag is-line" title="Internal working copy, not an attestation">Draft</span>{FORM_TITLE}<span className="vh">. Internal working copy. Saving is not approval, attestation, signing or submission.</span></p>
    </div>
    <button className="td-link" id="pendingBtn" type="button" aria-describedby="pendingHint" disabled={!firstOpen} onClick={() => land(firstOpen)}>
      <i className={firstOpen ? "sq" : "sq done"} aria-hidden="true"></i><u>{open} of 5 open</u>
    </button>
    <span className="vh" id="pendingHint">Jump to the next open section</span>
    {!saved && loaded
      ? <Button type="button" className="td-btn is-line" onClick={() => {
        setError(""); setLoaded(false); setLoadAttempt((n) => n + 1)
      }}>Retry load</Button>
      : <Button type="button" className="td-btn is-line" disabled={disabled || !dirty || saveBusy} onClick={() => void saveDraft()}>
        {saveBusy ? "Saving…" : "Save draft"}
      </Button>}
    <a className="td-btn is-primary" href={CHEMNITZ_FORM_URL} target="_blank" rel="noopener noreferrer">
      Open official form <span aria-hidden="true">↗</span><span className="vh">(opens in a new tab)</span>
    </a>
  </div>
  {(error || message || dirty || saved?.readOnly) && <div className="cf-save-state">
    {error ? <p role="alert">{error}</p> : <p role="status">{saved?.readOnly ? "Working copy is read-only." : dirty ? "Unsaved edits" : message}</p>}
  </div>}
</header>

<div className="form-main">
  <div className="doc">

    {/* ===== Row 0: paper title  |  how to read ===== */}
    <div className="sheet paper-head" lang="de" role="region" aria-label="Arbeitskopie des Formblatts">
      <h1><German en="Self-declaration of suitability">{FORM_TITLE}</German></h1>
      <div className="legend">
        <span><i className="sw b" aria-hidden="true"></i><German en="Shaded fields: completed by the contracting authority">Farbige Felder: vom Auftraggeber ausgefüllt</German></span>
        <span><i className="sw y" aria-hidden="true"></i><German en="Dashed fields: to be completed by the bidder">Gestrichelt: vom Bieter auszufüllen</German></span>
      </div>
    </div>
    <aside className="margin" aria-label="Crispy Tenders notes for this form">
      <span className="td-label lead-label">Review notes · not in draft</span>
      <p>Submit documents in German. Otherwise include the original and a certified German translation.</p>
      <p>Hover, focus or tap German wording for an unofficial English translation. Use the buyer’s original for the complete form.</p>
      <p>Saving keeps a draft in this workspace. It does not confirm eligibility, attest, sign, or submit anything.</p>
    </aside>

    {/* ===== 1 ===== */}
    <section className={sheetClass("register")} id="register" data-sec="register" lang="de" aria-labelledby="h-register">
      <h2 id="h-register"><German en="Professional or commercial register">Berufs- oder Handelsregister</German></h2>
      <dl className="buyer">
        <dt><German en="Evidence">Nachweis</German></dt>
        <dd><div className="mark"><i className="box on" aria-hidden="true"></i><span className="vh">angekreuzt:</span><span><German en="Current evidence of entry in a professional or commercial register, if required, dated no more than one year before the bid deadline.">aktueller Nachweis über die Eintragung in einem Berufs- oder Handelsregister (falls verpflichtet) nicht älter als 1 Jahr zum Termin Angebotsabgabe.</German></span></div></dd>
      </dl>
      <p className="bidder-h"><German en="To be completed by the applicant or bidder">Vom Bewerber/ Bieter auszufüllen</German></p>
      <div className="row">
        <label htmlFor="f-reg"><German en="Enter the registration number and register:">Nr. und Register eintragen:</German></label>
        <input className="blank" id="f-reg" autoComplete="off" value={registration} disabled={disabled} maxLength={512} onChange={(e) => setField("registration", e.currentTarget.value)} />
      </div>
    </section>
    <aside className="margin" aria-label="Notes: Berufs- oder Handelsregister">
      {renderStatus(0)}
      <p>Enter your home-country register and number (one per consortium member). If asked for an extract, it must be no more than a year old at the bid deadline.</p>
    </aside>

    {/* ===== 2 ===== */}
    <section className={sheetClass("versicherungen")} id="versicherungen" data-sec="insurance" lang="de" aria-labelledby="h-ins">
      <h2 id="h-ins"><German en="Insurance">Versicherungen</German></h2>
      <dl className="buyer">
        <dt><German en="Required">Gefordert</German></dt>
        <dd>
          <div className="mark"><i className="box on" aria-hidden="true"></i><span className="vh">angekreuzt:</span><span><German en="Self-declaration that professional liability insurance is in place.">Eigenerklärung über das Vorliegen einer Berufshaftpflichtversicherung.</German></span></div>
          <div className="mark off"><i className="box" aria-hidden="true"></i><span className="vh">nicht angekreuzt:</span><span><German en="Self-declaration that business liability insurance is in place.">Eigenerklärung über das Vorliegen einer Betriebshaftpflichtversicherung.</German></span></div>
        </dd>
        <dt><German en="Evidence">Nachweis</German></dt>
        <dd><div className="mark"><i className="box on" aria-hidden="true"></i><span className="vh">angekreuzt:</span><span><German en="Provide a current insurance certificate.">Vorlage der aktuellen Versicherungsbescheinigung.</German></span></div></dd>
      </dl>
      <p className="bidder-h"><German en="To be completed by the applicant or bidder">Vom Bewerber/ Bieter auszufüllen</German></p>
      <div className="row">
        <label htmlFor="f-ins"><German en="Name of insurer:">Versicherungsname:</German></label>
        <input className="blank" id="f-ins" autoComplete="off" value={insurer} disabled={disabled} maxLength={512} onChange={(e) => setField("insurer", e.currentTarget.value)} />
      </div>
      <div className="row">
        <span className="lbl" id="l-sum1"><German en="Amount insured for:">Versicherungssumme für:</German></span>
        <div className="sum" role="group" aria-labelledby="l-sum1">
          <input className="blank" aria-label="Versicherungssumme für (1): Deckung" autoComplete="off" disabled={disabled} maxLength={512} value={coverage[0]}
            onChange={(e) => setField("coverage", coverage.map((value, i) => i === 0 ? e.currentTarget.value : value))} />
          <input className="blank" aria-label="Versicherungssumme (1): Betrag" autoComplete="off" disabled={disabled} maxLength={512} value={coverage[1]}
            onChange={(e) => setField("coverage", coverage.map((value, i) => i === 1 ? e.currentTarget.value : value))} />
        </div>
      </div>
      <div className="row">
        <span className="lbl" id="l-sum2"><German en="Amount insured for:">Versicherungssumme für:</German></span>
        <div className="sum" role="group" aria-labelledby="l-sum2">
          <input className="blank" aria-label="Versicherungssumme für (2): Deckung" autoComplete="off" disabled={disabled} maxLength={512} value={coverage[2]}
            onChange={(e) => setField("coverage", coverage.map((value, i) => i === 2 ? e.currentTarget.value : value))} />
          <input className="blank" aria-label="Versicherungssumme (2): Betrag" autoComplete="off" disabled={disabled} maxLength={512} value={coverage[3]}
            onChange={(e) => setField("coverage", coverage.map((value, i) => i === 3 ? e.currentTarget.value : value))} />
        </div>
      </div>
      <div className="group" role="group" aria-labelledby="l-arge">
        <p className="group-l" id="l-arge"><German en="Coverage in a bidding consortium or joint venture:" meaning="For a joint bid, check who the policy covers.">Geltung in Bietergemeinschaft/ARGE:</German></p>
        <label className="check"><input type="checkbox" disabled={disabled} checked={insuranceOptions[0]} onChange={(e) => setField("insuranceOptions", insuranceOptions.map((value, i) => i === 0 ? e.currentTarget.checked : value))} /> <span><German en="by every member, or">von jedem Mitglied oder</German></span></label>
        <label className="check"><input type="checkbox" disabled={disabled} checked={insuranceOptions[1]} onChange={(e) => setField("insuranceOptions", insuranceOptions.map((value, i) => i === 1 ? e.currentTarget.checked : value))} /> <span><German en="by the member authorized to represent the consortium, with coverage for all members">vom vertretungsberechtigten Mitglied mit Geltung für alle Mitglieder der Bieter- / Arbeitsgemeinschaft</German></span></label>
      </div>
      <div className="group" role="group" aria-labelledby="l-nicht">
        <p className="group-l" id="l-nicht"><German en="If the required insured amounts are not met:" meaning="If selected, attach the insurer’s certificate.">Bei Nichterreichen der Versicherungssummen:</German></p>
        <label className="check"><input type="checkbox" disabled={disabled} checked={insuranceOptions[2]} onChange={(e) => setField("insuranceOptions", insuranceOptions.map((value, i) => i === 2 ? e.currentTarget.checked : value))} /> <span><German en="I do not meet the required insured amounts and have attached the specified certificate from the insurer.">Ich erreiche die Versicherungssummen nicht und reiche die beschriebene Bescheinigung des Versicherers in der Anlage ein.</German></span></label>
      </div>
    </section>
    <aside className="margin" aria-label="Notes: Versicherungen">
      {renderStatus(1)}
      <p>Enter your professional liability insurer and coverage amounts. Have a current certificate ready if the buyer asks.</p>
    </aside>

    {/* ===== 3 ===== */}
    <section className={sheetClass("referenzen")} id="referenzen" data-sec="refs" lang="de" aria-labelledby="h-refs">
      <h2 id="h-refs"><German en="References">Referenzen</German></h2>
      <dl className="buyer">
        <dt><German en="When to submit">Zeitpunkt</German></dt>
        <dd><span><German en="Submit with the bid" meaning="Include it in the bid pack, not in a later follow-up.">mit dem Angebot vorzulegen</German></span></dd>
        <dt><German en="Minimum requirement">Mindestbedingung</German></dt>
        <dd>
          <div className="mark"><i className="box on" aria-hidden="true"></i><span className="vh">angekreuzt:</span><span><German en="Suitable references are comparable services providing and operating an LLM or AI inference service for public contracting authorities.">geeignete Referenzen sind vergleichbare Leistungen hinsichtlich der Bereitstellung und des Betriebs eines LLM- oder KI-Inferenzdienstes für öffentliche Auftraggeber</German></span></div>
          <div className="mark"><i className="box on" aria-hidden="true"></i><span className="vh">angekreuzt:</span><span><German en="At least two references must be submitted.">Es sind mindestens 2 Referenzen einzureichen.</German></span></div>
        </dd>
      </dl>
      <p className="bidder-h"><German en="To be completed by the bidder">Vom Bieter auszufüllen</German></p>
      <table className="refs">
        <caption className="vh">Referenzen</caption>
        <thead><tr><th scope="col"><German en="Number">Nummer</German></th><th scope="col"><German en="Client">Auftraggeber</German></th><th scope="col"><German en="Service">Leistung</German></th><th scope="col"><German en="Period">Zeitraum</German></th><th scope="col"><German en="Value">Wert</German></th></tr></thead>
        <tbody>{references.map((row, i) => <tr key={i} data-reference-row={i}>
          <td className="n" data-l="Nummer"><span className="cf-reference-mobile"><German en="Number">Nummer</German></span>{i + 1}</td>
          {row.map((cell, j) => <td key={COLS[j]} className={j === 3 ? "wert" : undefined} data-l={COLS[j]}>
            <span className="cf-reference-mobile"><German en={COLUMNS_EN[j]}>{COLS[j]}</German></span>
            <input className="blank" autoComplete="off" aria-label={`Referenz ${i + 1}: ${COLS[j]}`} value={cell} disabled={disabled} maxLength={512}
              onChange={(event) => {
                const value = event.currentTarget.value
                setField("references", references.map((r, ri) => ri === i ? r.map((c, ci) => ci === j ? value : c) : r))
              }} />
          </td>)}
        </tr>)}</tbody>
      </table>
      <button className="add" type="button" disabled={disabled || references.length === MAX_REFERENCE_ROWS} onClick={addReference}>+ Zeile hinzufügen</button>
      <div className="row" style={{marginTop: 14}}>
        <label htmlFor="f-anl"><German en="Or attachment: file name">Oder Anlage: Dateibezeichnung</German></label>
        <input className="blank" id="f-anl" autoComplete="off" value={attachment} disabled={disabled} maxLength={512} onChange={(e) => setField("attachment", e.currentTarget.value)} />
      </div>
    </section>
    <aside className="margin" aria-label="Notes: Referenzen">
      {renderStatus(2)}
      <p aria-live="polite">{completeReferences} of min. 2 rows complete</p>
      <p>Include at least two comparable public-sector LLM or AI inference projects from the last three years. You can list them here or attach a reference list.</p>
    </aside>

    {/* ===== 4 ===== */}
    <section className={sheetClass("technik")} id="technik" data-sec="tech" lang="de" aria-labelledby="h-tech">
      <h2 id="h-tech"><German en="Technical equipment">Technische Ausrüstung</German></h2>
      <dl className="buyer">
        <dt><German en="Description of">Beschreibung der</German></dt>
        <dd>
          <div className="mark"><i className="box on" aria-hidden="true"></i><span className="vh">angekreuzt:</span><span><German en="technical equipment">technischen Ausrüstung</German></span></div>
          <div className="mark off"><i className="box" aria-hidden="true"></i><span className="vh">nicht angekreuzt:</span><span><German en="quality assurance measures">der Maßnahmen zur Qualitätssicherung</German></span></div>
          <div className="mark off"><i className="box" aria-hidden="true"></i><span className="vh">nicht angekreuzt:</span><span><German en="facilities, devices and technical equipment for carrying out the contract">Ausstattung, Geräte und technischen Ausrüstung für die Ausführung des Auftrags</German></span></div>
        </dd>
        <dt><German en="When to submit">Zeitpunkt</German></dt>
        <dd><span><German en="Submit with the bid" meaning="Include it in the bid pack, not in a later follow-up.">mit dem Angebot vorzulegen</German></span></dd>
      </dl>
      <p className="bidder-h" id="l-tech"><German en="To be completed by the applicant or bidder">Vom Bewerber/ Bieter auszufüllen</German></p>
      <textarea className="blank" id="f-tech" aria-labelledby="l-tech" aria-describedby="d-tech" disabled={disabled} maxLength={10000} value={equipment} onChange={(e) => setField("equipment", e.currentTarget.value)} />
      <span className="vh" id="d-tech">Beschreibung der technischen Ausrüstung</span>
    </section>
    <aside className="margin" aria-label="Notes: Technische Ausrüstung">
      {renderStatus(3)}
      <p>Describe the technical equipment in your bid. For a joint bid, each member provides its own description.</p>
    </aside>

    {/* ===== 5 ===== */}
    <section className={sheetClass("ausschlussgruende")} id="ausschlussgruende" data-sec="excl" lang="de" aria-labelledby="h-excl">
      <h2 id="h-excl"><German en="Absence of grounds for exclusion">Nichtvorliegen von Ausschlussgründen</German></h2>
      <blockquote className="clause"><German en="I declare that none of the grounds for exclusion under sections 123 and 124 of the German Act against Restraints of Competition (GWB) apply to me." meaning="Only confirm if you’re authorized and know this is true.">{CHEMNITZ_CLAUSE}</German></blockquote>
    </section>
    <aside className="margin" aria-label="Notes and reviewer check: Nichtvorliegen von Ausschlussgründen">
      <p>An authorized representative should review this declaration. If unsure, flag it for follow-up.</p>
      <p>Internal review only. Not an attestation.</p>
      <ExclusionReview result={review} onResult={(value) => setField("internalReview", value)} disabled={disabled} />
    </aside>

  </div>
</div>
  </div></FormTranslations>
}
