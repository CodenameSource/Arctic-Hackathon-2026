import { Buffer } from "node:buffer"
import process from "node:process"

globalThis.fetch = async () => { throw new Error("PDF extraction does not fetch external resources.") }
const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs")

const max = 1_500_000
const chunks = []
let size = 0
for await (const chunk of process.stdin) {
  size += chunk.length
  if (size > max) process.exit(2)
  chunks.push(chunk)
}
const bytes = Buffer.concat(chunks,size)
if (!bytes.subarray(0,8).toString("ascii").startsWith("%PDF-")) process.exit(2)
const task = getDocument({
  data:new Uint8Array(bytes),
  isEvalSupported:false,useSystemFonts:false,disableFontFace:true,
  useWasm:false,useWorkerFetch:false,stopAtErrors:true,
  enableXfa:false,verbosity:0,
})
try {
  const doc = await task.promise
  let text=""
  for (let n=1;n<=Math.min(4,doc.numPages);n++) {
    const page=await doc.getPage(n)
    const reader=page.streamTextContent().getReader()
    try {
      while (text.length<16_000) {
        const {done,value}=await reader.read()
        if (done) break
        for (const item of value.items) {
          if (!("str" in item)) continue
          text += String(item.str).slice(0,16_000-text.length)
          if (text.length >= 16_000) break
          text += item.hasEOL ? "\n" : " "
        }
      }
    } finally { await reader.cancel().catch(()=>{});page.cleanup() }
    text += "\n"
    if (text.length >= 16_000) break
  }
  process.stdout.write(text.trim())
} catch { process.exitCode=2 }
finally { await task.destroy().catch(()=>{}) }
