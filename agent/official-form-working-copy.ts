import { parse as yaml } from "yaml";

export type FormReviewMarker = "confirm" | "follow-up" | null;
export type OfficialFormAnswers = {
  registration: string;
  insurer: string;
  coverage: string[];
  insuranceOptions: boolean[];
  references: string[][];
  attachment: string;
  equipment: string;
  internalReview: FormReviewMarker;
};
export type OfficialFormVersion = { answers: OfficialFormAnswers | null; revision: string | null; readOnly: boolean };
export const OFFICIAL_FORM_FILENAME = "official-form-working-copy.json";
export const MAX_REFERENCE_ROWS = 30;

export function emptyOfficialForm(): OfficialFormAnswers {
  return {
    registration: "", insurer: "", coverage: ["", "", "", ""], insuranceOptions: [false, false, false],
    references: [["", "", "", ""], ["", "", "", ""]], attachment: "", equipment: "", internalReview: null,
  };
}

export function isOfficialFormNotice(url: unknown) {
  if (typeof url !== "string") return false;
  try {
    const source = new URL(url);
    return source.protocol === "https:" && source.hostname === "ted.europa.eu" &&
      /^\/(?:[a-z]{2}\/)?notice\/-\/detail\/800874-2026\/?$/i.test(source.pathname);
  } catch { return false; }
}

export function tenderSupportsOfficialForm(md: string) {
  const block = md.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  try { return !!block && isOfficialFormNotice(yaml(block)?.source?.url); }
  catch { return false; }
}

export function officialFormAnswers(value: unknown): OfficialFormAnswers | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { registration, insurer, coverage, insuranceOptions, references, attachment, equipment, internalReview } =
    value as Record<string, unknown>;
  const short = (v: unknown): v is string => typeof v === "string" && v.length <= 512;
  const row = (v: unknown): v is string[] => Array.isArray(v) && v.length === 4 && v.every(short);
  if (!short(registration) || !short(insurer) || !row(coverage) || !short(attachment) ||
    typeof equipment !== "string" || equipment.length > 10_000 ||
    !Array.isArray(insuranceOptions) || insuranceOptions.length !== 3 || !insuranceOptions.every((x) => typeof x === "boolean") ||
    !Array.isArray(references) || references.length < 2 || references.length > MAX_REFERENCE_ROWS || !references.every(row) ||
    (internalReview !== null && internalReview !== "confirm" && internalReview !== "follow-up")) return null;
  return { registration, insurer, coverage, insuranceOptions, references, attachment, equipment, internalReview };
}
