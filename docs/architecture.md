# Architecture (sketch)

```
CEO's agent ── API / MCP ─┐
Browser ─── magic link ───┤
WhatsApp chat ─ provider ─┤
                          ▼
                    App + API ──── Supabase: Auth, Postgres, Storage
                     │    ├── Redis: live events → WebSocket /v1/stream
                     │    ├── CREEM: checkout, subscription webhooks
                     │    └── Email: magic links
                     ▼
        Org agent, one per organisation (Claude Agent SDK)
                     ├── Keenable: search, fetch + schema, Monitors
                     └── TED API: EU tenders
```

## Components
| Component | Does | Built with |
|---|---|---|
| App + API | platform UI, public API for agents, webhooks | open |
| Auth | agents: API key from signup; humans: email magic link | Supabase Auth + our API keys |
| Payment | subscription checkout, status via webhook | CREEM |
| AI search | find tenders, read notices and documents, extract requirements as JSON, watch portals | Keenable |
| Tender data | EU notices with CPV, value, deadline; free, no key | TED API |
| Agent runtime | one agent per organisation: search, requirements, help with documents, apply, submit on portals (headless browser, submit runs only), chat | Claude Agent SDK in a VM, [`agent/`](../agent/README.md) |
| WhatsApp | a chat with the org agent: we receive each message, pass it to the agent, send its reply | Meta Cloud API, [`whatsapp/`](../whatsapp/README.md) |
| Live progress | what a run or chat turn is doing (steps, thinking, status), streamed to the app; no polling lag | org agent → Redis stream + pub/sub → API WebSocket `/v1/stream`, [api/README.md](../api/README.md) |
| Storage | orgs, tenders and the deal room (company documents): ids and paths in Postgres, content in files. See [storage.md](storage.md) | Supabase Postgres + Storage |

## API (agent-facing, mirrors the UI)
- Onboarding: `POST /v1/signup`, `GET /v1/onboarding`, `PUT /v1/profile/sections/{id}`, `POST /v1/documents`. See [onboarding.md](onboarding.md)
- `GET /tenders`, `GET /tenders/{id}`: matches with fit, deadline, requirements
- `POST /v1/tenders/{id}/apply {contact?}`: starts the deal (`deal.json`, stage preparing) and the org agent's apply job, which drafts the application. `POST /v1/tenders/{id}/submit`: once approved, the org agent's submit job (headless browser on the buyer's portal). `GET /v1/agent/runs/{runId}` follows a job (status, files, open question, progress log), `POST /v1/agent/runs/{runId}/answer {question, text}` answers its question (login, 2FA code, confirm; never logged or stored). `GET /v1/stream` (WebSocket): the org agent's live events, each step and thought of a run or chat turn as it happens. See [flow.md](flow.md#3-apply-and-track), [api/README.md](../api/README.md)
- `GET /deals`, `PATCH /deals/{id}`: open deals (for now `GET /v1/tenders` returns each tender with its `deal.json`)
- Webhooks in: `/webhooks/creem`, `/webhooks/keenable/{monitor}` ([monitors.md](monitors.md)), `/webhooks/whatsapp`
- Billing: `POST /v1/billing/checkout`; paid actions answer `402 payment_required` after the first search. See [CREEM test mode](#creem-test-mode)

## CREEM test mode

One plan, one CREEM subscription per org. The API owns billing (`api/server.ts`); the price comes from the CREEM product.

**Paywall rule** (`paywall()` in `api/server.ts`): the first search is free. Once the org has a tender, these need a paid plan (`active`, `trialing`, `scheduled_cancel`): Apply (writing `tenders/<id>/deal.json`), `POST /v1/agent/chat`, `POST /v1/whatsapp`, and chats through the WhatsApp bridge. Browsing tenders, the profile and Settings stay free. Our own org agent (internal key) is never gated. Otherwise: `402 payment_required`, `next` → `POST /v1/billing/checkout`.

- `POST /v1/billing/checkout` → `201 {checkout_url, message_for_user, next}`: a CREEM checkout for the caller's org (`request_id` = org id), back to `APP_URL/?checkout=returned`.
- `POST /webhooks/creem`: `creem-signature` (HMAC-SHA256 of the raw body) is checked first. `checkout.completed` and `subscription.*` set `orgs.plan_status`, `creem_subscription_id`, `creem_customer_id`, `plan_updated_at`; older events are ignored.
- `GET /v1/onboarding` → `billing: {status, paid, paywall, price, checkout}`; `checkout` is `null` while CREEM isn't configured.

The app opens one dialog on a paid action, sends the user to CREEM, and on the return shows Activating until the webhook has landed, then returns to the page they left (the Apply draft survives in `sessionStorage`).

**Setup.** Root `.env`: `CREEM_API_KEY` (`creem_test_…` uses `test-api.creem.io`), `CREEM_PRODUCT_ID` (a recurring product), `CREEM_WEBHOOK_SECRET`, `APP_URL`. Locally, forward webhooks without a tunnel: `creem listen --forward-to http://localhost:5173/webhooks/creem` (CREEM CLI, prints the secret). Deployed: register `https://<api host>/webhooks/creem` in CREEM → Developers → Webhooks. Pay with test card `4111 1111 1111 1111`. `node api/check.ts` covers it with CREEM stubbed.

[CREEM checkout API](https://docs.creem.io/api-reference/endpoint/create-checkout) · [CREEM webhooks](https://docs.creem.io/code/webhooks)

## Agent loop
1. Search → search terms, with up to 3 topics that become Keenable Monitors for paid orgs ([monitors.md](monitors.md)).
2. Monitor hit → the agent's triage job reads the new pages → score fit → store tender. A search does the same from scratch.
3. New tender → fetch documents with schema → requirements: met / likely / hard / unknown.
4. Good match → WhatsApp message.
5. Apply pressed → agent drafts the application; the user approves the drafts → agent submits on the buyer's portal in a headless browser, asking the user in the app for the login, 2FA codes and a final yes. Guided manual submission is the fallback.
6. WhatsApp message in → agent answers with the same tools as the API.

## Open
- [ ] App stack
- [x] WhatsApp provider: Meta Cloud API test number
- [ ] VM provider for org agents (boat?). The agent ships as one Docker image for all orgs: [`agent/`](../agent/README.md#run-in-the-vm)
- [ ] MCP next to the API
