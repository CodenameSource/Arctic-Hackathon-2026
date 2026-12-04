import { execFile } from "node:child_process"
import { fileURLToPath } from "node:url"

export const PDF_LIMIT = 1_500_000
const childPath = fileURLToPath(new URL("../agent/pdf-evidence-child.mjs",import.meta.url))
const moduleDir = fileURLToPath(new URL("../agent/node_modules",import.meta.url))
let active = 0

/** Only the first four text pages of a small PDF. No OCR, shell, files, or inherited credentials. */
export async function searchablePdf(bytes:Buffer):Promise<string|undefined> {
  if (bytes.length > PDF_LIMIT || !bytes.subarray(0,8).toString("ascii").startsWith("%PDF-") || active >= 2) return
  active++
  try {
    return await new Promise((resolve) => {
      const child = execFile(process.execPath,[
        "--max-old-space-size=96","--permission",`--allow-fs-read=${childPath}`,`--allow-fs-read=${moduleDir}`,childPath,
      ],{
        encoding:"utf8",timeout:3500,killSignal:"SIGKILL",maxBuffer:48_000,env:{LANG:"C.UTF-8"},
      },(error,stdout)=>resolve(!error && stdout.trim() ? stdout.trim() : undefined))
      child.stdin?.on("error",()=>{})
      child.stdin?.end(bytes)
    })
  } finally { active-- }
}
