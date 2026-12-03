import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { ArrowLeft, ArrowRight, ArrowUpRight, Building2, CalendarDays, ChevronRight, FileText, Link2, RefreshCw, UsersRound, X } from "lucide-react"
import { toast } from "sonner"
import { Popover } from "@base-ui/react/popover"
import { Button } from "@/components/ui/button"
import type { BuyerMap, BuyerPerson, BuyerSource } from "../../../agent/buyer-map.ts"
import { partnersLink, type useBuyerMap } from "../buyer-map"
import type { Tender } from "../data"
import { dateLong, isClosed } from "../tenders"
import { Buyer } from "./Buyer"
import "./buyer-map.css"

type Model = ReturnType<typeof useBuyerMap>
type Edge = { from: string; to: string; style?: "accent" | "possible" }
type Node = { id: string; row: string | number; column: number; contents: React.ReactNode; className?: string; interactive?: boolean }
const edgeId = ({ from, to }: Edge) => `${from}/${to}`
const day = () => new Date().toISOString().slice(0, 10)
const base = (t: Tender) => `#/tenders/${t.id}`
const personLink = (t: Tender, id: string) => `${base(t)}/people/${id}`
const first = (name: string) => name.split(" ")[0]
const stackedGraph = () => window.matchMedia("(width < 1080px)")
const subscribeToGraphWidth = (onChange: () => void) => {
  const media = stackedGraph()
  media.addEventListener("change", onChange)
  return () => media.removeEventListener("change", onChange)
}
const kindLabel: Record<BuyerPerson["kind"], string> = {
  clarification: "Tender clarifications", buyer: "Buyer", partner: "Potential partner", market: "Public speaker",
}

export function Evidence({ source, quiet = false, ariaLabel }: { source: BuyerSource; quiet?: boolean; ariaLabel?: string }) {
  if (!/^https?:\/\//i.test(source.url)) return null
  return <a className={quiet ? "bm-link bm-quiet" : "bm-link"} href={source.url} target="_blank" rel="noreferrer" aria-label={ariaLabel}>{source.label}<ArrowUpRight size={14} aria-hidden /></a>
}

function Avatar({ person }: { person: BuyerPerson }) {
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null)
  const initials = person.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()
  const portrait = person.portrait
  const url = portrait?.url ?? (person.photo?.startsWith("https://") ? person.photo : null)
  let style: React.CSSProperties | undefined
  if (portrait) {
    const width = 100 / portrait.size
    const height = width / portrait.aspect
    style = { width: `${width}%`, height: `${height}%`, left: `${50 - portrait.x * width}%`, top: `${50 - portrait.y * height}%` }
  }
  return <span className="bm-avatar" aria-hidden title={portrait?.placeholder ? "Stock photo" : undefined}>{url && url !== failedPhoto
    ? <img src={url} alt="" className={portrait ? "bm-avatar-crop" : undefined} style={style} decoding="async" referrerPolicy="no-referrer" onError={() => setFailedPhoto(url)} />
    : initials}</span>
}

