// Org agent runtime: one Claude Agent SDK session per call, bound to one organisation.
// Its files come only through our file API (files.ts, tools.ts); the web only through Keenable.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { query } from "@anthropic-ai/claude-agent-sdk";
import type { CanUseTool, McpServerConfig, Options, SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { fileApi } from "./files.ts";
import type { FileApi } from "./files.ts";
import { systemPrompt } from "./prompts.ts";
import { tendoraTools } from "./tools.ts";

const env = process.env;
// Runtime state only (SDK working dirs, chat thread ids), never org data.
export const STATE_DIR = resolve(env.AGENT_STATE_DIR ?? join(homedir(), ".tendora-agent"));
const MODEL = env.AGENT_MODEL ?? "claude-opus-5-5";
const MAX_BUDGET_USD = Number(env.AGENT_MAX_BUDGET_USD ?? 5);

export const ALLOWED_TOOLS = [
  "mcp__tendora__list_files", "mcp__tendora__read_file", "mcp__tendora__write_file",
  "mcp__tendora__list_tenders", "mcp__tendora__create_tender",
  "mcp__keenable__search_web_pages", "mcp__keenable__fetch_page_content",
];

export type RunResult = { ok: boolean; text: string; sessionId: string; costUsd: number; turns: number; errors: string[] };
export type RunInput = {
  org: string; prompt: string; resume?: string; files?: FileApi;
  onMessage?: (m: SDKMessage) => void; signal?: AbortSignal;
};

/** Org ids go into a header and a directory name: keep them plain. */
export function checkOrg(org: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(org)) throw new Error(`bad org id: ${org}`);
  return org;
}

/** Our tools and Keenable search/fetch run; anything else (built-ins, other Keenable tools) is denied. */
export const guard: CanUseTool = async (tool, input) =>
  ALLOWED_TOOLS.includes(tool)
    ? { behavior: "allow", updatedInput: input }
    : { behavior: "deny", message: `Tool ${tool} is not available to the org agent.` };

function keenable(): McpServerConfig {
  // Keyless works (rate-limited per IP); a key lifts the limit.
  const headers: Record<string, string> = env.KEENABLE_API_KEY ? { "X-API-Key": env.KEENABLE_API_KEY } : {};
  return { type: "http", url: env.KEENABLE_MCP_URL ?? "https://api.keenable.ai/mcp", headers, alwaysLoad: true };
}

export function options(org: string, files: FileApi, resume?: string): Options {
  // An empty per-org working dir: the SDK keys its session transcripts by cwd, so resume needs a stable one.
  const cwd = join(STATE_DIR, "work", checkOrg(org));
  mkdirSync(cwd, { recursive: true });
  return {
    cwd,
    model: MODEL,
    systemPrompt: systemPrompt(org),
    tools: [], // no built-ins: no Bash, no disk, no built-in web
    mcpServers: { tendora: tendoraTools(files), keenable: keenable() },
    allowedTools: ALLOWED_TOOLS,
    canUseTool: guard,
    permissionMode: "dontAsk",
    settingSources: [], // isolation: no host settings, CLAUDE.md or skills leak in
    maxTurns: 60,
    maxBudgetUsd: MAX_BUDGET_USD,
    resume,
    env: { ...process.env, CLAUDE_AGENT_SDK_CLIENT_APP: "tendora-agent/0.1" },
  };
}

/** Run one turn of the org agent to completion. */
export async function runAgent({ org, prompt, resume, files, onMessage, signal }: RunInput): Promise<RunResult> {
  const abortController = new AbortController();
  signal?.addEventListener("abort", () => abortController.abort());
  let sessionId = resume ?? "";
  const apiErrors: string[] = []; // e.g. authentication_failed: the SDK still ends with a "success" result whose text is the error
  const opts = options(org, files ?? fileApi(org), resume);
  for await (const m of query({ prompt, options: { ...opts, abortController } })) {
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
