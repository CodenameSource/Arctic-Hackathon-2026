import { createHash } from "node:crypto";
import { DomUtils, parseDocument } from "htmlparser2";
import { parse as yaml } from "yaml";
import { buyerArchiveEntries, buyerArchivePdf } from "./buyer-archive.ts";
import { publicHttps, readPublicBuyerArchive, readPublicBuyerPdf, readPublicProcurementPage } from "./public-page.ts";

type Link = { title: string; url: string; via: string; archive?: boolean; supplier?: boolean; originalId?: string; archiveMember?: boolean };
export type BuyerDocuments = {
  notice: string | null;
  documents: Link[];
  portals: Link[];
  status: "found" | "none" | "limited" | "unavailable" | "missing";
};
type Page = { url: string; text: string; format: "html" | "xml"; complete: boolean };

export function buyerNotice(md: string): string | null {
  const block = md.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  try {
    const source = block ? yaml(block)?.source?.url : null;
    return typeof source === "string" ? safeLink(source) ?? null : null;
  } catch { return null; }
}

const formLabel = /(?:\b(?:bidder|supplier|tender|response|pricing|selection|procurement|bid|pqq)\s+(?:response|forms?|template|schedule|questionnaire|documents?|pack)|\b(?:declaration|questionnaire|invitation to tender|specification|pricing schedule|working copy)\b|vergab[eə]unterlagen|ausschreibungsunterlagen|eigenerkl[äa]rung|leistungsverzeichnis|unterlagen\s+herunterladen|dossier\s+de\s+consultation|acte\s+d[’']engagement|déclaration\s+du\s+candidat|formulaire\s+(?:d[’']offre|de\s+candidature)|\b(?:DC1|DC2|DUME|ESPD)\b)/i;
const portalLabel = /(?:documents?\s+and\s+attachments|(?:procurement|tender|bid)\s+(?:documents?|portal)|access\s+(?:the\s+)?(?:documents?|tender)|vergab[eə]unterlagen|ausschreibungsunterlagen|bekanntmachungsservice|dossier\s+de\s+consultation|documentos\s+de\s+licitaci[oó]n|documentazione\s+di\s+gara)/i;
const documentPath = /(?:\.(?:pdf|docx?|xlsx?|od[tfs]|rtf|zip)$|\/notice\/attachment\/[^/]+$|\/unterlagen\/[^/]+\/download(?:-url)?\/[^/]+$)/i;
const genericDownload = /^(?:download(?: file)?|datei herunterladen|télécharger(?: le fichier)?)$/i;
const filename = /\.(?:pdf|docx?|xlsx?|od[tfs]|rtf|zip)$/i;
const onPortal = /(?:\/unterlagen(?:\/|$)|\/documents(?:\/|$)|\/download(?:\/|$)|\/attachments(?:\/|$))/i;

const registrationSite = "supplierregistration.cabinetoffice.gov.uk";
const supplierLink = (url:URL, label:string) => url.hostname===registrationSite &&
  /^\/dps-supplier\/[a-z0-9-]+\/?$/i.test(url.pathname) && /^access as a supplier$/i.test(label);
const registrationPack = (url:URL, label:string) => url.hostname===registrationSite &&
  url.pathname==="/download/open" && /^bid pack$/i.test(label) && /^[a-z0-9_]{8,100}$/i.test(url.searchParams.get("fr")??"");
const registrationPublic = (url:URL) => url.hostname===registrationSite && /^\/dps\/[a-z0-9-]+\/?$/i.test(url.pathname);

const registrationListing = (url:URL) => url.hostname===registrationSite && /^\/dps\/?$/i.test(url.pathname);
const gcaAgreement = (url:URL) =>
  ["gca.gov.uk","www.gca.gov.uk","crowncommercial.gov.uk","www.crowncommercial.gov.uk"].includes(url.hostname)
    ? url.pathname.match(/^\/agreements\/(rm[0-9]+[a-z]*)\/?$/i)?.[1]?.toLowerCase() : undefined;

function safeLink(raw: string, base?: string): string | undefined {
  if (raw.length > 800) return;
  const url = publicHttps(raw, base);
  if (!url) return;
  url.hash = "";
  return url.href;
}

function titleText(text: string) { return text.replace(/\s+/gu, " ").trim().slice(0, 160); }
const sameSite = (a: string, b: string) => new URL(a).origin === new URL(b).origin;

/** TED publishes exact-notice XML without its interactive HTML viewer. */
export function noticeReadUrl(source: string): string {
  const u = new URL(source);
  const number = u.pathname.match(/^\/(?:[a-z]{2}\/)?notice\/(?:-\/detail\/)?(\d{1,9}-\d{4})\/?$/i)?.[1];
  return number && u.hostname === "ted.europa.eu" ? `https://ted.europa.eu/en/notice/${number}/xml` : source;
}