function LinkedIn({ person }: { person: BuyerPerson }) {
  if (!person.linkedin || !/^https:\/\/([\w-]+\.)?linkedin\.com\/in\//i.test(person.linkedin)) return null
  return <a className="bm-link" href={person.linkedin} target="_blank" rel="noreferrer"><Link2 size={14} aria-hidden />LinkedIn<ArrowUpRight size={13} aria-hidden /></a>
}

function SourceList({ sources }: { sources: BuyerSource[] }) {
  return <div className="bm-links">{[...new Map(sources.map((source) => [source.url, source])).values()]
    .map((source) => <Evidence source={source} key={source.url} />)}</div>
}

function PersonPreview({ person, map }: { person: BuyerPerson; map: BuyerMap }) {
  const project = map.projects.find((item) => item.people.includes(person.id))
  const colleagues = map.people.filter((p) => p.id !== person.id && project?.people.includes(p.id)).map((p) => p.name)
  const lead = map.partners.find((p) => p.personId === person.id)
  const event = person.approach?.kind === "event" ? person.approach.event : undefined
  const context = lead?.reason ?? person.experience
  const bidChannel = map.questions && { ...map.questions.channel, label: "For bid questions" }
  const contact = person.contact ?? (person.approach?.kind === "partner" ? person.approach.contact
    : person.kind === "clarification" && bidChannel ? { ...bidChannel, label: "Bidder portal" } : null)
  const phone = person.contact?.phone
  return <Popover.Root>
    <Popover.Trigger className="bm-person-name bm-profile-trigger" openOnHover delay={180} closeDelay={100}
      aria-label={`Profile for ${person.name}`}>
      <Avatar person={person} />
      <span><strong>{person.name}</strong><small>{person.role}</small></span>
      {(contact || person.linkedin || event) && <span className="bm-contact-hint">Contact</span>}
    </Popover.Trigger>
    <Popover.Portal>
      <Popover.Positioner className="bm-profile-position" side="right" align="start" sideOffset={10} collisionPadding={14}>
        <Popover.Popup className="bm-profile" initialFocus={(type) => type === "keyboard" || type === "touch"}>
          <div className="bm-profile-head">
            <Avatar person={person} />
            <div><Popover.Title>{person.name}</Popover.Title><p>{person.role} · {person.organization}</p></div>
            <Popover.Close className="bm-profile-close" aria-label="Close profile"><X size={15} aria-hidden /></Popover.Close>
          </div>
          <div className="bm-links bm-profile-routes">
            {contact && <Evidence source={contact} />}
            <LinkedIn person={person} />
            {event && <Evidence source={{ ...event.source, label: "Organizer" }} />}
            {!contact && !person.linkedin && !event && <p>No public contact found.</p>}
          </div>
          {phone && <div className="bm-profile-phone">
            <a className="bm-link bm-quiet" href={`tel:${phone.replace(/[^+\d]/g, "")}`}>{phone}</a>
            {person.contact?.kind === "office" && <span>Ask for {person.name}.</span>}
          </div>}
          {context && <p>{context}</p>}
          {project && <div className="bm-profile-context">
            <strong>{project.name}</strong>
            {colleagues.length > 0 && <p>With {colleagues.join(", ")}</p>}
          </div>}
          {event && <div className="bm-profile-context"><strong>{event.name}</strong><p>{dateLong(event.date)} · {event.location} · {event.access}</p></div>}
          <div className="bm-links">
            {person.kind === "buyer" && bidChannel && <Evidence source={bidChannel} quiet />}
            <Evidence source={{ ...person.source, label: "Source" }} quiet />
            {person.portrait && <Evidence source={person.portrait.source} quiet />}
          </div>
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>
}

function isOfficeContact(person: BuyerPerson) {
  return person.kind === "clarification" && (person.name === person.organization
    || /\b(?:vergabestelle|procurement (?:office|department|team))\b/i.test(person.name))
}

async function copy(text: string, label: string) {
  try { await navigator.clipboard.writeText(text); toast.success(`${label} copied`) }
  catch { toast.error("Clipboard unavailable. Select the draft to copy it.") }
}

function Diagram({ nodes, edges }: { nodes: Node[]; edges: Edge[] }) {
  const grid = useRef<HTMLDivElement>(null)
  const [paths, setPaths] = useState<(Edge & { d: string })[]>([])
  const [pointed, setPointed] = useState<string>()
  const [focused, setFocused] = useState<string>()
  const active = pointed ?? focused
  const connected = new Set(active ? [active] : [])
  const traced = new Set<string>()
  const trace = (id: string, direction: "from" | "to") => {
    for (const edge of edges) {
      if (edge[direction] !== id || traced.has(edgeId(edge))) continue
      const neighbor = direction === "from" ? edge.to : edge.from
      traced.add(edgeId(edge))
      connected.add(neighbor)
      trace(neighbor, direction)
    }
  }
  if (active) {
    trace(active, "from")
    trace(active, "to")
    for (const node of connected) if (node.startsWith("project-")) trace(node, "to")
  }
  useLayoutEffect(() => {
    const element = grid.current
    if (!element) return
    const boxes = new Map(Array.from(element.querySelectorAll<HTMLElement>("[data-graph-node]"), (node) => [node.dataset.graphNode, node]))
    const measure = () => {
      const area = element.getBoundingClientRect()
      setPaths(edges.flatMap(({ from, to, style }) => {
        const a = boxes.get(from)?.getBoundingClientRect(), b = boxes.get(to)?.getBoundingClientRect()
        if (!a || !b) return []
        const x1 = a.right - area.left, y1 = a.top + a.height / 2 - area.top
        const x2 = b.left - area.left, y2 = b.top + b.height / 2 - area.top, mid = (x1 + x2) / 2
        return [{ d: `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`, from, to, style }]
      }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const box of boxes.values()) observer.observe(box)
    measure()
    return () => observer.disconnect()
  }, [edges, nodes])
  return <div className="bm-graph" ref={grid}>
    <svg className="bm-edges" aria-hidden>{paths.map((path) => <path key={edgeId(path)} d={path.d} data-edge={path.style}
      data-trace={active ? traced.has(edgeId(path)) ? "connected" : "muted" : undefined} />)}</svg>
    {nodes.map(({ id, row, column, className, contents, interactive }) =>
      <div key={id} data-graph-node={id} data-trace={id === active ? "active" : connected.has(id) ? "connected" : undefined}
        className={`bm-node ${className ?? ""}`} style={{ gridRow: row, gridColumn: column }} tabIndex={interactive ? undefined : 0}
        onPointerEnter={(event) => { if (event.pointerType !== "touch") setPointed(id) }}
        onPointerLeave={() => setPointed(undefined)}
        onFocus={(event) => { if (event.target.matches(":focus-visible")) setFocused(id) }}
        onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined) }}>
        {contents}
      </div>
    )}
  </div>
}

