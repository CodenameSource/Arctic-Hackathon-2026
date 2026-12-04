// Org agent from the command line.
//   node agent/cli.ts search <org>          run a tender search, store tenders through the file API
//   node agent/cli.ts apply <org> <tender>  draft the application for a tender: application.md and drafts/
//   node agent/cli.ts chat <org> "<text>"   one chat turn (no memory between calls)
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { checkOrg, runAgent } from "./runtime.ts";
import { applyPrompt, searchPrompt } from "./prompts.ts";

const [cmd, org, ...rest] = process.argv.slice(2);
if (!org || !(cmd === "search" || (cmd === "apply" && rest.length === 1) || (cmd === "chat" && rest.length))) {
  console.error('usage: node agent/cli.ts search <org> | apply <org> <tender> | chat <org> "<text>"');
  process.exit(2);
}
checkOrg(org);

/** One line per tool call, so a run can be followed live. */
function log(m: SDKMessage) {
  if (m.type !== "assistant") return;
  for (const block of m.message.content) {
    if (block.type !== "tool_use") continue;
    const input = block.input as Record<string, unknown>;
    const arg = input.query ?? input.urls ?? input.path ?? input.prefix ?? input.title ?? "";
    console.error(`· ${block.name.replace(/^mcp__(\w+?)__/, "$1.")} ${JSON.stringify(arg).slice(0, 140)}`);
  }
}

const today = new Date().toISOString().slice(0, 10);
const prompt = cmd === "search" ? searchPrompt(today) : cmd === "apply" ? applyPrompt(today, rest[0]) : rest.join(" ");
// A search or an application is long work where a skipped check costs a bad tender or bid; a chat turn is a short answer.
const res = await runAgent({ org, prompt, effort: cmd === "chat" ? "low" : "high", onMessage: log, search: cmd === "search" });
console.log(res.text || res.errors.join("\n"));
console.error(`${res.ok ? "ok" : "failed"} · ${res.turns} turns · $${res.costUsd.toFixed(2)} · session ${res.sessionId}`);
process.exit(res.ok ? 0 : 1);