export function linkedBuyerDocuments(page: Page, isNotice: boolean, agreement?: string) {
  const documents: Link[] = [], portals: Link[] = [];
  const doc = parseDocument(page.text, { xmlMode: page.format === "xml" });
  const put = (output: Link[], raw: string, title: string, extra?: Pick<Link,"archive"|"supplier">) => {
    const url = safeLink(raw, page.url);
    if (url && url !== page.url && !output.some((x) => x.url === url))
      output.push({ title: titleText(title) || "Buyer document", url, via: page.url, ...extra });
  };
  if (page.format === "xml") {
    // Limit discovery to explicit tender-document references, not authority homepage or bid submission links.
    for (const ref of DomUtils.getElementsByTagName((name) => /(?:^|:)CallForTendersDocumentReference$/.test(name), doc.children)) {
      for (const uri of DomUtils.getElementsByTagName((name) => /(?:^|:)URI$/.test(name), [ref])) {
        const target = safeLink(DomUtils.textContent(uri).trim(), page.url);
        if (!target) continue;
        if (documentPath.test(new URL(target).pathname)) put(documents, target, "Buyer document");
        else put(portals, target, "Procurement documents");
      }
    }
  } else {
    for (const a of DomUtils.getElementsByTagName("a", doc.children)) {
      const raw = a.attribs.href?.trim();
      if (!raw || /^(?:[?#]|javascript:|data:)/i.test(raw)) continue;
      const url = safeLink(raw, page.url);
      if (!url) continue;
      const label = titleText(DomUtils.textContent(a) || a.attribs.title || a.attribs["aria-label"] || "");
      // eVergabe uses the same “Download file” for every anchor and puts the actual filename in its table row.
      let documentTitle = label;
      if (!label || genericDownload.test(label)) {
        for (let parent = a.parent, depth = 0; parent && depth < 5; parent = parent.parent, depth++) {
          if (!("name" in parent) || parent.name !== "tr") continue;
          const cells = DomUtils.getElementsByTagName("td", parent.children);
          const names = cells.map((cell) => titleText(DomUtils.textContent(cell))).filter((text) => filename.test(text));
          if (names.length === 1) documentTitle = names[0];
          break;
        }
      }
      const target = new URL(url);
      const path = target.pathname;
      if (registrationListing(new URL(page.url))) {
        if (agreement && registrationPublic(target) && path.split("/").filter(Boolean).at(-1)?.toLowerCase()===agreement)
          put(portals,url,"Supplier registration");
        continue;
      }
      if (agreement && registrationListing(target)) {
        put(portals,url,"Supplier registration");
        continue;
      }
      if (supplierLink(target,label) && sameSite(url,page.url)) {
        put(portals,url,"Open supplier portal",{supplier:true});
        continue;
      }
      if (registrationPack(target,label) && sameSite(url,page.url)) {
        put(documents,url,documentTitle,{archive:true});
        continue;
      }
      // Preserve direct document links (even unparsed PDFs/ZIPs); never infer a complete editable form.
      if ((sameSite(url, page.url) || (isNotice && formLabel.test(label))) &&
          (documentPath.test(path) || (Object.hasOwn(a.attribs, "download") && formLabel.test(label)))) {
        put(documents, url, documentTitle, /\.zip$/i.test(path) ? {archive:true} : undefined);
      } else if ((registrationPublic(target) || portalLabel.test(label)) && (isNotice || sameSite(url, page.url))) {
        put(portals, url, label);
      } else if (!isNotice && sameSite(url, page.url) && onPortal.test(path) && formLabel.test(label)) {
        put(portals, url, label);
      }
    }
  }
  return { documents: documents.slice(0, 24), portals: portals.slice(0, 8) };
}

const blockedPage = /verify that you(?:'re| are) not a robot|just a moment|enable javascript to continue|requires javascript|doesn.t work properly without javascript|captcha/i;
const publicRead = readPublicProcurementPage;

/** No model, account access, uploads, submissions, or buyer-side PUT/POST. */
export async function discoverBuyerDocuments(notice: string, read: (url: string) => Promise<Page | undefined> = publicRead, readArchive = guardedArchive): Promise<BuyerDocuments> {
  const primary = noticeReadUrl(notice);
  const first = await read(primary) ?? (primary === notice ? undefined : await read(notice));
  if (!first || (first.format === "html" && blockedPage.test(first.text))) {
    return { notice, documents: [], portals: [], status: "unavailable" };
  }
  const agreement = gcaAgreement(new URL(first.url));
  const sources = linkedBuyerDocuments(first, true, agreement);
  const documents = new Map(sources.documents.map((entry) => [entry.url, entry]));
  const portals = new Map(sources.portals.map((entry) => [entry.url, entry]));
  let limited = !first.complete || sources.portals.length > 3;
  const seen = new Set([notice, first.url]);
  const next = [...sources.portals].sort((a,b) => Number(registrationListing(new URL(b.url))) - Number(registrationListing(new URL(a.url))))
    .filter((link) => !link.supplier && !seen.has(link.url)).slice(0, 3);
  const pages = await Promise.all(next.map((link) => read(link.url)));
  const nested: Link[] = [];
  for (const [i, page] of pages.entries()) {
    seen.add(next[i].url);
    if (!page || (page.format === "html" && blockedPage.test(page.text))) { limited = true; continue; }
    seen.add(page.url);
    limited ||= !page.complete;
    const entries = linkedBuyerDocuments(page, false, agreement);
    for (const link of entries.documents) documents.set(link.url, link);
    for (const link of entries.portals) if (link.supplier) portals.set(link.url,link); else if (!seen.has(link.url)) nested.push(link);
  }
  // One extra folder hop across at most two pages, never follow a link off a portal’s origin at this depth.
  const folders = [...new Map(nested.map((link) => [link.url, link])).values()]
    .sort((a,b) => Number(registrationPublic(new URL(b.url))) - Number(registrationPublic(new URL(a.url))));
  limited ||= folders.length > 2;
  for (const page of await Promise.all(folders.slice(0, 2).map((link) => read(link.url)))) {
    if (!page || (page.format === "html" && blockedPage.test(page.text))) { limited = true; continue; }
    const entries = linkedBuyerDocuments(page, false, agreement);
    limited ||= !page.complete || entries.portals.some((link) => !link.supplier && !seen.has(link.url));
    for (const link of entries.portals) if (link.supplier) portals.set(link.url,link);
    for (const link of entries.documents) documents.set(link.url, link);
  }
  const archive = [...documents.values()].find((link) => link.archive);
  const bytes = archive ? await readArchive(archive.url) : undefined;
  const originals: Link[] = archive && bytes ? buyerArchiveEntries(bytes,archive.url).map(({id,member}) => ({
    title: member.split("/").at(-1)!, url: archive.url, via: archive.via, originalId:id, archiveMember:true,
  })) : [];
  return { notice, documents: [...originals,...documents.values()].slice(0, 24).map(file=>!file.originalId && !file.archive && /\.pdf$/i.test(new URL(file.url).pathname) ? {...file, originalId:createHash("sha256").update("direct:"+file.url).digest("hex").slice(0,32)} : file), portals: [...portals.values()],
    status: limited ? "limited" : documents.size ? "found" : "none" };
}

let archiveRequests = 0;
async function guardedArchive(url: string) {
  if (archiveRequests >= 3) return;
  archiveRequests++;
  try { return await readPublicBuyerArchive(url); }
  finally { archiveRequests--; }
}
const originalCache = new Map<string, { bytes: Buffer; digest: string; expires: number }>();
export async function readBuyerOriginal(notice: string, id: string) {
  if (!/^[a-f0-9]{32}$/.test(id)) return;
  const result = await cachedBuyerDocuments(notice);
  const original = result.documents.find((file) => file.originalId === id);
  if (!original) return;
  let cached = originalCache.get(id);
  if (!cached || cached.expires < Date.now()) {
    if (archiveRequests >= 3) return;
    archiveRequests++;
    try {
      let pdf;
      if (original.archiveMember) {
        const archive = await readPublicBuyerArchive(original.url);
        pdf = archive && buyerArchivePdf(archive, original.url, id);
      } else {
        pdf = await readPublicBuyerPdf(original.url);
      }
      if (!pdf) return;
      cached = {bytes:pdf,digest:createHash("sha256").update(pdf).digest("hex"),expires:Date.now()+60_000};
      if (originalCache.size >= 4) originalCache.delete(originalCache.keys().next().value!);
      originalCache.set(id,cached);
    } finally { archiveRequests--; }
  }
  return { title: original.title, source: original.url, via: original.via, portal: result.portals.find(link=>link.supplier)?.url, digest:cached.digest, pdf:cached.bytes };
}

// Notice text is public; cache only public results in this process and limit reviewer concurrency.
const cache = new Map<string, { expires: number; result: Promise<BuyerDocuments> }>();
let inFlight = 0;
export function cachedBuyerDocuments(notice: string): Promise<BuyerDocuments> {
  const now = Date.now(), prior = cache.get(notice);
  if (prior && prior.expires > now) return prior.result;
  if (inFlight >= 8) return Promise.resolve({ notice, documents: [], portals: [], status: "unavailable" });
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  inFlight++;
  const entry = { expires: now + 60_000, result: discoverBuyerDocuments(notice) };
  cache.set(notice, entry);
  entry.result = entry.result.then((out) => {
    entry.expires = Date.now() + (out.documents.length ? 15 : 2) * 60_000;
    return out;
  }, () => {
    cache.delete(notice);
    return { notice, documents: [], portals: [], status: "unavailable" } satisfies BuyerDocuments;
  }).finally(() => { inFlight--; });
  return entry.result;
}