function Graph({ map, tender, entries, authorityOrg }: { map: BuyerMap; tender: Tender; entries: BuyerPerson[]; authorityOrg?: string }) {
  const stacked = useSyncExternalStore(subscribeToGraphWidth, () => stackedGraph().matches, () => false)
  const orgs = [...new Set(entries.map((p) => p.organization))]
  if (stacked) {
    const actionable = new Set(entries.filter((p) => p.approach).map((p) => p.organization))
    orgs.sort((a, b) => Number(actionable.has(b)) - Number(actionable.has(a)))
  }
  const people = orgs.flatMap((org) => entries.filter((p) => p.organization === org))
  const nodes: Node[] = [{ id: "tender", row: `1 / ${people.length + 1}`, column: 1, className: "bm-tender",
    contents: <><FileText size={16} aria-hidden /><strong title={tender.title}>This tender</strong></> }]
  const edges: Edge[] = []
  const questions = map.questions
  let questionsAttached = false

  orgs.forEach((org, index) => {
    const members = people.filter((p) => p.organization === org)
    const partner = members.every((p) => p.kind === "partner")
    const authority = org === authorityOrg
    const id = `org-${index}`
    nodes.push({ id, row: `${people.indexOf(members[0]) + 1} / ${people.indexOf(members[members.length - 1]) + 2}`, column: 2,
      className: authority ? "bm-org bm-org-action" : partner ? "bm-org bm-possible" : "bm-org",
      interactive: authority,
      contents: authority ? <Buyer t={tender} trigger={{ label: org, content: <>
        <Building2 size={16} aria-hidden /><strong>{org}</strong><ChevronRight size={14} aria-hidden />
      </> }}><ProcurementRoles map={map} /></Buyer>
        : <><Building2 size={16} aria-hidden /><strong>{org}</strong>{partner && <small>Potential partner</small>}</> })
    edges.push({ from: "tender", to: id, style: partner ? "possible" : undefined })

    for (const person of members) {
      const row = people.indexOf(person) + 1
      const personId = `person-${person.id}`
      const approach = person.approach
      nodes.push({ id: personId, row, column: 3, interactive: !isOfficeContact(person), className: `bm-person${approach ? " bm-highlight" : ""}`,
        contents: <>
          {isOfficeContact(person) ? <div className="bm-person-name"><Building2 size={20} aria-hidden />
            <span><strong>Procurement office</strong><small>Bid questions</small></span></div>
            : <PersonPreview person={person} map={map} />}
          {approach ? <div className="bm-links"><a className="bm-link bm-strong" href={personLink(tender, person.id)}>
            {approach.kind === "partner" ? "Plan approach" : "See event plan"}<ArrowRight size={14} aria-hidden />
          </a></div> : null}
        </> })
      edges.push({ from: id, to: personId })
      if (person.kind === "clarification" && questions && !questionsAttached) {
        questionsAttached = true
        nodes.push({ id: "questions", row, column: 4, className: "bm-proof", contents: <Questions map={map} /> })
        edges.push({ from: personId, to: "questions" })
      }
      if (approach?.kind === "event") {
        const { event } = approach
        const eventId = `event-${person.id}`
        nodes.push({ id: eventId, row, column: 4, className: "bm-proof bm-event", contents: <>
          <span className="td-label"><CalendarDays size={14} aria-hidden /> {event.date < day() ? "Past event" : "Public event"}</span>
          <strong>{event.name}</strong><small>{dateLong(event.date)} · {event.location}</small><Evidence source={event.source} />
        </> })
        edges.push({ from: personId, to: eventId, style: "accent" })
      }
    }
  })

  const occupied = new Set(nodes.filter((n) => n.column === 4).map((n) => Number(n.row)))
  for (const [index, project] of map.projects.entries()) {
    const rows = people.flatMap((p, i) => project.people.includes(p.id) ? [i + 1] : [])
    if (!rows.length) continue
    const start = rows[0], end = rows[rows.length - 1]
    const row = rows.find((r) => !occupied.has(r)) ?? people.length + index + 1
    const spanning = rows.length > 1 && [...occupied].every((r) => r < start || r > end)
    if (spanning) for (let r = start; r <= end; r++) occupied.add(r)
    else occupied.add(row)
    const id = `project-${index}`
    nodes.push({ id, row: spanning ? `${start} / ${end + 1}` : row, column: 4, className: "bm-proof bm-event", contents: <>
      <span className="td-label"><UsersRound size={14} aria-hidden /> {project.people.length > 1 ? "Shared project" : "Past project"}</span>
      <strong>{project.name}</strong>
      <small className="bm-mobile-only">{people.filter((p) => project.people.includes(p.id)).map((p) => p.name).join(" · ")}</small>
      <Evidence source={{ ...project.source, label: "Project source" }} />
    </> })
    for (const person of people) if (project.people.includes(person.id)) edges.push({ from: `person-${person.id}`, to: id, style: "accent" })
  }
  return <Diagram nodes={nodes} edges={edges} />
}

