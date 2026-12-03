# Architecture (sketch)

```
CEO's agent ── API / MCP ─┐
Browser ─── magic link ───┤
WhatsApp chat ─ provider ─┤
                          ▼
                    App + API ──── Supabase: Auth, Postgres, Storage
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
| Agent runtime | one agent per organisation: search, requirements, help with documents, apply, chat | Claude Agent SDK in a VM, [`agent/`](../agent/README.md) |
| WhatsApp | a chat with the org agent: we receive each message, pass it to the agent, send its reply | Meta Cloud API, [`whatsapp/`](../whatsapp/README.md) |
| Storage | orgs, tenders and the deal room (company documents): ids and paths in Postgres, content in files. See [storage.md](storage.md) | Supabase Postgres + Storage |

## API (agent-facing, mirrors the UI)
- Onboarding: `POST /v1/signup`, `GET /v1/onboarding`, `PUT /v1/profile/sections/{id}`, `POST /v1/documents`. See [onboarding.md](onboarding.md)
- `GET /tenders`, `GET /tenders/{id}`: matches with fit, deadline, requirements
- `POST /tenders/{id}/apply`, `GET /deals`, `PATCH /deals/{id}`: applications and open deals
- Webhooks in: `/webhooks/creem`, `/webhooks/keenable`, `/webhooks/whatsapp`

## CREEM test mode

Crispy Tenders' product app serves Settings at `/#/settings`. Its Vite development and preview servers mount `POST /api/billing/checkout`, `GET /api/billing/status`, and `POST /webhooks/creem` from the repository's `server/` directory. Checkout uses CREEM's test API with a server-selected recurring product. Settings reads the status from the server. A successful redirect only brings the browser back to Settings.

The server verifies `creem-signature` over the raw body before reading the event. `checkout.completed` links the server's checkout request to the subscription, and subscription events update its status using the provider's timestamps. The checkout request and subscription are stored in memory under a server-issued, anonymous HttpOnly browser session. Use the same browser and leave the server running during the demo. Account-linked persistence and subscription-based access checks belong with the future app backend.

1. In a CREEM **test** store, create a recurring product and get its `prod_…` ID and `creem_test_…` API key. Forward test events with the [CREEM CLI](https://docs.creem.io/code/cli#local-webhooks) using `creem listen --forward-to http://localhost:5173/webhooks/creem`, or register a public HTTPS URL for `/webhooks/creem` in **Developers → Webhooks**. Copy that endpoint's signing secret. Forward `checkout.completed` and the `subscription.*` lifecycle events.
2. Copy the repository's `.env.example` to `.env.local` at the repository root and set these server-only variables. Run `npm ci` and `npm run dev` from `app`. Use the same app origin in the browser as `CREEM_APP_URL`.

   ```dotenv
   CREEM_API_KEY=creem_test_...
   CREEM_PRODUCT_ID=prod_...
   CREEM_WEBHOOK_SECRET=...
   CREEM_APP_URL=http://localhost:5173
   ```

3. Open `http://localhost:5173/#/settings`, start checkout, and complete it with a [CREEM test card](https://docs.creem.io/getting-started/test-mode). Confirm that Settings changes to **Active** after webhook delivery. A browser without the checkout session shows **No subscription**.

Run the local HTTP fixture with `node --test server/creem.test.mts` from the repository root. It stubs the checkout API and exercises the webhook endpoint with representative signed payloads.

[CREEM checkout API](https://docs.creem.io/api-reference/endpoint/create-checkout) · [CREEM webhook guide](https://docs.creem.io/code/webhooks)

## Agent loop
1. Profile changes → derive search terms → set Keenable Monitors.
2. Monitor hit or scheduled run → search Keenable + TED → score fit → store tender.
3. New tender → fetch documents with schema → requirements: met / likely / hard / unknown.
4. Good match → WhatsApp message.
5. Apply pressed → agent prepares the application; submits where it can.
6. WhatsApp message in → agent answers with the same tools as the API.

## Open
- [ ] App stack
- [x] WhatsApp provider: Meta Cloud API test number
- [ ] VM provider for org agents (boat?). The agent ships as one Docker image for all orgs: [`agent/`](../agent/README.md#run-in-the-vm)
- [ ] MCP next to the API
