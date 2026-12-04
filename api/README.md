# API: agent-first onboarding

The endpoints from [docs/onboarding.md](../docs/onboarding.md) that the CEO's agent calls while following [`app/public/setup.md`](../app/public/setup.md). Plus the file API from [docs/storage.md](../docs/storage.md) (`/v1/files`, `POST /v1/tenders`), which the org agents use. Node ≥ 24, no dependencies, no build step. Data goes to Supabase (#27) over REST with the secret key: tables `orgs`, `api_keys`, `documents`, files in the `org-files` bucket under `<org id>/`.

```sh
supabase start                       # local stack, applies supabase/migrations
node api/check.ts                    # end to end against the local stack; reads its keys from `supabase status`
SUPABASE_URL=… SUPABASE_SECRET_KEY=… node api/server.ts   # :8789; GET /setup.md serves the guide with this server as the API base
```

| Env | |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | required |
| `PUBLIC_API_URL` | base written into `/setup.md`; default: the request's host |
| `AGENT_API_URL`, `AGENT_API_KEY` | org agent server (#22): chat, apply and submit runs; first search on complete, tried 3 times over 35 s; its run id goes to `orgs.search_run` and `GET /v1/onboarding` shows the run's state as `search`. If the agent never answers, or loses a run that found no tender, the next status read starts over; if it refuses, `search` shows `failed`. Unset: the search waits, `search.state` is `offline` |
| `APP_URL` | where the magic link lands |
| `REDIS_URL` | where the org agent puts its live events (`redis://127.0.0.1:6379`); enables `GET /v1/stream`. Unset: the stream answers 503 and the app polls |
| `WHATSAPP_NUMBER` | our WhatsApp number, digits (`15552044034`); unset: `POST /v1/whatsapp` answers `whatsapp_unavailable` |
| `CREEM_API_KEY`, `CREEM_PRODUCT_ID`, `CREEM_WEBHOOK_SECRET` | the plan ([architecture.md](../docs/architecture.md#creem-test-mode)); unset: `POST /v1/billing/checkout` answers `billing_unavailable` |
| `PAYWALL` | `off`: no `402 payment_required`, the app shows no plan dialog. Local testing only, never in production; unset or any other value: the paywall is on |
| `KEENABLE_API_KEY`, `KEENABLE_MONITORS`, `MONITOR_RUNS_PER_DAY` | Keenable Monitors for paid orgs ([monitors.md](../docs/monitors.md)): on with a key unless `KEENABLE_MONITORS=0`. Webhooks go to the first https one of `PUBLIC_API_URL` and `APP_URL`; without one the API polls. Triage runs per org in 24 hours, default 3 |
| `INTERNAL_API_KEY` | org agents and the WhatsApp bridge (`POST /internal/whatsapp`): this key + `X-Org-Id` act as that org. At least 32 characters; unset: disabled |
| `PORT`, `HOST`, `SIGNUPS_PER_HOUR`, `LOG_REQUESTS` | 8789, 127.0.0.1, 5, off |

The app (`app/`, `npm run dev`) mounts this server on its own origin. Browser logins: `POST /v1/login {email}` sends a Supabase magic link to an org's signup email; the session's access token is then the bearer (refresh: `POST /v1/session/refresh`). `GET /v1/tenders` returns every tender with its `deal.json`, `/v1/keys` lists, creates and revokes keys, `POST /v1/agent/chat {text, turn?}` forwards one turn to the org agent; `turn`, a uuid you choose, names the turn's live events. `PATCH /v1/org {name?, website?}` renames the company (same rules as signup; the email stays). `POST /v1/search` searches again with the current profile (`202`; `409 search_running` while one is under way, `429 search_cooldown` until `search.again_at` (one a day), `409 profile_incomplete`, `402` once the org has a tender and no plan). `PUT /v1/profile/picture` (the image as the body) sets the company's picture, `DELETE` removes it; `GET /v1/onboarding` returns it as `org.picture`. After the first search, Apply, the agent chat and WhatsApp need a plan (`402 payment_required` → `POST /v1/billing/checkout`; `POST /webhooks/creem` sets it).

Apply ([flow.md](../docs/flow.md#3-apply-and-track)): `POST /v1/tenders/{id}/apply {contact?}` answers `202 {deal, run: {id} | null, agent: "started" | "offline" | "failed"}`. It writes `tenders/<id>/deal.json` (stage `preparing`) unless one exists, starts the org agent's `apply` job and keeps its id in deal.json `run`. `404` without `tender.md`, `402 payment_required` without a plan once the free search found a tender; an agent that is unset (`offline`) or down (`failed`) does not fail the call. `GET /v1/agent/runs/{runId}` follows that run (status, files written, open `question`, progress `log`): only the caller's org's runs, `503 agent_offline` without `AGENT_API_URL`. `node api/seed.ts <email>` writes the Verda demo org and prints a login link.

Submit uses `POST /v1/tenders/{id}/submit` and answers `202 {run: {id} | null, agent}` like apply. It returns `402` without a plan and `409` when the portal application lacks approval, a valid checklist, a current approved draft or an uploaded document required now. The error message identifies what needs attention. Approvals record the exact storage revision in `approved[].revision`. A ready application starts the headless portal job and records its id in `deal.json` under `submit_run`. The user answers each run's open question, including the final confirmation, with `POST /v1/agent/runs/{runId}/answer {question, text}`. The endpoint answers `{ok: true}`, `404` for another organisation's run or `409 not_open` for a closed question. Answers can be up to 2,000 characters. The API forwards them without logging or storing them.

Live ([`live.ts`](live.ts)): `GET /v1/stream` is a WebSocket of the org agent's live events, for the caller's org only. The browser sends `{"type":"auth","token":"<bearer>"}` first (an API key or the session token; other clients may send `Authorization` instead); the server answers `{"type":"ready"}`, the org's recent events (the last 300, at most a day old, with `replay: true`), then each new one: `{"type":"event", id, run?, turn?, kind, text, block?, at}`; `status` events also carry the run's `job` and `tender`. `kind` is `step` (a tool call, e.g. "Searching the web: …"), `thinking` and `text` (chunks: those with the same `block` join up), `log` (a submit run's progress line) or `status` (the run's status changed: read the run again). A bad token gets `{"type":"error"}` and close code 4401. No dependency: the handshake and frames are in `live.ts`, Redis in [`agent/redis.ts`](../agent/redis.ts). The app mounts it on Vite's server; `node api/server.ts` serves it too.

Monitors: a minute after `search-terms.md` is written (and every hour) the API makes each paid org's Keenable monitors follow the `monitors:` list in it, and hands new pages to the org agent's `triage` job, at most `MONITOR_RUNS_PER_DAY` (3) runs per org in 24 hours. `POST /webhooks/keenable/{id}` takes a monitor's deliveries: `204`, `400 invalid_signature` (Standard Webhooks, that monitor's secret, 5 minutes), `404` for an unknown monitor. `GET /v1/monitors` → `{state: on|off|no_plan, topics: [{query, status, since}], pages: [{url, title, topic, state, run, found_at, sent_at}], runs: {today, per_day}}`, the org's own only, for Settings. Tables `monitors` and `monitor_hits`. See [docs/monitors.md](../docs/monitors.md).

**Not yet**
- **Email provider:** codes go to the server log until there is one. Magic links go through Supabase Auth, which lands in Mailpit locally; the hosted project needs custom SMTP.
- **Cleanup:** unclaimed accounts are refused after 7 days but not deleted.
- **One process:** rate limits and the per-file write lock live in memory, so there is one API instance for now.