function Questions({ map }: { map: BuyerMap }) {
  const questions = map.questions
  if (!questions) return null
  return <><strong>{questions.deadline && questions.deadline < day() ? "Bid questions closed" : "Bid questions"}</strong>
    {questions.deadline && <small>{dateLong(questions.deadline)}</small>}<Evidence source={{ ...questions.channel, label: "Bidder portal" }} /></>
}

function ProcurementRoles({ map }: { map: BuyerMap }) {
  const name = map.people.find((p) => p.id === map.award.personId)?.name
  return <div className="bm-award">
    <dl>
      <div><dt>Contracting authority</dt><dd>{map.authority.name}</dd></div>
      <div><dt>Award decision-maker</dt><dd>{name ?? map.award.role ?? "Undisclosed"}</dd></div>
      {map.reviewBody && <div><dt>Review body</dt><dd>{map.reviewBody.name}</dd></div>}
    </dl>
    <SourceList sources={[map.authority.source, map.award.source, ...(map.reviewBody ? [map.reviewBody.source] : [])]} />
  </div>
}

export function BuyerMapSection({ tender, model, partnerShortcut }: { tender: Tender; model: Model; partnerShortcut: boolean }) {
  const { map, loadError, researching, error, researchError } = model
  const entries = map?.people.filter((person) => person.kind !== "market" || person.approach?.kind === "event") ?? []
  const authorityName = map?.authority.name.toLowerCase()
  const authorityOrg = entries.find(({ organization, kind }) => {
    const org = organization.toLowerCase()
    return kind !== "partner" && (org === authorityName || authorityName?.startsWith(`${org} (`) || authorityName?.startsWith(`${org},`))
  })?.organization
  return <section className="ap-section bm-section" aria-labelledby="buyer-map-heading">
    <div className="bm-head">
      <h2 id="buyer-map-heading" tabIndex={-1}>Who to reach</h2>
      {map && <div className="bm-research">
        <span className="bm-research-origin" role="status">{researching ? "Researching…" : "Live research"}</span>
        <Button className="bm-link bm-quiet bm-refresh" aria-label="Refresh research" title="Refresh research"
          disabled={researching} onClick={model.research}><RefreshCw size={14} aria-hidden /></Button>
      </div>}
      {(map || tender.odds) && !authorityOrg && <Buyer t={tender}>{map ? <ProcurementRoles map={map} /> : null}</Buyer>}
      {map && map.partners.length > 0 && !partnerShortcut && <a className="bm-link bm-quiet" href={partnersLink(tender.id)}>Partners<ArrowRight size={14} aria-hidden /></a>}
    </div>
    {loadError && <p role="alert">{loadError} <Button className="bm-link" onClick={model.reload}>Retry</Button></p>}
    {(error || researchError) && <p role="alert">{error || researchError}</p>}
    {map ? <>
      {entries.length > 0 ? <Graph map={map} tender={tender} entries={entries} authorityOrg={authorityOrg} /> : <p className="bm-empty">No named people found in the sources.</p>}
      {map.questions && !entries.some((p) => p.kind === "clarification") && <div className="bm-bid-route"><Questions map={map} /></div>}
    </> : map === null ? <div className="bm-empty">
      {researching ? <p role="status">Researching this tender’s buyer and public contacts…</p>
        : <Button className="bm-link bm-strong" onClick={model.research}>{error || researchError ? "Retry research" : "Research people"}<ArrowRight size={14} aria-hidden /></Button>}
    </div> : !loadError && <p className="bm-empty" role="status">Loading buyer map…</p>}
  </section>
}

