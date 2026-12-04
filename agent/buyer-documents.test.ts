import test from "node:test";
import assert from "node:assert/strict";
import { buyerNotice, discoverBuyerDocuments, linkedBuyerDocuments, noticeReadUrl } from "./buyer-documents.ts";

const notice = "https://ted.europa.eu/en/notice/-/detail/800874-2026";
const xml = "https://ted.europa.eu/en/notice/800874-2026/xml";
const portal = "https://buyer.example.org/tender/123";
const folder = "https://buyer.example.org/documents/123";
const other = "https://different.example.org/admin";
const docx = "https://buyer.example.org/documents/123/declaration.docx";
const pdf = "https://buyer.example.org/documents/123/response.pdf";

test("exact TED XML maps only the document reference, never the submission or author home URL", () => {
  assert.equal(noticeReadUrl(notice), xml);
  assert.equal(noticeReadUrl("https://ted.europa.eu.example.org/en/notice/-/detail/800874-2026"),
    "https://ted.europa.eu.example.org/en/notice/-/detail/800874-2026");
  const parsed = linkedBuyerDocuments({ url: xml, complete: true, format: "xml", text:
    `<?xml version="1.0"?><ContractNotice><cac:TenderSubmission> <cbc:URI>${other}</cbc:URI></cac:TenderSubmission>
     <cac:CallForTendersDocumentReference><cac:Attachment><cac:ExternalReference><cbc:URI>${portal}</cbc:URI></cac:ExternalReference></cac:Attachment></cac:CallForTendersDocumentReference>
     <cac:CallForTendersDocumentReference><cbc:URI>https://127.0.0.1/secret</cbc:URI></cac:CallForTendersDocumentReference>
     </ContractNotice>`,
  }, true);
  assert.deepEqual(parsed.portals.map((link) => link.url), [portal]);
  assert.deepEqual(parsed.documents, []);
});

test("discovers exact document links, never converts partial or scanned documents into editable plans", async () => {
  const calls: string[] = [];
  const page = await discoverBuyerDocuments(notice, async (url) => {
    calls.push(url);
    const src = url === xml ? `<ContractNotice><cac:CallForTendersDocumentReference><cbc:URI>${portal}</cbc:URI></cac:CallForTendersDocumentReference></ContractNotice>`
      : url === portal ? `<a href="${folder}">Procurement documents</a><a href="${other}">Procurement documents</a>`
      : url === folder ? `<a href="123/declaration.docx">Declaration</a><a href="${pdf}">Scanned response</a><p>Name of bidder: _____________</p><a href="${other}">Procurement documents</a>` : null;
    return src ? { url, text: src, format: url === xml ? "xml" : "html", complete: true } : undefined;
  });
  assert.deepEqual(calls, [xml, portal, folder]);
  assert.deepEqual(page.documents.map(({ url }) => url), [docx, pdf]);
  assert.ok(page.documents.every((entry) => !("fields" in entry)));
  assert.equal(page.status, "found");
});

test("distinguishes no linked forms, partial lookup, and a blocked notice; retains portal on failure", async () => {
  const absent = await discoverBuyerDocuments(notice, async () => undefined);
  assert.deepEqual(absent, { notice, documents: [], portals: [], status: "unavailable" });
  const blocked = await discoverBuyerDocuments(notice, async () => ({ url: xml, text: "<p>Please verify that you're not a robot</p>", format: "html", complete: true }));
  assert.equal(blocked.status, "unavailable");
  const none = await discoverBuyerDocuments(notice, async () => ({ url: xml, text: "<ContractNotice/>", format: "xml", complete: true }));
  assert.equal(none.status, "none");
  const limited = await discoverBuyerDocuments(notice, async (url) => url === xml ?
    { url, text: `<a href="${portal}">Procurement documents</a>`, format: "html", complete: true } : undefined);
  assert.equal(limited.status, "limited");
  assert.deepEqual(limited.portals.map((x) => x.url), [portal]);
  assert.equal(buyerNotice("---\nsource: {url: https://user:pass@example.org/notice}\n---\n"), null);
});

test("UK Contracts Finder-style links list originals, never form fields", () => {
  const original = "https://www.contractsfinder.service.gov.uk/Notice/8b0a65d3-18d7-4c43-99db-b154937ad86f";
  const parsed = linkedBuyerDocuments({ url: original, format: "html", complete: true,
    text: "<a href='/Notice/Attachment/ed03f15d-70e7-4b5e-bf53-30b04d8a4535'>Response guide</a>" +
          "<a href='https://forms.office.com/some-form'>Submit the bid</a>" }, true);
  assert.equal(parsed.documents.length, 1);
  assert.equal(parsed.documents[0].title, "Response guide");
  assert.equal(parsed.portals.length, 0);
});


test("preserves the buyer’s eVergabe download route without directly opening signed delivery URLs", () => {
  const page = "https://www.evergabe.de/unterlagen/01a177d8-f987-4044-9320-05817abe0104";
  const download = "https://www.evergabe.de/unterlagen/01a177db-3f3b-4d4a-ae45-5bcd773a06d4/download-url/01a186aa-6425-4fef-8633-4dfc3d1b0ff0?award_procedure_id=3473649";
  const parsed = linkedBuyerDocuments({url:page,format:"html",complete:true,text:
    `<table><tr><td>Vergabeunterlagen.pdf</td><td><a href="${download}">Datei herunterladen</a></td></tr></table><a href="https://delivery.example.org/temporary-url">Get file</a>`},true);
  assert.equal(parsed.documents.length,1);
  assert.equal(parsed.documents[0].url,download);
  assert.equal(parsed.documents[0].title,"Vergabeunterlagen.pdf");
});
