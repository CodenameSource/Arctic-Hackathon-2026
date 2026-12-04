import { useEffect, useRef, useState } from "react"
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from "../../../agent/node_modules/pdfjs-dist"
import workerUrl from "../../../agent/node_modules/pdfjs-dist/build/pdf.worker.min.mjs?url"
import { api } from "../api"
import { Button } from "@/components/ui/button"
import { reviewPage, type ReviewPage } from "./buyer-review-source"
import "./chemnitz-form-review.css"
import "./buyer-pdf-review.css"

GlobalWorkerOptions.workerSrc = workerUrl
type Draft = {revision:string; answers:Record<string,string>}
type Original = {title:string;source:string;portal?:string;digest:string;pdf:string;draft:Draft|null;oldDraft:boolean}
const chunk=8

export default function BuyerPdfReview({ tender, originalId, buyer }: {tender:string;originalId:string;buyer:string}) {
  const path = `/v1/tenders/${encodeURIComponent(tender)}/buyer-documents/original/${originalId}`
  const back = `#/tenders/${encodeURIComponent(tender)}`
  const [original,setOriginal] = useState<Original>()
  const [draft,setDraft] = useState<Draft|null>(null)
  const [answers,setAnswers] = useState<Record<string,string>>({})
  const [doc,setDoc] = useState<PDFDocumentProxy>()
  const [pages,setPages] = useState<ReviewPage[]>([])
  const [limit,setLimit] = useState(chunk)
  const [problem,setProblem] = useState("")
  const [message,setMessage] = useState("")
  const [busy,setBusy] = useState(false)
  const pagesRef=useRef<ReviewPage[]>([])
  const alive=useRef(true)
  useEffect(()=>{
    alive.current=true
    let cancelled=false
    let task:ReturnType<typeof getDocument>|undefined
    void api<Original>(path).then(async data=>{
      if(cancelled)return
      setOriginal(data);setDraft(data.draft);setAnswers(data.draft?.answers??{})
      task=getDocument({data:Uint8Array.from(atob(data.pdf),c=>c.charCodeAt(0)),enableXfa:false,useWorkerFetch:false,useWasm:false})
      const loaded=await task.promise
      if(!cancelled)setDoc(loaded)
    }).catch(()=>{if(!cancelled)setProblem("Couldn’t open this PDF. Use the buyer’s original.")})
    return ()=>{alive.current=false;cancelled=true;void task?.destroy()}
  },[path])
  useEffect(()=>{
    if(!doc)return
    let cancelled=false
    void (async()=>{
      for(let n=pagesRef.current.length+1;n<=Math.min(limit,doc.numPages);n++) {
        const page=await doc.getPage(n)
        const model=await reviewPage(page)
        if(cancelled)return
        pagesRef.current=[...pagesRef.current,model]
        setPages(pagesRef.current)
        page.cleanup()
      }
    })().catch(()=>{if(!cancelled)setProblem("Some pages couldn’t be read. Use the buyer’s original.")})
    return ()=>{cancelled=true}
  },[doc,limit])
  const dirty=JSON.stringify(answers)!==JSON.stringify(draft?.answers??{})
  const visibleFields=pages.flatMap(p=>p.rows.flatMap(row=>row.id?[row.id]:row.date?.map(part=>part.id)??[]))
  const allPagesLoaded=!!doc && pages.length===doc.numPages
  const firstOpen=visibleFields.find(id=>!answers[id]?.trim())
  async function save() {
    if(!original||busy||!dirty||original.oldDraft)return
    setBusy(true);setMessage("")
    try {
      const updated=await api<Draft>(path,{method:"PUT",json:{answers,digest:original.digest,revision:draft?.revision??null}})
      if(!alive.current)return
      setDraft(updated);setAnswers(updated.answers);setMessage("Draft saved.")
    }catch(error){if(alive.current)setMessage(error instanceof Error ? error.message : "Couldn’t save draft.")}
    finally{if(alive.current)setBusy(false)}
  }
  function download() {
    if(!original)return
    const bytes=Uint8Array.from(atob(original.pdf),c=>c.charCodeAt(0))
    const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}))
    const link=document.createElement("a");link.href=url;link.download=original.title;link.click()
    setTimeout(()=>URL.revokeObjectURL(url),30_000)
  }
  return <div className="cf-document cf-buyer-pdf">
    <header className="bar"><div className="bar-in">
      <a className="td-btn is-line is-sm bar-back" href={back} onClick={e=>{if(dirty&&!window.confirm("Leave without saving this working copy?"))e.preventDefault()}}><span aria-hidden="true">←</span> Back to tender</a>
      <div className="src">
        <span className="td-label">{buyer}<span className="cf-buyer-wide-label"> · Official buyer document</span></span>
        <p className="src-title"><span className="td-tag is-line">Draft</span>{original?.title ?? "Buyer document"}</p>
      </div>
      {visibleFields.length>0 && <button className="td-link" type="button" disabled={!firstOpen} onClick={()=>{if(firstOpen)document.getElementById(firstOpen)?.focus()}}><i className={firstOpen?"sq":"sq done"} aria-hidden="true"/><u>{visibleFields.filter(id=>!answers[id]?.trim()).length} open{!allPagesLoaded && <span className="cf-buyer-wide-label"> on loaded pages</span>}</u></button>}
      <Button className="td-btn is-line" disabled={!dirty||busy||original?.oldDraft} onClick={()=>void save()}>{busy?"Saving…":"Save draft"}</Button>
      {original && <Button className="td-btn is-primary" aria-label="Download official PDF" onClick={download}><span className="cf-buyer-wide-label">Download official PDF</span><span className="cf-buyer-compact-label" aria-hidden="true">Official PDF</span><span aria-hidden="true">↓</span></Button>}
    </div>
    {(message||dirty||original?.oldDraft) && <div className="cf-save-state"><p role="status">{original?.oldDraft?"The buyer replaced this PDF. Earlier answers were kept.":message||"Unsaved edits"}</p></div>}
    </header>
    <div className="form-main"><div className="doc">
      <div className="sheet paper-head"><h1>{original?.title ?? "Buyer document"}</h1>
        {problem ? <p role="alert">{problem}</p> : !pages.length && <p role="status">Reading the buyer’s document…</p>}
      </div>
      <aside className="margin"><span className="td-label lead-label">Review notes · not in draft</span>
        <p>{allPagesLoaded && !visibleFields.length ? "No editable fields found. Use the original." : "Save answers here. Submit only through the buyer’s own process."}</p>
        {original && <p><a className="td-btn is-line" href={original.source} target="_blank" rel="noopener noreferrer">Buyer source ↗</a></p>}
        {original?.portal && <p><a className="td-btn is-line" href={original.portal} target="_blank" rel="noopener noreferrer">Supplier portal ↗</a></p>}
      </aside>
      {pages.map(page=><PageRows key={page.number} page={page} answers={answers} disabled={busy||!!original?.oldDraft}
        change={(id,value)=>{setMessage("");setAnswers(old=>{const next={...old};if(value)next[id]=value;else delete next[id];return next})}}/>)}
      {!!doc && !problem && pages.length<doc.numPages && <section className="sheet">
        <Button className="td-btn is-line" disabled={pages.length<limit} onClick={()=>setLimit(n=>n+chunk)}>{pages.length<limit?"Reading pages…":"Show next pages"}</Button>
      </section>}
    </div></div>
  </div>
}

