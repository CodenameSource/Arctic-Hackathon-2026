// The `monitors:` list in the front matter of search-terms.md: the topics the platform's Keenable Monitors watch.
// The search writes it (prompts.ts, MONITORS_RULE); the API reads it (api/monitors.ts) and writes it when the user
// edits the topics in Settings, with `monitors_by: user` so that later searches keep them.
import { isMap, parse as yaml, parseDocument } from "yaml";

export const MAX_TOPICS = 3;
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A topic as stored: one line, single spaces. Null when it is too short or too long to be one. */
export function cleanTopic(t: string): string | null {
  const s = t.trim().replace(/\s+/g, " ");
  return s.length >= 10 && s.length <= 300 ? s : null;
}

/** The topics of `monitors:` in search-terms.md's front matter, at most MAX_TOPICS. None when the YAML does not parse. */
export function monitorQueries(md: string): string[] {
  const front = md.match(FRONT)?.[1];
  if (!front) return [];
  let list: unknown;
  try { list = (yaml(front) as { monitors?: unknown } | null)?.monitors; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const topics = list.map((t) => (typeof t === "string" ? cleanTopic(t) : null)).filter((t): t is string => !!t);
  return [...new Set(topics)].slice(0, MAX_TOPICS);
}

/** Whether the user set the topics (Settings), so a search keeps them. */
export function topicsByUser(md: string): boolean {
  const front = md.match(FRONT)?.[1];
  try { return !!front && (yaml(front) as { monitors_by?: unknown } | null)?.monitors_by === "user"; } catch { return false; }
}

/** search-terms.md with the user's topics in its front matter, the rest kept. No topics: the list and the user mark
 *  are removed, so the next search picks topics again. Throws when the front matter does not parse. */
export function withTopics(md: string, topics: string[]): string {
  const m = md.match(FRONT);
  const doc = parseDocument(m ? m[1] : "");
  if (!doc.contents) doc.contents = doc.createNode({});
  if (doc.errors.length || !isMap(doc.contents)) throw new Error("the front matter of search-terms.md does not parse");
  if (topics.length) { doc.set("monitors", topics); doc.set("monitors_by", "user"); }
  else { doc.delete("monitors"); doc.delete("monitors_by"); }
  const body = m ? md.slice(m[0].length) : md;
  const front = doc.contents.items.length ? String(doc).trimEnd() : "";
  return front ? `---\n${front}\n---\n${body}` : body;
}
