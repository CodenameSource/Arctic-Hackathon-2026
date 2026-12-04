// The org agent's file tools: an in-process MCP server over the file API, bound to one org.
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { parse as yaml } from "yaml";
import { z } from "zod";
import { cleanPath } from "./files.ts";
import type { FileApi } from "./files.ts";
import { countryCode } from "./search-scope.ts";
import { publicHttps, readPublicImage } from "./public-page.ts";

type Result = { content: { type: "text"; text: string }[]; isError?: boolean };
const text = (t: string): Result => ({ content: [{ type: "text", text: t }] });

async function safe(fn: () => Promise<string>): Promise<Result> {
  try { return text(await fn()); } catch (e) { return { ...text(String(e instanceof Error ? e.message : e)), isError: true }; }
}

/** The front matter block of a markdown file, without the dashes. */
export function frontMatter(md: string): string {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return m ? m[1] : "";
}

/** Put `id: <id>` first in the front matter, replacing any top-level id the model wrote. */
export function withId(md: string, id: string): string {
  const fm = frontMatter(md);
  if (!fm) return `---\nid: ${id}\n---\n\n${md}`;
  const start = md.indexOf("\n") + 1;
  const newline = md.startsWith("---\r\n") ? "\r\n" : "\n";
  const rest = fm.split(/\r?\n/).filter((l) => !/^id:/.test(l)).join(newline);
  return `${md.slice(0, start)}id: ${id}${newline}${rest}${md.slice(start + fm.length)}`;
}

/**
 * Keys that identify a notice across sources: its URL without locale or trailing slash, and any TED-style
 * notice number (776095-2026), which aggregators reuse. Two tenders sharing a key are the same notice.
 * Mirrored in app/src/tenders.ts.
 */
export function noticeKeys(source: unknown): string[] {
  const s = (source && typeof source === "object" ? source : {}) as { name?: unknown; url?: unknown };
  const url = typeof s.url === "string" ? s.url.trim() : "";
  const keys = new Set<string>();
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/[a-z]{2}(?=\/)/i, "").replace(/\/+$/, "");
    keys.add(`url:${u.hostname.replace(/^www\./, "")}${path}${u.search}`.toLowerCase());
  } catch { /* no usable URL */ }
  for (const m of `${typeof s.name === "string" ? s.name : ""} ${url}`.matchAll(/(?<!\d)(\d{5,8})-(20\d{2})(?!\d)/g))
    keys.add(`notice:${Number(m[1])}-${m[2]}`);
  return [...keys];
}

/** The source block of a tender.md, or null when its front matter does not parse. */
function sourceOf(md: string): unknown {
  try { return (yaml(frontMatter(md)) as any)?.source ?? null; } catch { return null; }
}

/** Why the front matter can't be saved, including any explicit search country restriction. */
export function badFrontMatter(md: string, searchCountries: readonly string[] = []): string | null {
  if (!md.startsWith("---")) return null;
  const fm = frontMatter(md);
  if (!fm) return "the front matter has no closing ---";
  let f: any;
  try { f = yaml(fm); } catch (e) {
    return `the front matter is not valid YAML, so the app cannot read the file (${String(e instanceof Error ? e.message : e).split("\n")[0]}). Put a value in double quotes when it contains ": " or " #", or starts with a quote, [, {, *, & or !. Write the file again.`;
  }
  // Lists of short texts: an unquoted "- a: b" item reads as a mapping, and the app would show [object Object].
  for (const [key, items] of [["steps", f?.steps], ["why", f?.why], ["odds.notes", f?.odds?.notes]] as const)
    if (Array.isArray(items) && items.some((x) => x !== null && typeof x === "object"))
      return `an item of ${key} reads as a mapping, not text. Put every ${key} item that contains ": " in double quotes. Write the file again.`;
  if (searchCountries.length) {
    const country = countryCode(f?.country);
    if (country && !searchCountries.includes(country))
      return `buyer country ${country} is outside the profile's search country allowlist (${searchCountries.join(", ")}). Skip this notice.`;
  }
  return null;
}

