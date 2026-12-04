import test from "node:test";
import assert from "node:assert/strict";
import { crc32, deflateRawSync } from "node:zlib";
import { buyerArchiveEntries,buyerArchivePdf } from "./buyer-archive.ts";
import { buyerNotice,discoverBuyerDocuments } from "./buyer-documents.ts";

function zip(name:string, payload:Buffer, method=8) {
 const file=Buffer.from(name), packed=method===8?deflateRawSync(payload):payload, crc=crc32(payload);
 const local=Buffer.alloc(30), directory=Buffer.alloc(46), end=Buffer.alloc(22);
 local.writeUInt32LE(0x04034b50);local.writeUInt16LE(method,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(payload.length,22);local.writeUInt16LE(file.length,26);
 directory.writeUInt32LE(0x02014b50);directory.writeUInt16LE(method,10);directory.writeUInt32LE(crc,16);directory.writeUInt32LE(packed.length,20);directory.writeUInt32LE(payload.length,24);directory.writeUInt16LE(file.length,28);
 end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(directory.length+file.length,12);end.writeUInt32LE(local.length+file.length+packed.length,16);
 return Buffer.concat([local,file,packed,directory,file,end]);
}
const pdf=Buffer.from("%PDF-1.6 synthetic fixture");
test("extracts only exact bounded PDF bytes backed by the named original with an identity bound to source",()=>{
 for(const method of [0,8]){
  const source="https://buyer.example.org/pack.zip";
  const bytes=zip("evidence/Buyer Questionnaire.pdf",pdf,method);
  const [e]=buyerArchiveEntries(bytes,source);
  assert.deepEqual(buyerArchivePdf(bytes,source,e.id),pdf);
  assert.equal(buyerArchivePdf(bytes,source+"?other",e.id),undefined);
  assert.equal(buyerArchivePdf(bytes.subarray(0,-2),source,e.id),undefined);
 }
 assert.deepEqual(buyerArchiveEntries(zip("../Questionnaire.pdf",pdf),"a"),[]);
 assert.deepEqual(buyerArchiveEntries(zip("Nested Questionnaire.zip",pdf),"a"),[]);
 assert.deepEqual(buyerArchiveEntries(zip("Price guide.pdf",pdf),"a"),[]);
});
const doc=(url:string,text:string)=>({url,text,format:"html" as const,complete:true});
test("two unrelated tenders get their own official sources and no guessed form fields or login fetch",async()=>{
 const srs="https://supplierregistration.cabinetoffice.gov.uk/dps/SYNTHETIC-01";
 const portal="https://supplierregistration.cabinetoffice.gov.uk/dps-supplier/SYNTHETIC-01";
 const zipUrl="https://supplierregistration.cabinetoffice.gov.uk/download/open?fr=SYNTHETIC_PACK";
 const firstNotice=buyerNotice(`---\nsource: {url: "${srs}"}\n---\n`)!;
 const first=await discoverBuyerDocuments(firstNotice,async url=>{
  assert.equal(url,srs,"must not open authenticated supplier portal");
  return doc(url,`<a href="${zipUrl}">Bid Pack</a><a href="${portal}">Access as a Supplier</a>`);
 },async url=>{
  assert.equal(url,zipUrl);
  return zip("Bidder SQ.pdf",pdf);
 });
 assert.equal(first.documents[0].title,"Bidder SQ.pdf");
 assert.ok(first.documents[0].originalId && first.documents[1].archive && first.portals[0].supplier);
 const secondNotice=buyerNotice('---\nsource: {url: https://buyer.example.org/notices/SYNTHETIC-02}\n---\n')!;
 const second=await discoverBuyerDocuments(secondNotice,async url=>doc(url,'<a href="/bidder/Declaration.docx">Declaration</a>'),async()=>assert.fail("no archive to fetch"));
 assert.deepEqual(second.documents.map(x=>x.url),["https://buyer.example.org/bidder/Declaration.docx"]);
 assert.equal(second.documents[0].originalId,undefined);
 assert.ok([...first.documents,...second.documents].every(x=>!("fields" in x)));
});
