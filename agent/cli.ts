// Org agent from the command line.
//   node agent/cli.ts search <org>          run a tender search, write tenders/
//   node agent/cli.ts chat <org> "<text>"   one chat turn (no memory between calls)
import { existsSync } from "node:fs";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { orgDir, runAgent } from "./runtime.ts";
import { searchPrompt } from "./prompts.ts";

const [cmd, org, ...rest] = process.argv.slice(2);
if (!org || !(cmd === "search" || (cmd === "chat" && rest.length))) {
  console.error('usage: node agent/cli.ts search <org> | chat <org> "<text>"');
  process.exit(2);
}
if (!existsSync(orgDir(org))) {
  console.error(`no folder for org "${org}": ${orgDir(org)} (set ORGS_DIR)`);
  process.exit(2);
}

/** One line per tool call, so a run can be followed live. */
function log(m: SDKMessage) {
  if (m.type !== "assistant") return;
  for (const block of m.message.content) {
    if (block.type !== "tool_use") continue;
    const input = block.input as Record<string, unknown>;
    const arg = input.query ?? input.urls ?? input.url ?? input.file_path ?? input.pattern ?? "";
    console.error(`· ${block.name.replace("mcp__keenable__", "keenable.")} ${JSON.stringify(arg).slice(0, 140)}`);
  }
}

const today = new Date().toISOString().slice(0, 10);
const prompt = cmd === "search" ? searchPrompt(today) : rest.join(" ");
const res = await runAgent({ org, prompt, onMessage: log });
console.log(res.text || res.errors.join("\n"));
console.error(`${res.ok ? "ok" : "failed"} · ${res.turns} turns · $${res.costUsd.toFixed(2)} · session ${res.sessionId}`);
process.exit(res.ok ? 0 : 1);
