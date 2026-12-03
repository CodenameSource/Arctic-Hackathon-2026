// Onboarding status (docs/onboarding.md → Status), computed from profile.md and the documents on every call.
// profile.md holds one `## <id>` block per section; the API owns the ids, the agent writes the content.
import { createHash } from "node:crypto";

type Spec = { id: string; required: boolean; say: string; why: string; check?: [RegExp, string] };

export const SECTIONS: Spec[] = [
  { id: "company", required: true, say: "Write the company's name, website, country, year founded and number of employees.",
    why: "Buyers check who you are and where you are registered" },
  { id: "offer", required: true, say: "Write what the company sells and why buyers pick it: value propositions, then products and services.",
    why: "We match tenders against what you sell" },
  { id: "contracts", required: true, say: "Write the contract types wanted, the value range with currency, the countries and the languages. Ask your user if the files don't say.",
    why: "We only search where you want to bid" },
  { id: "references", required: true, say: "Add at least one delivered project: client, what, year, value, public or private.",
    why: "Buyers ask for at least one delivered project", check: [/\b(19|20)\d\d\b/, "Each project needs its year"] },
  { id: "finance", required: true, say: "Write revenue for the last 3 years, or funding raised, with currency; equity if known. Never estimate.",
    why: "Tenders set minimum revenue or capital", check: [/\d/, "Needs revenue or funding with amounts"] },
  { id: "certificates", required: false, say: "List certificates: name, issuer, valid until.", why: "Optional: many tenders require ISO or security certificates" },
  { id: "contact", required: true, say: "Write the person who handles tenders: name, role, email. Ask your user who that is.",
    why: "Buyers and we need a person to talk to", check: [/@/, "Needs an email address"] },
];
export const REQUIRED = SECTIONS.filter((s) => s.required).length;
const MIN_CHARS = 20;

export const revision = (content: string) => createHash("sha256").update(content).digest("hex").slice(0, 16);

/** profile.md → text before the first section, and section id → content (trimmed). */
export function parse(md: string): { head: string; sections: Map<string, string> } {
  const [head, ...parts] = md.split(/^## +/m);
  const sections = new Map<string, string>();
  for (const p of parts) {
    const nl = p.indexOf("\n");
    sections.set((nl < 0 ? p : p.slice(0, nl)).trim().toLowerCase(), nl < 0 ? "" : p.slice(nl + 1).trim());
  }
  return { head, sections };
}

/** Writes one section back; known sections in their fixed order, unknown ones (written by others) kept after. */
export function setSection(md: string, id: string, content: string): string {
  const { head, sections } = parse(md);
  sections.set(id, content.trim());
  const ids = [...SECTIONS.map((s) => s.id).filter((i) => sections.has(i)), ...[...sections.keys()].filter((i) => !SECTIONS.some((s) => s.id === i))];
  return (head.trim() ? head.trim() + "\n\n" : "") + ids.map((i) => `## ${i}\n\n${sections.get(i)}\n`).join("\n");
}

type Doc = { id: string; kind: string; name: string };
type Next = { call: string; say: string } | null;

export function status(md: string, docs: Doc[], claimed: boolean) {
  const { sections: found } = parse(md);
  const sections = SECTIONS.map((s) => {
    const content = found.get(s.id) ?? "";
    if (!content) return { id: s.id, required: s.required, status: "missing", why: s.why };
    const base = { id: s.id, required: s.required, revision: revision(content), chars: content.length };
    if (content.length < MIN_CHARS) return { ...base, status: "partial", why: "Too short" };
    if (s.check && !s.check[0].test(content)) return { ...base, status: "partial", why: s.check[1] };
    return { ...base, status: "done" };
  });
  const open = sections.find((s) => s.required && s.status !== "done");
  const complete = !open;
  let next: Next = null;
  if (open) {
    const spec = SECTIONS.find((s) => s.id === open.id)!;
    next = { call: `PUT /v1/profile/sections/${open.id}`, say: open.status === "partial" ? `${open.why}. ${spec.say}` : spec.say };
  } else if (!docs.length) next = { call: "POST /v1/documents", say: "Profile complete. Recommended: upload certificates, the last annual report, a register extract or reference letters; ask your user before each upload." };
  else if (!claimed) next = { call: "GET /v1/onboarding", say: "Profile complete. Ask your user to open the login link in the email from Crispy Tenders, or for its 6-digit code (POST /v1/signup/verify). Either makes the account theirs. It can wait up to 7 days." };
  return {
    complete,
    claimed,
    progress: { done: sections.filter((s) => s.required && s.status === "done").length, required: REQUIRED },
    sections,
    documents: docs,
    next,
  };
}
