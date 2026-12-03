# Sitrep: org agent model, Opus 5.5 vs Haiku 5.5 (2026-12-03)

**Verdict: switch the org agent to Claude Haiku 5.5, effort `high` for searches and `low` for chat.** On the same company, a clean Haiku search found the same tenders as Opus, with the same fit scores and correct deadlines, for $0.10 instead of $1.39 (about 14x less).

## Setup
- Company: the local sample org "Verda (sample)", seeded into a fresh throwaway org per run with only `profile.md` and `documents/`, from one snapshot. Local Supabase stack only.
- Job: `searchPrompt("2026-12-03")`, the real search prompt from `agent/prompts.ts`, through `runAgent` (Claude Agent SDK 0.3.335, Keenable keyless).
- Opus 5.5 at its default effort (`medium`, what the agent shipped with). Haiku 5.5 at `high`.
- One run per model. A single run each is a smoke test, not a benchmark: treat small differences as noise.

## Results (clean runs)

| | Opus 5.5 | Haiku 5.5 (`high`) |
|---|---|---|
| Cost (SDK estimate) | $1.39 | $0.096 |
| Time | 97 s | 108 s |
| Turns | 26 | 24 |
| Searches / notice fetches | 14 / 4 calls (6 notices) | 12 / 3 calls |
| Tenders stored | 2 | 2, the same two |
| Largest prompt | 137K tokens | 124K tokens |
| Requests over 100K tokens | 4 of 10 | 3 of 10 |

Tenders, both runs:

| Tender | Opus fit / chance | Haiku fit / chance | Deadline (both) |
|---|---|---|---|
| Hansel Oy, Pilvipalvelut 2026 cloud services DPS (TED 633561-2026) | 4 / 50 | 4 / 30 | 2031-10-31, join any time |
| EuroHPC JU, AI Gigafactory consortia (TED 821175-2026) | 3 / 10 | 3 / 10 | 2026-12-30 lot 2, 2027-02-04 lot 1 |

Fact check against the sources:
- Deadlines: both right. The EuroHPC call page gives lot 2 on 30 Dec 2026 and lot 1 on 4 Feb 2027, both extended.
- Gigafactory value: both read lot 1 at 4bn EUR and lot 2 at 6bn EUR from the TED PDF. Opus summed them to `value: 10000000000`; Haiku wrote `null` because the PDF's total line was garbled. Neither invented a number.
- Haiku, not Opus, found that Verda is a founding partner of the AI Gigafactory Northern consortium (Nokia, Telia, Nscale, Skeleton), which plans to bid in this tender. True: Nokia and Telia press releases of 16 Nov 2026. It flagged it for the company to confirm, since `profile.md` does not mention it.
- Haiku also passed on a press report that lot 2 closes on 3 Dec. That report is outdated (the deadline was extended), but Haiku put it in `deadlineNote` as "check the change notice", not in `deadline`.

An earlier Haiku run (before the isolation fix below, so with extra tool definitions in its prompt) stored 5 tenders. The 2 above matched; the other 3 were padding to reach the "5 best" in the prompt: two with fit 1 to 2, and one sourced from an aggregator (tendersight) instead of an official portal. Cost $0.21, 5 of 11 requests over 100K. The search prompt now says "up to 5 tenders with fit 3 or more, never pad" (#21), which should stop this.

## Cost: the 100K cliff
Haiku 5.5 costs $0.10 / $0.50 per million tokens while a request's prompt is at most 100K tokens, and 5x that above, cache reads included. A search's context grows with every fetched notice and crosses 100K after about 7 requests. In the clean Haiku run the 3 requests over 100K were about three quarters of the bill. With every request under 100K the same run would cost about $0.03.

To keep searches under the line: pass Keenable's `prompt` (or a lower `max_chars`) on every `fetch_page_content` so notices come back as the extracted fields, not whole pages. The agent already did this in these runs. Next steps would be capping how many notices a run opens, or splitting the run in two (search and shortlist, then one short session per notice).

## Problems found along the way (fixed in #21, jd/agent-runtime)
1. **Keenable tools sometimes don't load.** 3 of 6 runs started without `search_web_pages` and `fetch_page_content`: the server reported `connected` but listing its tools failed (`TOOLS_LIST_FAILED` in the session transcript). The agent then "succeeded" with 0 tenders and a note about missing tools. It happened when several sessions started at once, which fits Keenable's keyless limit of 10 requests per second per IP. Fix: `runAgent` now fails the run (`ok: false`, `tools did not load: ...`, $0) when any allowed tool is missing at init. Still to do: set `KEENABLE_API_KEY` on the server, and retry once on that error.
2. **The host's claude.ai connectors leaked into the org agent.** With no `ANTHROPIC_API_KEY`, the SDK runs on the host's claude.ai login and loaded the account's claude.ai connectors (Claude Docs, Meetings, and others) into the agent's tool list. The allowlist would have refused any call to them, but their definitions were in the prompt. Fix: `strictMcpConfig: true` and `settings: { disableClaudeAiConnectors: true }`, asserted in `check.ts`. Init now lists only `tendora` and `keenable` tools.
3. **On a claude.ai login, the SDK also puts the logged-in user's email in the agent's context.** Production must run with `ANTHROPIC_API_KEY`. Run local evals with a key too, or accept this.

## Chat
One chat turn on the new default (Haiku 5.5, effort `low`, set by the CLI and by `server.ts`): "Which tender closes first, and what would we need to bid on it?" 3 turns, under $0.01. The answer was grounded in the org's files: deadlines per lot, the consortium, revenue against the programme's scale. One slip: it said the profile gives no GPU counts, but the company's own document `capability.md` lists its GPU fleet (it gives no volume).

## Spend
About $2.06 in total across 6 runs (SDK estimates), billed to the claude.ai login on the machine that ran them: the 4 runs above, plus 2 runs that hit problem 1.

## Next
- Done on jd/agent-haiku: `AGENT_MODEL` defaults to `claude-haiku-5-5`, and the cost line in `agent/README.md` is updated.
- Keep Sonnet 5.5 at `medium` as the fallback if Haiku's fit scores or tender choices drift on more companies. Don't go back to Opus: it bought nothing here.
- Before trusting this more widely, run 3 to 5 more companies, ideally with a key-backed Keenable.
