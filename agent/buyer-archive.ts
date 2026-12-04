import { createHash } from "node:crypto";
import { crc32, inflateRawSync } from "node:zlib";

export const BUYER_PDF_LIMIT = 2 * 1024 * 1024;
type Entry = { id: string; member: string; method: number; offset: number; packed: number; size: number; crc: number };
const namedQuestionnaire = /\b(?:sq|dpsq|questionnaire|espd|dume|eigenerkl[äa]rung|declaration)\b/i;

/** Read bounded ZIP metadata only. Never open nested archives or write archive paths to disk. */
export function buyerArchiveEntries(bytes: Buffer, publicSource: string): Entry[] {
  const endMin = Math.max(0, bytes.length - 65557);
  let end = bytes.length - 22;
  for (; end >= endMin; end--) {
    if (bytes.readUInt32LE(end) === 0x06054b50 && end + 22 + bytes.readUInt16LE(end + 20) === bytes.length) break;
  }
  if (end < endMin || bytes.readUInt32LE(end + 4) !== 0) return [];
  const count = bytes.readUInt16LE(end + 10);
  const position = bytes.readUInt32LE(end + 16), size = bytes.readUInt32LE(end + 12);
  if (!count || count > 256 || bytes.readUInt16LE(end + 8) !== count || position + size !== end) return [];
  const entries: Entry[] = [];
  let at = position;
  for (let i = 0; i < count; i++) {
    if (at + 46 > end || bytes.readUInt32LE(at) !== 0x02014b50) return [];
    const flags = bytes.readUInt16LE(at + 8), method = bytes.readUInt16LE(at + 10);
    const crc = bytes.readUInt32LE(at + 16), packed = bytes.readUInt32LE(at + 20), size = bytes.readUInt32LE(at + 24);
    const nameLength = bytes.readUInt16LE(at + 28);
    const next = at + 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
    if (next > end) return [];
    const member = bytes.toString("utf8", at + 46, at + 46 + nameLength);
    const offset = bytes.readUInt32LE(at + 42);
    at = next;
    if (flags & 1 || ![0,8].includes(method) || !packed || !size || packed > BUYER_PDF_LIMIT || size > BUYER_PDF_LIMIT ||
        offset + 30 + packed > position || member.length > 240 || /[\x00-\x1f\x7f\\]/.test(member) ||
        member.split("/").some(part=>!part||part===".."||part===".") || !/\.pdf$/i.test(member) ||
        !namedQuestionnaire.test(member.split("/").at(-1)!)) continue;
    const id = createHash("sha256").update(JSON.stringify([publicSource,member,crc])).digest("hex").slice(0,32);
    entries.push({id,member,method,offset,packed,size,crc});
  }
  return at === end ? entries.filter(e=>entries.filter(x=>x.member===e.member).length===1).slice(0,3) : [];
}

export function buyerArchivePdf(bytes: Buffer, source: string, id: string) {
  const e=buyerArchiveEntries(bytes,source).find(entry=>entry.id===id);
  if (!e || bytes.readUInt32LE(e.offset)!==0x04034b50 || (bytes.readUInt16LE(e.offset+6)&1) ||
      bytes.readUInt16LE(e.offset+8)!==e.method) return;
  const nameLength=bytes.readUInt16LE(e.offset+26);
  const start=e.offset+30+nameLength+bytes.readUInt16LE(e.offset+28);
  if (start+e.packed > bytes.length || bytes.toString("utf8",e.offset+30,e.offset+30+nameLength)!==e.member) return;
  try {
    const packed=bytes.subarray(start,start+e.packed);
    const pdf=e.method===0?packed:inflateRawSync(packed,{maxOutputLength:BUYER_PDF_LIMIT});
    if (pdf.length===e.size && crc32(pdf)===e.crc && pdf.subarray(0,5).toString()==="%PDF-") return pdf;
  } catch { /* malformed or oversized */ }
}
