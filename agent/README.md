# Org agent

One agent per organisation, on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk). It reads and writes that organisation's files through our [file API](../docs/storage.md#file-api) (`api/`, on Supabase) and reaches the web through [Keenable](https://keenable.ai) (MCP). Node ≥ 24, no build step.

```sh
cd agent && npm install
node check.ts                        # self-check, no network
export ANTHROPIC_API_KEY=… KEENABLE_API_KEY=… TENDORA_API_URL=…/v1 INTERNAL_API_KEY=…
node cli.ts search <org-id>          # find tenders → tenders/<id>/tender.md of that org
node cli.ts apply <org-id> <tender>  # draft the application → tenders/<tender>/application.md and drafts/
node cli.ts chat <org-id> "Any tender closing this month?"
node server.ts                       # HTTP on :8788
```

## API
[Hono](https://hono.dev) app in [`server.ts`](server.ts); the jobs behind it in [`jobs.ts`](jobs.ts). Bodies are JSON (`content-type: application/json`), checked with zod; errors come back as `{error}`. All routes except `/healthz` need `Authorization: Bearer $AGENT_API_KEY`. Without a key the server only listens on localhost. `org` is the org's uuid from the `orgs` table (the WhatsApp bridge's `WHATSAPP_ORGS` maps phones to it); an unknown org or one without `profile.md` gets a 404 before the agent runs.

| Route | |
|---|---|
| `POST /agent/chat` `{org, session, text}` → `{reply}` | one chat turn, the WhatsApp bridge contract (#17). `session` (the sender's phone) keeps its own thread; turns of one thread run one at a time |
| `POST /agent/runs` `{org, job: "search"}` → `202 {id, status: "running"}` | tender search in the background, one run per org at a time. A run that fails before the agent spends anything (tools did not load, file API down) is retried after 1, 5 and 15 min |
| `POST /agent/runs` `{org, job: "apply", tender}` → `202 {id, status: "running"}` | drafts the application for one tender in the background: `application.md` and `drafts/`. A rerun revises them. 404 if `tenders/<tender>/tender.md` does not exist. Same queue and retries as search |
| `GET /agent/runs/:id` | `job`, `tender` (apply), `status` (running, done, failed), `summary`, `files` written, `costUsd`, `turns`, `errors`, `retries` |
| `GET /healthz` | `{ok: true}` |

Thread ids live in `AGENT_STATE_DIR/sessions.json`, transcripts in the SDK's own store (`~/.claude`). Runs are in memory. Logs are JSON lines on stdout.

## What the agent can touch
| | |
|---|---|
| Org files | `tendora` tools ([`tools.ts`](tools.ts)): `list_files`, `read_file`, `write_file` (not `documents/` or `tenders/<id>/deal.json`), `list_tenders`, `create_tender`. Each call goes to the file API with `INTERNAL_API_KEY` and `X-Org-Id: <org id>`, bound when the run starts, so the API keeps it in that org's folder. A new tender is `POST /v1/tenders` first; its id names the folder |
| Web | Keenable `search_web_pages`, `fetch_page_content` |
| Everything else | denied: no built-in tools at all (no Bash, no disk, no built-in web), no host settings, `CLAUDE.md`, MCP servers or claude.ai connectors (`settingSources: []`, `strictMcpConfig`, `disableClaudeAiConnectors`). If any allowed tool fails to load (Keenable down, rate-limited or refusing the key), the run stops at $0 with `tools did not load (keenable: <status>)` instead of answering without the web. Claude Code caches a 401 from Keenable as `needs-auth` in its config dir (`~/.claude/mcp-needs-auth-cache.json`) and would skip Keenable from then on, so the agent forgets that entry before each run |

## Org files
Layout from [docs/storage.md](../docs/storage.md#org-folder):

| File | |
|---|---|
| `profile.md` | company profile, read |
| `documents/` | deal room, read only |
| `search-terms.md` | markets, CPV codes and queries the agent derived, written |
| `buyers/<slug>.md` | one per buyer (public organisation), shared by its tenders: past awards and patterns, `checked` date in the front matter. Searched again when older than 90 days. Format in [`prompts.ts`](prompts.ts) |
| `tenders/<id>/tender.md` | one per tender, id from `POST /v1/tenders`. YAML front matter in the shape of the app's `Tender` (`id title buyer country market type value currency deadline fit chance odds effort source why reqs people found`; `currency` is the notice's ISO 4217 code, `reqs[].state` is met, likely, hard or unknown, `odds` is what `chance` rests on: the buyer's past awards, bidders, SME wins, incumbent, left out when none were found), then Summary and Risks and gaps. Format in [`prompts.ts`](prompts.ts) |
| `tenders/<id>/application.md` | written by the apply job: how and where to submit (`method where language`), every document the bid needs (`docs[]`: `file`, `state` drafted or needs-you, `note`), `steps`, then Notes. Format in [`prompts.ts`](prompts.ts) |
| `tenders/<id>/drafts/` | the drafts the apply job wrote (markdown, in the bid's language), for the user to review and approve |
| `tenders/<id>/deal.json` | the app's and the API's (stage, approvals, submission): read only |

## Env
| Var | |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key |
| `KEENABLE_API_KEY` | optional; keyless works with a per-IP rate limit |
| `TENDORA_API_URL`, `INTERNAL_API_KEY` | the file API's `/v1` base and the internal key for org agents (same value as in `api/`) |
| `AGENT_STATE_DIR` | runtime state (SDK working dirs), never org data; default `~/.tendora-agent` |
| `AGENT_MODEL` | default `claude-haiku-5-5` ([why](../docs/agent-model-eval.md)) |
| `AGENT_EFFORT` | overrides the per-job effort (search and apply `high`, chat `low`) |
| `AGENT_MAX_BUDGET_USD` | stop a run above this spend; default `5` |
| `AGENT_RETRY_MINUTES` | waits before retrying a run that failed at $0; default `1,5,15` |
| `AGENT_API_KEY` | bearer key for the HTTP API |
| `PORT`, `HOST` | default `8788`, `0.0.0.0` with a key (else `127.0.0.1`) |

A search on a full profile takes ~25 turns, ~2 min and ~$0.10 on Haiku 5.5 (~$1.40 on Opus 5.5). Haiku bills 5x per request once its prompt passes 100K tokens, which long searches reach: keep `fetch_page_content` calls narrow (`prompt`, `max_chars`).

## Try it on the local stack
```sh
supabase start                                    # from the repo root, see supabase/README.md
INTERNAL_API_KEY=<32+ chars> SUPABASE_URL=… SUPABASE_SECRET_KEY=… node api/server.ts   # file API on :8789
export TENDORA_API_URL=http://127.0.0.1:8789/v1 INTERNAL_API_KEY=<same>
node agent/cli.ts search <org_id>                 # an orgs row with profile.md, e.g. from onboarding (api/)
```

## Run in the VM
One container per VM serves every org. Org data stays behind the file API (`api/`); the container only keeps runtime state.

```sh
docker build -t crispy-tenders-agent agent/
# agent.env: ANTHROPIC_API_KEY, KEENABLE_API_KEY, TENDORA_API_URL, INTERNAL_API_KEY, AGENT_API_KEY
# tendora-agent-state: chat thread ids; tendora-claude: chat transcripts. Both keep threads alive across a new image
docker run -d --name agent --restart unless-stopped \
  --env-file agent.env \
  -p 127.0.0.1:8788:8788 \
  -v tendora-agent-state:/data/state \
  -v tendora-claude:/home/node/.claude \
  crispy-tenders-agent
curl localhost:8788/healthz
```

- Same VM as the WhatsApp bridge: `AGENT_URL=http://127.0.0.1:8788/agent/chat` there. The file API starts the first search on `AGENT_API_URL=http://127.0.0.1:8788`. The agent needs no public URL; reach it from the tailnet with `tailscale serve --bg 8788` if the API runs elsewhere.
- `TENDORA_API_URL` must be reachable from inside the container: for an API on the same machine, `http://host.docker.internal:8789/v1`.
- `agent.env` is ignored by git.
