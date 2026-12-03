# Org agent

One agent per organisation, on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk). It reads and writes that organisation's files through our [file API](../docs/storage.md#file-api) and reaches the web through [Keenable](https://keenable.ai) (MCP). Node ≥ 24, no build step.

```sh
cd agent && npm install
node check.ts                        # self-check, no network
export ANTHROPIC_API_KEY=… KEENABLE_API_KEY=… TENDORA_API_URL=… INTERNAL_API_KEY=…
node cli.ts search verda             # find tenders → tenders/<id>/tender.md of org "verda"
node cli.ts chat verda "Any tender closing this month?"
```

## What the agent can touch
| | |
|---|---|
| Org files | `tendora` tools ([`tools.ts`](tools.ts)): `list_files`, `read_file`, `write_file` (not `documents/`), `list_tenders`, `create_tender`. Each call goes to the file API with `INTERNAL_API_KEY` and `X-Org-Id: <org>`, so the API keeps it in that org's folder |
| Web | Keenable `search_web_pages`, `fetch_page_content` |
| Everything else | denied: no built-in tools at all (no Bash, no disk, no built-in web), no host settings or `CLAUDE.md` (`settingSources: []`) |

## Org files
Layout from [docs/storage.md](../docs/storage.md#org-folder):

| File | |
|---|---|
| `profile.md` | company profile, read |
| `documents/` | deal room, read only |
| `search-terms.md` | markets, CPV codes and queries the agent derived, written |
| `tenders/<id>/tender.md` | one per tender, id from `POST /tenders`. YAML front matter in the shape of the app's `Tender` (`id title buyer country market type value currency deadline fit chance effort source why reqs found`), then Summary and Risks and gaps. Format in [`prompts.ts`](prompts.ts) |

## Env
| Var | |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key |
| `KEENABLE_API_KEY` | optional; keyless works with a per-IP rate limit |
| `TENDORA_API_URL`, `INTERNAL_API_KEY` | our API and the internal key for org agents |
| `AGENT_STATE_DIR` | runtime state (SDK working dirs), never org data; default `~/.tendora-agent` |
| `AGENT_MODEL` | default `claude-opus-5-5` |
| `AGENT_MAX_BUDGET_USD` | stop a run above this spend; default `5` |

A search on a full profile takes ~35 turns, ~2 min and ~$2.50 on Opus 5.5.