function PageHeader({ tender, children }: { tender: Tender; children: React.ReactNode }) {
  return <header className="bm-page-nav"><a className="bm-link" href={`${base(tender)}?view=people`}><ArrowLeft size={14} aria-hidden />Tender</a>{children}</header>
}

export function BuyerMapPage({ tender, model, view }: { tender: Tender; model: Model; view: string }) {
  const { map, loadError, outreach, saving, error } = model
  const person = map?.people.find((p) => `people/${p.id}` === view)
  if (map === undefined || !map || (view !== "partners" && !person?.approach))
    return <section className="ap-section bm-page">
      <PageHeader tender={tender}>{null}</PageHeader>
      {loadError ? <p role="alert">{loadError} <Button className="bm-link" onClick={model.reload}>Retry</Button></p> : <p>{map === undefined ? "Loading buyer map…" : "This route is unavailable."}</p>}
    </section>
  if (view === "partners") {
    const leads = map.partners.map((lead) => ({
      lead, contact: map.people.find((p) => p.id === lead.personId && p.approach?.kind === "partner"),
    })).sort((a, b) => Number(Boolean(b.contact)) - Number(Boolean(a.contact)))
    return <section className="ap-section bm-page">
      <PageHeader tender={tender}>{null}</PageHeader>
      <h1>Find a partner</h1>
      {(map.requirement || map.sharedPartnerCheck) && <div className="bm-shortlist-gap">
        {map.requirement && <strong>Needed · {map.requirement.name}</strong>}
        {map.sharedPartnerCheck && <p>{map.sharedPartnerCheck}</p>}
      </div>}
      {leads.length ? <ul className="bm-shortlist" aria-label="Partner leads">{leads.map(({ lead, contact }) => {
        const project = contact && map.projects.find((item) => item.people.includes(contact.id))
        return <li className="bm-lead-card" key={lead.organization + lead.name}>
          <div className="bm-lead-row">
            <div>
              <h2>{lead.organization}</h2>
              {contact && <PersonPreview person={contact} map={map} />}
            </div>
            {contact ? <a className="bm-link bm-strong" href={personLink(tender, contact.id)}>Plan approach<ArrowRight size={14} aria-hidden /></a>
              : <Evidence source={{ ...lead.contact, label: "Contact firm" }} ariaLabel={`Contact ${lead.organization}`} />}
          </div>
          <div className="bm-lead-row bm-lead-fact">
            <p>{project?.name ?? lead.reason}</p>
            <Evidence source={{ ...(project?.source ?? lead.source), label: "Source" }} ariaLabel={`Source for ${lead.organization}`} quiet />
          </div>
          {!!lead.checks.length && <ul className="bm-lead-checks">{lead.checks.map((check) => <li key={check}>{check}</li>)}</ul>}
        </li>
      })}</ul> : <p>No partner leads found.</p>}
    </section>
  }

  if (!person?.approach) return null
  const approach = person.approach
  const progress = outreach && Object.hasOwn(outreach, person.id) ? outreach[person.id] : undefined
  const waiting = approach.kind === "partner" && progress?.sentAt
  const followUpDate = waiting ? new Date(Date.parse(waiting) + 6 * 86_400_000).toISOString() : ""
  const event = approach.kind === "event" ? approach.event : null
  const projects = map.projects.filter((project) => project.people.includes(person.id))
  const colleagues = map.people.filter((p) => p.id !== person.id && projects.some((project) => project.people.includes(p.id)))
  const expired = isClosed(tender)
  const checkDate = tender.deadline && followUpDate.slice(0, 10) > tender.deadline ? tender.deadline : followUpDate
  const update = (action: Parameters<Model["changeOutreach"]>[1]) => model.changeOutreach(person.id, action)
  return <section className="ap-section bm-page">
    <PageHeader tender={tender}>{map.partners.length > 0 && <a className="bm-link" href={partnersLink(tender.id)}>Partner shortlist<ArrowRight size={14} aria-hidden /></a>}</PageHeader>
    <div className="bm-hero"><Avatar person={person} /><div><span className="td-label">{kindLabel[person.kind]}</span>
      <h1>{progress?.paused ? "Follow-up paused" : waiting ? `Waiting for ${first(person.name)}` : person.name}</h1>
      <p>{waiting || progress?.paused ? `${person.name} · ${person.organization}` : `${person.role} · ${person.organization}`}</p>
    </div></div>
    {person.experience && <p className="bm-experience">{person.experience}</p>}
    {colleagues.length > 0 && <p className="bm-experience">Shared project with {colleagues.map((p) => p.name).join(", ")}.</p>}
    <div className="bm-links bm-evidence"><LinkedIn person={person} /><SourceList sources={[
      person.source, ...projects.map((p) => p.source), ...(person.portrait ? [person.portrait.source] : []),
    ]} /></div>
    {event ? <article className="bm-panel">
      <h2>{event.name}</h2>
      <p>{dateLong(event.date)} · {event.location} · {event.access}</p>
      {event.date >= day() ? <Evidence source={{ ...event.source, label: "Book with the organizer" }} /> : <p>Event has passed.</p>}
      <ol className="bm-steps">
        <li><strong>{event.when}</strong><blockquote>{approach.opener}</blockquote><Button className="bm-link" onClick={() => copy(approach.opener, "Question")}>Copy question</Button></li>
        <li>{approach.followUp}</li>
      </ol>
    </article> : approach.kind === "partner" && <article className="bm-panel">
      {waiting ? <ol className="bm-steps bm-timeline">
        <li><strong>Intro recorded as sent</strong><small>{dateLong(waiting)}</small></li>
        <li>{approach.followUp}</li>
        <li>{expired ? "Tender closed" : `Check for a reply on ${dateLong(checkDate)}`}</li>
      </ol> : <>
        <ol className="bm-steps">
          <li><strong>Introduce yourself via {person.organization}</strong>{!expired && !progress?.paused && <div className="bm-links bm-contact"><Evidence source={approach.contact} /></div>}</li>
          <li>{approach.followUp}</li>
        </ol>
        <details open={progress && !progress.paused ? true : undefined}><summary>Intro draft</summary>
          <blockquote>{approach.opener}</blockquote><Button className="bm-link" onClick={() => copy(approach.opener, "Intro")}>Copy intro</Button>
        </details>
      </>}
      <div className="bm-panel-actions">
        {expired ? <small>Tender closed</small> : <>
          {!progress && <Button className="bm-link bm-strong" disabled={saving} onClick={() => update("start")}>Start tracking<ArrowRight size={14} aria-hidden /></Button>}
          {progress && !waiting && !progress.paused &&
            <Button className="bm-link bm-strong" disabled={saving} onClick={() => update("sent")}>Mark intro sent</Button>}
          {progress && <Button className="bm-link" disabled={saving} onClick={() => update(progress.paused ? "resume" : "pause")}>{progress.paused ? "Resume" : "Pause"}</Button>}
        </>}
      </div>
      {!waiting && !expired && <small className="bm-progress-note">Send the intro yourself, then mark it sent here.</small>}
      {error && <p role="alert">{error}</p>}
    </article>}
    {map.questions && <div className="bm-page-questions"><Questions map={map} /></div>}
  </section>
}

export function RequirementEvidence({ requirement }: { requirement: NonNullable<BuyerMap["requirement"]> }) {
  return <div className="bm-callout"><FileText size={16} aria-hidden /><div><strong>{requirement.detail}</strong><SourceList sources={requirement.sources} /></div></div>
}
