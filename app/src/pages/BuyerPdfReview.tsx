import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Download } from "lucide-react"
import { getDocument, GlobalWorkerOptions, TextLayer, type PDFDocumentProxy, type RenderTask } from "../../../agent/node_modules/pdfjs-dist"
import workerUrl from "../../../agent/node_modules/pdfjs-dist/build/pdf.worker.min.mjs?url"
import { api } from "../api"
import { Button } from "@/components/ui/button"
import "./buyer-pdf-review.css"

GlobalWorkerOptions.workerSrc = workerUrl
type Note = {text:string;quote:string}
type Draft = {revision:string; notes:Record<number,Note>}
type Original = {title:string;source:string;via:string;portal?:string;digest:string;pdf:string;draft:Draft|null;oldDraft:boolean}
const empty:Note={text:"",quote:""}

export default function BuyerPdfReview({ tender, originalId }: {tender:string;originalId:string}) {
  const path = `/v1/tenders/${encodeURIComponent(tender)}/buyer-documents/original/${originalId}`
  const back = `#/tenders/${encodeURIComponent(tender)}/official-form`
  const [original,setOriginal] = useState<Original>()
  const [draft,setDraft] = useState<Draft|null>(null)
  const [local,setLocal] = useState<Record<number,Note>>({})
  const [page,setPage] = useState(1)
  const [width,setWidth] = useState(700)
  const [doc,setDoc] = useState<PDFDocumentProxy>()
  const [problem,setProblem] = useState("")
  const [paint,setPaint] = useState("")
  const [saveMessage,setSaveMessage] = useState("")
  const [busy,setBusy] = useState(false)
  const [selection,setSelection] = useState("")
  const wrapper = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const text = useRef<HTMLDivElement>(null)
  const live = useRef(true)
  useEffect(()=>{
    live.current=true
    let cancelled=false
    let task:ReturnType<typeof getDocument>|undefined
    void api<Original>(path).then(async data=>{
      if(cancelled)return
      setOriginal(data);setDraft(data.draft)
      const bytes=Uint8Array.from(atob(data.pdf),c=>c.charCodeAt(0))
      task=getDocument({data:bytes,enableXfa:false,disableAutoFetch:true,disableStream:true,useWorkerFetch:false})
      const loaded=await task.promise
      if(!cancelled)setDoc(loaded)
    }).catch(()=>{if(!cancelled)setProblem("Couldn’t open this PDF. Use the buyer’s source.")})
    return ()=>{live.current=false;cancelled=true;void task?.destroy()}
  },[path])
  useEffect(()=>{
    const target=wrapper.current
    if(!target)return
    const resize=new ResizeObserver(([entry])=>setWidth(Math.floor(entry.contentRect.width)))
    resize.observe(target)
    return ()=>resize.disconnect()
  },[])
  useEffect(()=>{
    const surface=canvas.current, overlay=text.current
    if(!doc||!surface||!overlay)return
    let cancelled=false, render:RenderTask|undefined, layer:TextLayer|undefined
    overlay.replaceChildren()
    const ctx=surface.getContext("2d");ctx?.clearRect(0,0,surface.width,surface.height)
    setPaint("Loading page…")
    void doc.getPage(page).then(async current=>{
      if(cancelled)return
      const natural=current.getViewport({scale:1})
      const scale=Math.min(1.6,Math.max(260,width-28)/natural.width)
      const viewport=current.getViewport({scale})
      const pixel=Math.min(window.devicePixelRatio || 1,1.7)
      surface.width=Math.floor(viewport.width*pixel);surface.height=Math.floor(viewport.height*pixel)
      surface.style.width=`${viewport.width}px`;surface.style.height=`${viewport.height}px`
      overlay.style.setProperty("--total-scale-factor",String(scale))
      render=current.render({canvas:surface,viewport,transform:pixel===1?undefined:[pixel,0,0,pixel,0,0],annotationMode:0})
      await render.promise
      if(cancelled)return
      setPaint("")
      layer=new TextLayer({textContentSource:current.streamTextContent(),container:overlay,viewport})
      await layer.render()
    }).catch(()=>{if(!cancelled)setPaint("Couldn’t render this page.")})
    return ()=>{cancelled=true;render?.cancel();layer?.cancel()}
  },[doc,page,width])

  const current=local[page]??draft?.notes[page]??empty
  const dirty=!!local[page]
  const setNote=(note:Note)=>{setLocal(old=>({...old,[page]:note}));setSaveMessage("")}
  function chosen() {
    const s=window.getSelection()
    if(s && s.anchorNode && s.focusNode && text.current?.contains(s.anchorNode) && text.current.contains(s.focusNode))
      setSelection(s.toString().trim().slice(0,500))
    else setSelection("")
  }
  function changePage(next:number) {
    setSelection(""); window.getSelection()?.removeAllRanges();setSaveMessage("");setPage(next)
  }
  async function save() {
    if(!original||busy||!dirty||original.oldDraft)return
    setBusy(true);setSaveMessage("")
    try {
      const updated=await api<Draft>(path,{method:"PUT",json:{page,text:current.text,quote:current.quote,digest:original.digest,revision:draft?.revision??null}})
      if(!live.current)return
      setDraft(updated)
      setLocal(old=>{const next={...old};delete next[page];return next})
      setSaveMessage("Saved to this workspace.")
    }catch(error){if(live.current)setSaveMessage(error instanceof Error ? error.message : "Couldn’t save notes.")}
    finally{if(live.current)setBusy(false)}
  }
  function download() {
    if(!original)return
    const bytes=Uint8Array.from(atob(original.pdf),c=>c.charCodeAt(0))
    const url=URL.createObjectURL(new Blob([bytes],{type:"application/pdf"}))
    const link=document.createElement("a");link.href=url;link.download=original.title;link.click()
    setTimeout(()=>URL.revokeObjectURL(url),30_000)
  }
  return <section className="cpdf-review">
    <header className="cpdf-source">
      <a className="bm-link" href={back}><ArrowLeft size={15} aria-hidden /> Buyer documents</a>
      <div className="cpdf-title"><small>Buyer’s original · Read-only</small><h1>{original?.title ?? "Official buyer PDF"}</h1></div>
      {original && <div className="cpdf-actions">
        <a className="td-btn is-outline" href={original.source} target="_blank" rel="noopener noreferrer">Open source <ArrowUpRight size={14} aria-hidden /></a>
        <Button className="td-btn is-outline" onClick={download}><Download size={14} aria-hidden /> Download original</Button>
        {original.portal && <a className="td-btn is-outline" href={original.portal} target="_blank" rel="noopener noreferrer">Supplier portal <ArrowUpRight size={14} aria-hidden /></a>}
      </div>}
    </header>
    <div className="cpdf-grid">
      <div className="cpdf-area" ref={wrapper}>
        <nav className="cpdf-nav" aria-label="PDF pages">
          <button type="button" className="td-btn is-outline" onClick={()=>changePage(page-1)} disabled={page<=1||busy} aria-label="Previous PDF page"><ChevronLeft size={15} aria-hidden /></button>
          <span>Page {page}{doc ? ` of ${doc.numPages}` : ""}</span>
          <button type="button" className="td-btn is-outline" onClick={()=>changePage(page+1)} disabled={!doc||page>=doc.numPages||busy} aria-label="Next PDF page"><ChevronRight size={15} aria-hidden /></button>
        </nav>
        {problem ? <p role="alert">{problem}</p> : !doc ? <p role="status">Opening the original…</p> : paint && <p role="status">{paint}</p>}
        <div className="cpdf-paper" hidden={!!problem||!doc} onPointerUp={chosen} onKeyUp={chosen}>
          <canvas ref={canvas} aria-label={`Original PDF, page ${page}`} />
          <div className="cpdf-text" ref={text} />
        </div>
      </div>
      <aside className="cpdf-notes" aria-label="Working answers and notes">
        <h2>Working answers &amp; notes</h2>
        <p>Page {page} · Not part of the buyer’s PDF</p>
        {original?.oldDraft && <p role="alert">The buyer replaced this PDF. Earlier notes were kept.</p>}
        {selection && !original?.oldDraft && <Button className="td-btn is-outline" disabled={busy} onClick={()=>{setNote({...current,quote:selection});setSelection("")}}>Keep selected quote</Button>}
        {!!current.quote && <div className="cpdf-quote"><blockquote>{current.quote}</blockquote>
          {!original?.oldDraft && <button className="bm-link" type="button" disabled={busy} onClick={()=>setNote({...current,quote:""})}>Remove quote</button>}
        </div>}
        <label htmlFor="buyer-working-answer">Answer or note</label>
        <textarea id="buyer-working-answer" disabled={!doc||busy||original?.oldDraft} maxLength={4000} value={current.text} onChange={e=>setNote({...current,text:e.currentTarget.value})} />
        <Button className="td-btn is-outline" disabled={!dirty||busy||original?.oldDraft} onClick={()=>void save()}>{busy ? "Saving…" : "Save note"}</Button>
        {saveMessage && <p role="status">{saveMessage}</p>}
      </aside>
    </div>
  </section>
}
