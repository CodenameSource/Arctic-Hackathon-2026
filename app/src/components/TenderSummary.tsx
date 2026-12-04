import { Fit } from "../ds"
import type { Tender } from "../data"
import { chanceBasis, dateLong, deadline, money } from "../tenders"
import "./tender-summary.css"

function officialNotice(source: Tender["source"]) {
  const name = source.name.trim()
  const url = source.url.trim()
  let target: URL | undefined
  try {
    const parsed = new URL(url)
    if ((parsed.protocol === "https:" || parsed.protocol === "http:") && !parsed.username && !parsed.password) target = parsed
  } catch { /* Missing or unusable source */ }
  const isTed = /\bTED\b/i.test(name) || target?.hostname === "ted.europa.eu"
  const id = isTed ? `${name} ${url}`.match(/(?<!\d)\d{5,8}-20\d{2}(?!\d)/)?.[0] : undefined
  return { label: isTed ? "TED notice" : "Official notice", text: id ?? (name && name !== "Notice" ? name : "Open notice"), url: target?.href, id }
}

export function TenderSummary({ tender: t, openCount, closed }: { tender: Tender; openCount: number; closed: boolean }) {
  const source = officialNotice(t.source)
  const date = dateLong(t.deadline)
  const time = t.deadlineNote?.trim().match(/^(\d{1,2}:\d{2})(?:\s+([A-Z]{2,6}|(?:UTC|GMT)[+-]\d{1,2}(?::\d{2})?))?$/i)
  const dateKnown = !Number.isNaN(Date.parse(t.deadline))
  const relative = deadline(t)
  const basis = chanceBasis(t)
  const isEstimate = !closed && t.chance !== null
  const valueNote = t.value == null && /^(?:not stated(?: in (?:the )?notice)?|not published)[.!]?$/i.test(t.valueNote?.trim() ?? "") ? undefined : t.valueNote

  return (
    <section className="ap-section tender-summary-section">
      <dl className="tender-summary" aria-label="Tender summary">
        <div className="tender-summary-cell">
          <dt>Estimated value</dt>
          <dd><span data-summary-value>{t.value == null ? "Not stated" : money(t)}</span>
            {valueNote && <span className="ts-note">{valueNote}</span>}</dd>
        </div>
        <div className="tender-summary-cell">
          <dt>Bid deadline</dt>
          <dd className="ts-num">
            {dateKnown ? <time dateTime={t.deadline}><span className="ts-when" data-summary-value>{date}</span></time>
              : <span className="ts-muted" data-summary-value>{relative}</span>}
            {time ? <span className="ts-time">{time[1]}{time[2] && <span className="ts-tz">{time[2]}</span>}</span>
              : t.deadlineNote && <span className="ts-note">{t.deadlineNote}</span>}
            {dateKnown && (closed || relative === "Rolling") && <span className="ts-note">{closed ? "Closed" : relative}</span>}
          </dd>
        </div>
        <div className="tender-summary-cell">
          <dt>{source.label}</dt>
          <dd>
            {source.url ? <a className={`ts-notice${source.id ? "" : " ts-notice-name"}`} href={source.url} target="_blank" rel="noopener noreferrer"
              aria-label={`Open official notice ${source.id ?? (source.text === "Open notice" ? "" : source.text)} (opens in new tab)`.replace(/  +/g, " ")}>
              <span data-summary-value>{source.text}</span>
              <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="M4 2h6v6M10 2 2.5 9.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" /></svg>
            </a> : <span className="ts-muted" data-summary-value>Not available</span>}
          </dd>
        </div>
        <div className="tender-summary-cell">
          <dt>Fit</dt>
          <dd className="ts-fit ts-num"><span className="ts-marks" aria-hidden="true"><Fit value={t.fit} /></span><span data-summary-value>{t.fit} of 5</span></dd>
        </div>
        <div className="tender-summary-cell">
          <dt>Chance to win</dt>
          <dd><span className={isEstimate ? undefined : "ts-muted"} data-summary-value>{closed ? "—" : t.chance === null ? "No estimate" : `${t.chance}%`}</span>
            <span className="ts-note">{isEstimate && "Estimate · "}{t.odds?.awards ? basis : "No awards on record"}</span></dd>
        </div>
        <div className="tender-summary-cell">
          <dt>Work to qualify</dt>
          <dd><span className="ts-effort" data-summary-value>{closed ? "—" : t.effort}</span>
            {openCount ? <span className="ts-open"><b>{openCount}</b> {openCount === 1 ? "open item" : "open items"}</span> : <span className="ts-note">Nothing open</span>}</dd>
        </div>
      </dl>
    </section>
  )
}
