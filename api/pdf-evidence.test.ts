import test from "node:test"
import assert from "node:assert/strict"
import { searchablePdf,PDF_LIMIT } from "./pdf-evidence.ts"

import { pdf } from "../agent/test/synthetic-register-pdf.mjs"

test("extract an exact registration value from an actual synthetic PDF text layer",async()=>{
  assert.equal(await searchablePdf(pdf("Company registration: HRB 482919")),"Company registration: HRB 482919")
})
test("unreadable scan, invalid MIME, malformed PDF and oversized PDF fail closed",async()=>{
  assert.equal(await searchablePdf(pdf()),undefined)
  assert.equal(await searchablePdf(Buffer.from("<html>not a PDF</html>")),undefined)
  assert.equal(await searchablePdf(Buffer.from("%PDF-1.4 broken.")),undefined)
  const oversized = Buffer.alloc(PDF_LIMIT+1)
  oversized.write("%PDF-1.4")
  assert.equal(await searchablePdf(oversized),undefined)
})
