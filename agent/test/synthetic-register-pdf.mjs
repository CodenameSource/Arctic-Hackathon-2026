export function pdf(text) {
  const stream = text ? `BT /F1 14 Tf 50 700 Td (${text}) Tj ET\n` : "10 10 100 100 re S\n"
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 1 /Kids [3 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ]
  let out = "%PDF-1.4\n"
  const offsets = [0]
  for (const [i,obj] of objects.entries()) {
    offsets.push(out.length)
    out += `${i+1} 0 obj\n${obj}\nendobj\n`
  }
  const xref = out.length
  out += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`
  out += offsets.slice(1).map((offset)=>`${String(offset).padStart(10,"0")} 00000 n \n`).join("")
  out += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(out,"ascii")
}
