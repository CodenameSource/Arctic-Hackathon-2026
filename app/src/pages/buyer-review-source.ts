import { OPS, Util, type PDFPageProxy } from "../../../agent/node_modules/pdfjs-dist"

type Box = { x: number; y: number; right: number; bottom: number }
type Line = { text: string; x: number; y: number; right: number; height: number }
export type ReviewDatePart = { id: string; label: string; maxLength: number }
export type ReviewRow = { text: string; id?: string; heading?: boolean; date?: ReviewDatePart[]; choices?: string[] }
export type ReviewPage = { number: number; rows: ReviewRow[]; guidance: string[]; footer: string[] }

// The buyer PDF is the only input. For flattened files, a field needs an
// empty, fully bordered box and a nearby label. Ambiguous controls stay text.
export async function reviewPage(page: PDFPageProxy): Promise<ReviewPage> {
  const view = page.getViewport({ scale: 1 })
  const { items } = await page.getTextContent()
  const byLine: Line[] = []
  for (const item of items) {
    if (!("str" in item) || !item.str.trim()) continue
    const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5])
    byLine.push({ text: item.str.trim(), x, y, right: x + item.width, height: item.height })
  }
  byLine.sort((a,b) => a.y - b.y || a.x-b.x)
  const lines: Line[] = []
  for (const line of byLine) {
    const prev = lines.at(-1)
    if (prev && Math.abs(prev.y-line.y)<1.5 && line.x>=prev.x && line.x-prev.right<14 && line.x-prev.right>-3) {
      prev.text += " " + line.text; prev.right = line.right
    } else lines.push(line)
  }
  const fields = new Map<number, string>()
  const used = new Set<number>()
  function attach(box: Box, id: string, matchText?: string) {
    const candidates = lines.flatMap((line,i) => {
      const gap = box.y-line.y
      return gap>=-1 && gap<=22 && Math.abs(box.x-line.x)<=(matchText?16:8) && !used.has(i) &&
        (!matchText || line.text === matchText) ? [{gap,i}] : []
    }).sort((a,b)=>a.gap-b.gap)
    const best = candidates[0]
    if (!best || (candidates[1] && candidates[1].gap-best.gap < 2)) return
    const label=lines[best.i].text
    if (label.length>160 || /\b(signature|sign here|attest\w*|certify|certification|certifying|swear|unterschrift|unterschreiben|signature du)\b/i.test(label)) return
    used.add(best.i); fields.set(best.i,id)
  }
  const annotations = await page.getAnnotations()
  if (annotations.some(a=>a.subtype==="Widget")) {
    for (const a of annotations) {
      if (a.subtype!=="Widget" || a.fieldType!=="Tx" || a.readOnly || a.password || a.actions || !Array.isArray(a.rect) || !a.alternativeText?.trim()) continue
      const [x,y] = view.convertToViewportPoint(a.rect[0], a.rect[1])
      const [r,b] = view.convertToViewportPoint(a.rect[2], a.rect[3])
      attach({x:Math.min(x,r), y:Math.min(y,b), right:Math.max(x,r), bottom:Math.max(y,b)}, "w"+a.id.replace(/[^\w-]/g,""), a.alternativeText.trim())
    }
  } else if (page.rotate === 0 && lines.length) {
    const { fnArray, argsArray } = await page.getOperatorList()
    let matrix=[1,0,0,1,0,0], fill=""
    const stack: {matrix:number[];fill:string}[]=[]
    const blanks: Box[]=[], edges: Box[]=[]
    for(let i=0;i<fnArray.length;i++){
      const op=fnArray[i], args=argsArray[i]
      if(op===OPS.save) stack.push({matrix,fill})
      else if(op===OPS.restore){const last=stack.pop();if(last){matrix=last.matrix;fill=last.fill}}
      else if(op===OPS.transform) matrix=Util.transform(matrix,args)
      else if(op===OPS.setFillRGBColor) fill=args[0]
      else if(op===OPS.constructPath && args?.[0]===OPS.fill && args[1]?.length===1 && args[2] && !matrix[1] && !matrix[2]){
        const bounds=args[2], data=args[1][0]
        if (![13,16].includes(data.length) || data[0]!==0 || ![3,6,9].every(k=>data[k]===1)) continue
        const [px,py]=view.convertToViewportPoint(matrix[0]*bounds[0]+matrix[4],matrix[3]*bounds[1]+matrix[5])
        const [qx,qy]=view.convertToViewportPoint(matrix[0]*bounds[2]+matrix[4],matrix[3]*bounds[3]+matrix[5])
        const box={x:Math.min(px,qx),y:Math.min(py,qy),right:Math.max(px,qx),bottom:Math.max(py,qy)}
        const w=box.right-box.x,h=box.bottom-box.y
        if(box.x<0||box.y<0||box.right>view.width||box.bottom>view.height) continue
        if(fill==="#ffffff" && w>=85 && h>=14 && h<=160) blanks.push(box)
        else if(/^#[0-9a-f]{6}$/.test(fill) && fill!=="#ffffff" && ((w<=3 && h>=14)||(h<=3 && w>=85))) edges.push(box)
      }
    }
    const close=(a:number,b:number)=>Math.abs(a-b)<=1.6
    for (const box of blanks) {
      const horizontal=(at:number)=>edges.some(e=>close(e.x,box.x)&&close(e.right,box.right)&&close(e.y,at)&&e.bottom-e.y<=3)
      const vertical=(at:number)=>edges.some(e=>close(e.y,box.y)&&close(e.bottom,box.bottom)&&close(e.x,at)&&e.right-e.x<=3)
      if(!horizontal(box.y)||!horizontal(box.bottom)||!vertical(box.x)||!vertical(box.right)) continue
      if(lines.some(l=>l.y>box.y+2 && l.y<=box.bottom && l.right>box.x && l.x<box.right)) continue
      attach(box,"b"+[box.x,box.y,box.right,box.bottom].map(n=>Math.round(n*10)).join("-"))
    }
  }
  // Recognize only complete, spatially matched control labels. Leave anything
  // ambiguous untouched rather than inventing choices or dropping buyer text.
  const draftId = (line: Line) => `p${page.pageNumber}-b-${[line.x,line.y,line.right].map(n=>Math.round(n*10)).join("-")}`
  function groupedControl(i: number): {row: ReviewRow; count: number} | undefined {
    const trio = lines.slice(i, i + 3)
    const [label, caption, placeholder] = trio
    if (trio.length === 3 && !trio.some((_, j) => fields.has(i + j)) &&
      label.text === "Country" && caption.text === label.text && placeholder.text === "Select a country" &&
      caption.x >= label.x && caption.x - label.x <= 14 && Math.abs(placeholder.x - caption.x) <= 3 &&
      caption.y - label.y >= 10 && caption.y - label.y <= 40 &&
      placeholder.y - caption.y >= 10 && placeholder.y - caption.y <= 40)
      return {row:{text:label.text,id:draftId(label)}, count:3}
    const options = lines.slice(i,i+4)
    if (options.length===4 && !options.some((_,j)=>fields.has(i+j)) &&
      options.map(line=>line.text).join("|")==="Yes|No|Not|applicable" &&
      options.slice(0,3).every((line,j)=>Math.abs(line.y-options[0].y)<2 && (!j || line.x-options[j-1].x>20)) &&
      Math.abs(options[2].x-options[3].x)<3 && options[3].y-options[2].y>5 && options[3].y-options[2].y<17) {
      return {row:{text:"",choices:["Yes","No","Not applicable"]},count:4}
    }
    const date = lines.slice(i, i + 6)
    if (date.length !== 6 || date.some((_, j) => fields.has(i + j))) return
    const names = date.slice(0, 3), formats = date.slice(3)
    if (names.map(row => row.text).join("|") === "Day|Month|Year" &&
      formats.map(row => row.text).join("|") === "(DD)|(MM)|(YYYY)" &&
      names.every((row, j) => Math.abs(row.y - names[0].y) <= 2 &&
        Math.abs(formats[j].x - row.x) <= 3 && Math.abs(formats[j].y - formats[0].y) <= 2 &&
        formats[j].y - row.y >= 5 && formats[j].y - row.y <= 22) &&
      names[0].x < names[1].x && names[1].x < names[2].x)
      return {row:{text:"",date:names.map((row,j)=>({id:draftId(row),label:row.text+" "+formats[j].text,maxLength:j===2?4:2}))},count:6}
  }
  // Move only an explicitly labelled source-right column. Do not invent
  // guidance from body paragraphs, nor treat app instructions as buyer wording.
  const noteIndices = new Set<number>()
  const guidance: string[] = []
  for (const [i,title] of lines.entries()) {
    if (title.text !== "Guidance" || title.x < view.width*.56 || fields.has(i)) continue
    const note: string[] = []
    let end=title.y
    for (let j=i+1;j<lines.length;j++) {
      const line=lines[j]
      if (line.y-end>23) break
      if (Math.abs(line.x-title.x)>4 || line.y<=title.y || fields.has(j)) continue
      noteIndices.add(j);note.push(line.text);end=line.y
    }
    if (note.length) {noteIndices.add(i);guidance.push(note.join(" "))}
  }

  const footerIndices = new Set<number>()
  const footer: string[] = []
  const pageNumber = lines.find(line=>line.y>view.height*.9 && /^\d+\/\d+$/.test(line.text))
  if (pageNumber) lines.forEach((line,i)=>{
    if (Math.abs(line.y-pageNumber.y)<2 && (line===pageNumber || line.text.startsWith("©"))) {
      footerIndices.add(i);footer.push(line.text)
    }
  })
  const rows: ReviewRow[] = []
  let previous: Line | undefined
  for (let i=0;i<lines.length;i++) {
    if (noteIndices.has(i)||footerIndices.has(i)) continue
    const group = groupedControl(i)
    if (group) {
      rows.push(group.row)
      i += group.count-1
      previous = undefined
      continue
    }
    const line=lines[i]
    const field = fields.get(i)
    const heading = line.height>=17 || /^(?:\d{1,3}\.\s+\p{Lu}|(?:Part|Section|Abschnitt|Teil) [\dIVX]+(?:[.: —–-]|$))/u.test(line.text)
    const last = rows.at(-1)
    const sameTrack = previous && Math.abs(line.x-previous.x)<4 &&
      Math.abs(line.height-previous.height)<=1.2 && line.y-previous.y>4 &&
      line.y-previous.y<=Math.max(17, previous.height*1.35)
    // Keep source paragraphs together when their lines share coordinates.
    // Nearby labels, fields, right-column guidance and section starts stay distinct.
    const wrap = sameTrack && last && !last.id && !last.date && !last.choices && !field &&
      (!heading || last.heading && line.height>=17) && !/[.!?:]$/.test(last.text) &&
      (last.heading || previous!.right-previous!.x>75 || /^\p{Ll}/u.test(line.text))
    if (wrap) last.text += " " + line.text
    else rows.push({text:line.text,id:field ? `p${page.pageNumber}-${field}` : undefined,heading})
    previous=line
  }
  return {number:page.pageNumber,rows,guidance,footer}
}