function PageRows({page,answers,disabled,change}:{page:ReviewPage;answers:Record<string,string>;disabled:boolean;change:(id:string,value:string)=>void}) {
  return <>
    <section className="sheet cf-buyer-page" aria-label={`Buyer PDF page ${page.number}`}>
      <h2 className="td-label cf-buyer-page-label">Page {page.number}</h2>
      {!page.rows.length && <p>No readable text on this page.</p>}
      {page.rows.map((row,index)=>row.id ? <div className="row cf-buyer-field" key={row.id}><label htmlFor={row.id}>{row.text}</label>
        <input className="blank" id={row.id} maxLength={1000} value={answers[row.id]??""} disabled={disabled} onChange={e=>change(row.id!,e.currentTarget.value)}/></div> :
        row.date ? <fieldset className="cf-buyer-date" key={row.date[0].id} aria-label="Date">
          {row.date.map(({id,label,maxLength})=><div key={id}><label htmlFor={id}>{label}</label>
            <input className="blank" id={id} type="text" inputMode="numeric" pattern={`[0-9]{0,${maxLength}}`} maxLength={maxLength}
              value={answers[id]??""} disabled={disabled} onChange={e=>change(id,e.currentTarget.value.replace(/[^0-9]/g,""))}/></div>)}
        </fieldset> :
        row.choices ? <ul className="cf-buyer-choices" key={index}>{row.choices.map(option=><li key={option}>{option}</li>)}</ul> :
        row.heading ? <h3 key={index}>{row.text}</h3> : <p className="cf-buyer-paragraph" key={index}>{row.text}</p>)}
      {!!page.footer.length && <footer className="cf-buyer-footer">{page.footer.map(text=><span key={text}>{text}</span>)}</footer>}
    </section>
    {page.guidance.length>0 && <aside className="margin cf-buyer-guidance" aria-label={`Buyer guidance for page ${page.number}`}>
      <span className="td-label lead-label">Buyer guidance · Page {page.number}</span>
      {page.guidance.map((text,i)=><p key={i}>{text}</p>)}
    </aside>}
    {!page.guidance.length && <div className="cf-buyer-empty-margin" aria-hidden="true"/>}
  </>
}
