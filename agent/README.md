# Org agent

One agent per organisation, on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk). It works in that organisation's markdown folder and reaches the web through [Keenable](https://keenable.ai) (MCP). Node ≥ 24, no build step.

```sh
cd agent && npm install
node check.ts                        # self-check, no network
export ANTHROPIC_API_KEY=… KEENABLE_API_KEY=… ORGS_DIR=…/orgs
node cli.ts search verda             # find tenders → orgs/verda/tenders/*.md
node cli.ts chat verda "Any tender closing this month?"
```

## What the agent can touch
| | |
|---|---|
| Files | `Read Write Edit Glob Grep`, only inside `ORGS_DIR/<org>/` (checked per call, symlinks resolved) |
| Web | Keenable `search_web_pages`, `fetch_page_content` |
| Everything else | denied: no Bash, no built-in web tools, no host settings or `CLAUDE.md` (`settingSources: []`) |

## Org folder
Storage is owned by #5; the agent assumes only this:

| File | |
|---|---|
| `profile.md` | company profile, read |
| `search-terms.md` | markets, CPV codes and queries the agent derived, written |
| `tenders/<id>.md` | one tender per file, YAML front matter (`id title buyer country source portal published deadline value cpv fit status found`) then Summary, Why it fits, Risks and gaps, Requirements. Format in [`prompts.ts`](prompts.ts) |

## Env
| Var | |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key |
| `KEENABLE_API_KEY` | optional; keyless works with a per-IP rate limit |
| `ORGS_DIR` | folder holding one folder per org; default `../orgs` |
| `AGENT_MODEL` | default `claude-opus-5-5` |
| `AGENT_MAX_BUDGET_USD` | stop a run above this spend; default `5` |

A search on a full profile takes ~35 turns and ~$2 on Opus 5.5.
