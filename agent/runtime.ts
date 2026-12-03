// Org agent runtime: one Claude Agent SDK session per call, scoped to one organisation's markdown folder.
import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { CanUseTool, McpServerConfig, Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { systemPrompt } from "./prompts.ts";

const env = process.env;
export const ORGS_DIR = resolve(env.ORGS_DIR ?? join(import.meta.dirname, "..", "orgs"));
const MODEL = env.AGENT_MODEL ?? "claude-opus-5-5";
const MAX_BUDGET_USD = Number(env.AGENT_MAX_BUDGET_USD ?? 5);

// Built-in tools the agent gets. No Bash, no built-in web: the web goes through Keenable.
const FILE_TOOLS = ["Read", "Write", "Edit", "Glob", "Grep"];
const KEENABLE_TOOLS = ["mcp__keenable__search_web_pages", "mcp__keenable__fetch_page_content"];

export type RunResult = { ok: boolean; text: string; sessionId: string; costUsd: number; turns: number; errors: string[] };
export type RunInput = { org: string; prompt: string; resume?: string; onMessage?: (m: SDKMessage) => void; signal?: AbortSignal };

/** Org slug → its folder. Slugs are plain names so they can never walk out of ORGS_DIR. */
export function orgDir(org: string): string {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/.test(org)) throw new Error(`bad org slug: ${org}`);
  return join(ORGS_DIR, org);
}

/** True if `path` (absolute, or relative to `root`) stays inside `root`, symlinks resolved where they exist. */
export function inside(root: string, path: string): boolean {
  // realpath of the deepest part that exists, so new files and symlinked parents both resolve
  const real = (p: string): string => {
    try { return realpathSync(p); } catch {
      const parent = dirname(p);
      return parent === p ? p : join(real(parent), basename(p));
    }
  };
  const target = real(resolve(root, path));
  const rel = relative(real(root), target);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

/** File tools may only touch the org's own folder; Keenable search and fetch are allowed; everything else is denied. */
export function guard(root: string): CanUseTool {
  return async (tool, input) => {
    if (KEENABLE_TOOLS.includes(tool)) return { behavior: "allow", updatedInput: input };
    if (FILE_TOOLS.includes(tool)) {
      const path = (input.file_path ?? input.path ?? ".") as string;
      if (inside(root, path)) return { behavior: "allow", updatedInput: input };
      return { behavior: "deny", message: `Only files inside your organisation folder are allowed (${root}).` };
    }
    return { behavior: "deny", message: `Tool ${tool} is not available to the org agent.` };
  };
}

function keenable(): McpServerConfig {
  // Keyless works (rate-limited per IP); a key lifts the limit.
  const headers: Record<string, string> = env.KEENABLE_API_KEY ? { "X-API-Key": env.KEENABLE_API_KEY } : {};
  return { type: "http", url: env.KEENABLE_MCP_URL ?? "https://api.keenable.ai/mcp", headers, alwaysLoad: true };
}

export function options(org: string, resume?: string): Options {
  const cwd = orgDir(org);
  return {
    cwd,
    model: MODEL,
    systemPrompt: systemPrompt(org),
    tools: FILE_TOOLS,
    mcpServers: { keenable: keenable() },
    canUseTool: guard(cwd),
    permissionMode: "default",
    settingSources: [], // isolation: no host settings, CLAUDE.md or skills leak in
    maxTurns: 60,
    maxBudgetUsd: MAX_BUDGET_USD,
    resume,
    env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "tendora-agent/0.1" },
  };
}

/** Run one turn of the org agent to completion. */
export async function runAgent({ org, prompt, resume, onMessage, signal }: RunInput): Promise<RunResult> {
  const abortController = new AbortController();
  signal?.addEventListener("abort", () => abortController.abort());
  let sessionId = resume ?? "";
  const apiErrors: string[] = []; // e.g. authentication_failed: the SDK still ends with a "success" result whose text is the error
  for await (const m of query({ prompt, options: { ...options(org, resume), abortController } })) {
    onMessage?.(m);
    if (m.type === "system" && m.subtype === "init") sessionId = m.session_id;
    if (m.type === "assistant" && m.error) apiErrors.push(m.error);
    if (m.type === "result") {
      const ok = m.subtype === "success" && !m.is_error && !apiErrors.length;
      return {
        ok,
        text: ok ? m.result : "",
        sessionId: m.session_id,
        costUsd: m.total_cost_usd,
        turns: m.num_turns,
        errors: ok ? [] : [m.subtype, ...apiErrors, ...(m.subtype === "success" ? [m.result] : m.errors)],
      };
    }
  }
  return { ok: false, text: "", sessionId, costUsd: 0, turns: 0, errors: ["no result from agent"] };
}
