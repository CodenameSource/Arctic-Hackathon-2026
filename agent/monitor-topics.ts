// The `monitors:` list in the front matter of search-terms.md: the topics the platform's Keenable Monitors watch.
// The search writes it (prompts.ts, MONITORS_RULE); the API reads it (api/monitors.ts).
import { parse as yaml } from "yaml";

export const MAX_TOPICS = 3;

/** The topics of `monitors:` in search-terms.md's front matter, at most MAX_TOPICS. None when the YAML does not parse. */
export function monitorQueries(md: string): string[] {
  const front = md.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1];
  if (!front) return [];
  let list: unknown;
  try { list = (yaml(front) as { monitors?: unknown } | null)?.monitors; } catch { return []; }
  if (!Array.isArray(list)) return [];
  const topics = list.filter((t): t is string => typeof t === "string").map((t) => t.trim().replace(/\s+/g, " "));
  return [...new Set(topics.filter((t) => t.length >= 10 && t.length <= 300))].slice(0, MAX_TOPICS);
}
