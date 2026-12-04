# Org agent

One agent per organisation, on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk). It reads and writes that organisation's files through our [file API](../docs/storage.md#file-api) (`api/`, on Supabase) and reaches the web through [Keenable](https://keenable.ai) (MCP). Node ≥ 24, no build step.

```sh
cd agent && npm install
npx playwright-core install --only-shell chromium   # headless Chromium for submit runs
node check.ts                        # self-check, no network (its browser part is skipped without Chromium)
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
| `POST /agent/chat` `{org, session, text, turn?}` → `{reply}` | one chat turn, the WhatsApp bridge contract (#17). `session` (the sender's phone) keeps its own thread; turns of one thread run one at a time. `turn` (uuid) names the turn's [live events](#live-events). With `accept: application/x-ndjson` it streams one line per step (`{kind: "step", text}`, also `{kind: "text"}` chunks of the reply), then `{reply}` or `{error}` |
| `POST /agent/runs` `{org, job: "search"}` → `202 {id, status: "running"}` | tender search in the background, one run per org at a time. A run that fails before the agent spends anything (tools did not load, file API down) is retried after 1, 5 and 15 min |
| `POST /agent/runs` `{org, job: "triage", pages: [{url, title?, summary?}]}` → `202 {id, status: "running"}` | new pages from the platform's Keenable Monitors (1 to 20, http(s)): keeps the open tenders among them as a search would, and texts the user about one with fit 4 or more. Started by the API ([monitors.md](../docs/monitors.md)). Same queue and retries as search |
| `POST /agent/runs` `{org, job: "apply", tender}` → `202 {id, status: "running"}` | drafts the application for one tender in the background: `application.md` and `drafts/`. A rerun revises them. 404 if `tenders/<tender>/tender.md` does not exist. Same queue and retries as search |
| `POST /agent/runs` `{org, job: "submit", tender}` → `202 {id, status: "running"}` | starts a portal submission when the application is approved, the listed drafts match their approved revisions, and the required uploads are available ([below](#submit-runs)). Returns 409 if any check fails or the tender already has an active submit run. Same queue, no retries |
| `GET /agent/runs/:id` | `job`, `tender` (apply, submit), `pages` (triage), `status` (running, waiting, done, failed), `summary`, `files` written, `costUsd`, `turns`, `errors`, `retries`. Submit runs also: `question` `{id, text, kind, secret}` while waiting, `log` (progress lines) |
| `POST /agent/runs/:id/answer` `{question, text}` → `{ok: true}` | the user's answer to the open question (`text` up to 2,000 characters). 404 unknown run, 409 if `question` is not the open one. Never logged or echoed |
| `GET /healthz` | `{ok: true}` |

Thread ids live in `AGENT_STATE_DIR/sessions.json`, transcripts in the SDK's own store (`~/.claude`). Runs live in `AGENT_STATE_DIR/runs.json` (kept 7 days after they end): after a restart a search that was cut off starts again under its id, an apply or submit run fails and asks its user to start it again. Logs are JSON lines on stdout.

## Live events
What a run or a chat turn is doing, as it does it ([`events.ts`](events.ts)): each tool call as a short line (`step`: "Searching the web: …", "Reading drafts/cover-letter.md", never what is written or typed), the model's thinking (summarized) and text as they stream (`thinking`, `text`, chunks of ~250 ms joined by `block`), a submit run's progress lines (`log`) and each change of a run's status (`status`). With `REDIS_URL` each goes to the org's Redis stream `ct:live:<org>` (the last 500, kept a day) and its channel; the API serves them to the app over a WebSocket ([api/README.md](../api/README.md)). A submit run's events are scrubbed of its secrets like everything else it shows. Best effort: without Redis, or with Redis down, runs go on and the app polls.

```sh
docker run -d --name ct-redis --restart unless-stopped -p 127.0.0.1:6379:6379 redis:7-alpine   # then REDIS_URL=redis://127.0.0.1:6379 for the agent and the API
```

## WhatsApp nudges
With `WHATSAPP_URL`, the platform (not the model) texts the user when a run needs them and they may not be on the page: an application is drafted, a submit run's question is still open after `AGENT_NUDGE_SECONDS` (default 60; the question itself stays in the app), a submit run ended. Each with a link to the application (`APP_URL`). Best effort, within the bridge's limits (24 h window, 5 texts an hour).

## Submit runs
The runner rechecks the approved file versions and required uploads when the queued job starts, around uploads and before the final click. The user can upload any required company documents for the agent or send them through guided manual submission. On-request documents without an upload can wait.

1. Reads `application.md`, `deal.json` and `tender.md`, opens `where`, and posts short progress lines to the run's `log`.
2. Logs in by asking: `ask_user` kind `login` for the username, kind `login` with `secret` for the password, kind `code` with `secret` for a 2FA code, kind `info` for a magic link or SSO the user approves elsewhere. The run is `waiting` while a question is open.
3. Fills the forms only from the files; anything they do not answer is a kind `info` question. Uploads the approved drafts and documents in the order of `docs`.
4. Before the click that sends the bid, asks kind `confirm` with a summary. Only `yes` (any case; the app's buttons send `yes` or `no`) allows the final click; anything else stops the run.
5. Writes `tenders/<id>/submission.md` (`status` submitted, stopped or failed, `reference`, `submitted_at`, `portal`) in every outcome, and saves the receipt as `tenders/<id>/submission/receipt.png`. If the agent ends without it (no answer, budget, a crash), the job writes a `failed` one.

Security:
- A secret answer (password, code) stays in the agent process, in a map of that run, cleared when the run ends. The model gets a handle (`secret:1`) and `type_secret` types the value; only that tool reads it. Every tool result, progress line, summary and error is scrubbed of the values before the model or the run sees them (the page's accessibility tree would show a typed password). Submit runs keep no SDK transcript on disk (`persistSession: false`).
- `click` with `final: true` is refused unless the last `confirm` question of this run was answered `yes`; one yes allows one final click. Page dialogs are dismissed, except during the final click.
- A question unanswered for 15 minutes ends the run as failed (`no answer`).
- One headless Chromium per run, a fresh context, closed at the end with the run's temp folder of downloaded files. `navigate` takes http and https only. `upload` only takes files of `tenders/<tender>/` and `documents/`.
- The agent API is internal (bearer key); the public API checks the run's org before it shows or answers a run.

## What the agent can touch
| | |
|---|---|
| Org files | `tendora` tools ([`tools.ts`](tools.ts)): `list_files`, `read_file`, `write_file` (not `documents/` or `tenders/<id>/deal.json`), `list_tenders`, `create_tender`, `set_profile_picture` (the company's picture in the app, from a public https PNG, JPEG or WebP up to 2 MB, fetched with the same private-network guard as buyer pages; only when the user asks). Each call goes to the file API with `INTERNAL_API_KEY` and `X-Org-Id: <org id>`, bound when the run starts, so the API keeps it in that org's folder. A new tender is `POST /v1/tenders` first; its id names the folder. `create_tender` refuses a notice already stored (same source URL without locale, or same TED-style notice number such as 776095-2026) and names the file to update instead |
| Web | Keenable `search_web_pages`, `fetch_page_content` |
| Browser and user | submit runs only, `portal` tools ([`submit.ts`](submit.ts)), Playwright on headless Chromium: `navigate`, `snapshot` (URL, title, accessibility tree with refs), `click`, `type`, `type_secret`, `select`, `upload` (org files, downloaded for the run), `screenshot` (form fields blanked, to `tenders/<id>/submission/`), `ask_user`, `progress`. Up to 150 turns |
| WhatsApp | `send_whatsapp` ([`whatsapp.ts`](whatsapp.ts)): texts the company's user unprompted, e.g. a new high-fit tender; at most one per run, never in a chat. Through the bridge's `POST /send`; only when `WHATSAPP_URL` is set |
| WhatsApp visual | `send_whatsapp_visual`: a picture in the design system (headline, up to 4 numbers, up to 8 rows: tenders with fit, deadline and a requirements bar, or requirements with ✓ ? ! –). One fixed template ([`visual.ts`](visual.ts)) rendered to PNG by the headless Chromium, fonts in `fonts/` (Inter, JetBrains Mono; SIL OFL). In WhatsApp chat turns (marked in the prompt) and background news. Through the bridge's `POST /send-image` |
| Everything else | denied: no built-in tools at all (no Bash, no disk, no built-in web), no host settings, `CLAUDE.md`, MCP servers or claude.ai connectors (`settingSources: []`, `strictMcpConfig`, `disableClaudeAiConnectors`). If any allowed tool fails to load (Keenable down, rate-limited or refusing the key), the run stops at $0 with `tools did not load (keenable: <status>)` instead of answering without the web. Claude Code caches a 401 from Keenable as `needs-auth` in its config dir (`~/.claude/mcp-needs-auth-cache.json`) and would skip Keenable from then on, so the agent forgets that entry before each run |

## Org files
Layout from [docs/storage.md](../docs/storage.md#org-folder):

| File | |
|---|---|
| `profile.md` | company profile, read |
| `documents/` | deal room, read only |
| `search-terms.md` | markets, CPV codes and queries the agent derived, written. Its front matter's `monitors:` list (up to 3 topics) becomes the org's Keenable Monitors ([monitors.md](../docs/monitors.md)) |
| `buyers/<slug>.md` | one per buyer (public organisation), shared by its tenders: past awards and patterns, `checked` date in the front matter. Searched again when older than 90 days. Format in [`prompts.ts`](prompts.ts) |
| `tenders/<id>/tender.md` | one per tender, id from `POST /v1/tenders`. YAML front matter in the shape of the app's `Tender` (`id title buyer country market type value currency deadline fit chance odds effort source why reqs people found`; `currency` is the notice's ISO 4217 code, `reqs[].state` is met, likely, hard or unknown, `odds` records documented buyer awards and is omitted when none were found, and `chance` is optional and appears only when those awards support an estimate), then Summary and Risks and gaps. Format in [`prompts.ts`](prompts.ts) |
| `tenders/<id>/application.md` | written by the apply job: how and where to submit (`method where language`), every document the bid needs (`docs[]`: `file`, `state` drafted or needs-you, `note`), `steps`, then Notes. Format in [`prompts.ts`](prompts.ts) |
| `tenders/<id>/drafts/` | the drafts the apply job wrote (markdown, in the bid's language), for the user to review and approve |
| `tenders/<id>/submission.md` | written by the submit job: `status` (submitted, stopped, failed), `reference`, `submitted_at`, `portal`, then what happened and what the user must still do. Format in [`prompts.ts`](prompts.ts) |
| `tenders/<id>/submission/` | screenshots of the submit run, e.g. `receipt.png` |
| `tenders/<id>/deal.json` | the app's and the API's (stage, approvals, submission): read only |

## Env
| Var | |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API key |
| `KEENABLE_API_KEY` | optional; keyless works with a per-IP rate limit. Set it in production |
| `TENDORA_API_URL`, `INTERNAL_API_KEY` | the file API's `/v1` base and the internal key for org agents (same value as in `api/`) |
| `WHATSAPP_URL` | the WhatsApp bridge (`whatsapp/`), e.g. `http://127.0.0.1:8787`; enables `send_whatsapp` and `send_whatsapp_visual` |
| `REDIS_URL` | optional: [live events](#live-events) for the app, e.g. `redis://127.0.0.1:6379` (`rediss://` for TLS) |
| `APP_URL` | optional: the app, for the links in [WhatsApp nudges](#whatsapp-nudges) |
| `AGENT_STATE_DIR` | runtime state (SDK working dirs), never org data; default `~/.tendora-agent` |
| `AGENT_MODEL` | default `claude-haiku-5-5` ([why](../docs/agent-model-eval.md)) |
| `AGENT_EFFORT` | overrides the per-job effort (search, triage, apply and submit `high`, chat `low`) |
| `AGENT_MAX_BUDGET_USD` | stop a run above this spend; default `5` |
| `AGENT_RETRY_MINUTES` | waits before retrying a run that failed at $0; default `1,5,15` |
| `AGENT_API_KEY` | bearer key for the HTTP API |
| `PORT`, `HOST` | default `8788`, `0.0.0.0` with a key (else `127.0.0.1`) |

A search on a full profile takes ~25 turns, ~2 min and ~$0.10 on Haiku 5.5 (~$1.40 on Opus 5.5). Haiku bills 5x per request once its prompt passes 100K tokens, which long searches reach: keep `fetch_page_content` calls narrow (`prompt`, `max_chars`).

## Try it on the local stack
The whole apply and submit flow against a mock buyer portal, step by step (also for coding agents): [test/README.md](test/README.md).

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
- The image carries headless Chromium for submit runs, about +860 MB.
- `agent.env` is ignored by git.