/** Why the agent may not write this path, or null. The deal room holds the company's own documents; deal.json is the app's and the API's. */
export function readOnly(path: string): string | null {
  const p = cleanPath(path);
  if (p.startsWith("documents/")) return "documents/ is the company's deal room: read only for the agent";
  if (/^tenders\/[^/]+\/deal\.json$/.test(p)) return "deal.json is the platform's record of the bid: read only for the agent";
  if (/^tenders\/[^/]+\/(buyer-map|outreach)\.json$/.test(p)) return "The buyer map and outreach state are read only for this agent";
  if (p.startsWith("picture/")) return "picture/ is the company's picture: change it with set_profile_picture";
  return null;
}

export function tendoraTools(files: FileApi, searchCountries: readonly string[] = [], reviewOnly = false) {
  return createSdkMcpServer({
    name: "tendora",
    version: "0.1.0",
    tools: [
      tool("list_files", "List the organisation's files under a folder (e.g. \"tenders/\", \"documents/\"), or all files with no prefix.",
        { prefix: z.string().optional() },
        ({ prefix }) => safe(async () => JSON.stringify(await files.list(prefix ?? ""))),
        { annotations: { readOnlyHint: true } }),
      tool("read_file", "Read a text file of the organisation (e.g. profile.md, tenders/<id>/tender.md).",
        { path: z.string() },
        ({ path }) => safe(() => files.read(path)),
        { annotations: { readOnlyHint: true } }),
      ...(!reviewOnly ? [tool("write_file", "Create or replace a whole text file of the organisation. Read it first if it exists: the write replaces it. Not for documents/ or tenders/<id>/deal.json.",
        { path: z.string(), content: z.string() },
        ({ path: rawPath, content }) => safe(async () => {
          const path = cleanPath(rawPath);
          const why = readOnly(path);
          if (why) throw new Error(why);
          const countries = /^tenders\/[^/]+\/tender\.md$/.test(path) ? searchCountries : [];
          const bad = path.endsWith(".md") ? badFrontMatter(content, countries) : null;
          if (bad) throw new Error(`not written: ${bad}`);
          await files.write(path, content);
          return `wrote ${path}`;
        })),
      tool("set_profile_picture", "Set the company's picture in the app (it replaces the first letter of the name in the sidebar) from a public HTTPS image: PNG, JPEG or WebP, up to 2 MB. Only when the user asks for it. Their own logo usually works: the website's og:image or apple-touch-icon. SVG is refused: look for a PNG version.",
        { url: z.string().describe("https URL of the image file itself, not of a page") },
        ({ url }) => safe(async () => {
          if (!publicHttps(url)) throw new Error("not set: the URL must be a public https address");
          const image = await readPublicImage(url);
          if (!image) throw new Error("not set: that URL did not answer with a PNG, JPEG or WebP image of up to 2 MB");
          await files.setPicture(image);
          return "picture set: the app shows it on its next refresh";
        })),
      tool("list_tenders", "Every tender already stored for this organisation, with its front matter (id, title, source, deadline, fit). Check it before creating a tender.",
        {},
        () => safe(async () => {
          const paths = (await files.list("tenders/")).map((f) => f.path).filter((p) => /^tenders\/[^/]+\/tender\.md$/.test(p));
          const out = await Promise.all(paths.map(async (p) => `# ${p}\n${frontMatter(await files.read(p))}`));
          return out.join("\n\n") || "no tenders yet";
        }),
        { annotations: { readOnlyHint: true } }),
      tool("create_tender", "Store a new tender. The platform assigns its id and writes tenders/<id>/tender.md with this content; returns the id and path. To change an existing tender use write_file on its path.",
        { title: z.string(), content: z.string().describe("the full tender.md, front matter first; leave id out") },
        ({ title, content }) => safe(async () => {
          const bad = badFrontMatter(content, searchCountries);
          if (bad) throw new Error(`not created: ${bad}`);
          const keys = new Set(noticeKeys(sourceOf(content)));
          if (keys.size) {
            const paths = (await files.list("tenders/")).map((f) => f.path).filter((p) => /^tenders\/[^/]+\/tender\.md$/.test(p));
            for (const p of paths) {
              if (noticeKeys(sourceOf(await files.read(p))).some((k) => keys.has(k)))
                throw new Error(`not created: ${p} already holds this notice. Update it with write_file instead, and keep anything a human added to it.`);
            }
          }
          return JSON.stringify(await files.createTender(title, (id) => withId(content, id)));
        }))] : []),
    ],
  });
}
