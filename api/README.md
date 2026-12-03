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
| `AGENT_API_URL`, `AGENT_API_KEY` | org agent server (#22): chat, apply runs; first search on complete, tried 3 times over 35 s. If the agent never takes it, the next status read starts over (and sends another login link). Unset: skipped, logged |
| `APP_URL` | where the magic link lands |
| `WHATSAPP_NUMBER` | our WhatsApp number, digits (`15552044034`); unset: `POST /v1/whatsapp` answers `whatsapp_unavailable` |
| `CREEM_API_KEY`, `CREEM_PRODUCT_ID`, `CREEM_WEBHOOK_SECRET` | the plan ([architecture.md](../docs/architecture.md#creem-test-mode)); unset: `POST /v1/billing/checkout` answers `billing_unavailable` |
| `INTERNAL_API_KEY` | org agents and the WhatsApp bridge (`POST /internal/whatsapp`): this key + `X-Org-Id` act as that org. At least 32 characters; unset: disabled |
| `PORT`, `HOST`, `SIGNUPS_PER_HOUR`, `LOG_REQUESTS` | 8789, 127.0.0.1, 5, off |

The app (`app/`, `npm run dev`) mounts this server on its own origin. Browser logins: `POST /v1/login {email}` sends a Supabase magic link to an org's signup email; the session's access token is then the bearer (refresh: `POST /v1/session/refresh`). `GET /v1/tenders` returns every tender with its `deal.json`, `/v1/keys` lists, creates and revokes keys, `POST /v1/agent/chat {text}` forwards one turn to the org agent. After the first search, Apply, the agent chat and WhatsApp need a plan (`402 payment_required` → `POST /v1/billing/checkout`; `POST /webhooks/creem` sets it).

Apply ([flow.md](../docs/flow.md#3-apply-and-track)): `POST /v1/tenders/{id}/apply {contact?}` answers `202 {deal, run: {id} | null, agent: "started" | "offline" | "failed"}`. It writes `tenders/<id>/deal.json` (stage `preparing`) unless one exists, starts the org agent's `apply` job and keeps its id in deal.json `run`. `404` without `tender.md`, `402 payment_required` without a plan once the free search found a tender; an agent that is unset (`offline`) or down (`failed`) does not fail the call. `GET /v1/agent/runs/{runId}` follows that run (status, files written): only the caller's org's runs, `503 agent_offline` without `AGENT_API_URL`. `node api/seed.ts <email>` writes the Verda demo org and prints a login link.

**Not yet**
- **Email provider:** codes go to the server log until there is one. Magic links go through Supabase Auth, which lands in Mailpit locally; the hosted project needs custom SMTP.
- **Cleanup:** unclaimed accounts are refused after 7 days but not deleted.
- **One process:** rate limits and the per-file write lock live in memory, so there is one API instance for now.
