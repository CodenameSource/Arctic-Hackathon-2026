import { parse as yaml } from "yaml";

export type TenderDocumentLink = { documentId: string; requirement: string | null };
export type TenderDocumentOption = { id: string; name: string; kind: string };
export type TenderDocumentsView = {
  documents: TenderDocumentOption[];
  links: TenderDocumentLink[];
  requirements: string[];
};
export const TENDER_DOCUMENT_LINKS_FILE = "workspace-document-links.json";

export function tenderRequirementNames(md: string): string[] {
  const block = md.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  try {
    const reqs: unknown = block ? yaml(block)?.reqs : undefined;
    if (!Array.isArray(reqs)) return [];
    return [...new Set(reqs.flatMap((r) =>
      typeof r?.name === "string" && r.name.trim() && r.name.length <= 300 ? [r.name] : []))];
  } catch { return []; }
}
