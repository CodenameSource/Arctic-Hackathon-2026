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
| Agent runtime | one agent per organisation: search, requirements, help with documents, apply, chat | Claude Agent SDK in a VM |
| WhatsApp | a chat with the org agent: we receive each message, pass it to the agent, send its reply | Meta Cloud API, [`whatsapp/`](../whatsapp/README.md) |
| Storage | orgs, tenders and the deal room (company documents): ids and paths in Postgres, content in files. See [storage.md](storage.md) | Supabase Postgres + Storage |

## API (agent-facing, mirrors the UI)
- Onboarding: `POST /v1/signup`, `GET /v1/onboarding`, `PUT /v1/profile/sections/{id}`, `POST /v1/documents`. See [onboarding.md](onboarding.md)
- `GET /tenders`, `GET /tenders/{id}`: matches with fit, deadline, requirements
- `POST /tenders/{id}/apply`, `GET /deals`, `PATCH /deals/{id}`: applications and open deals
- Webhooks in: `/webhooks/creem`, `/webhooks/keenable`, `/webhooks/whatsapp`

## CREEM test mode

Tendora's product app serves Settings at `/#/settings`. Its Vite development and preview servers mount `POST /api/billing/checkout`, `GET /api/billing/status`, and `POST /webhooks/creem` from the repository's `server/` directory. Checkout uses CREEM's test API with a server-selected recurring product. Settings reads the status from the server. A successful redirect only brings the browser back to Settings.

The server verifies `creem-signature` over the raw body before reading the event. `checkout.completed` links the server's checkout request to the subscription, and subscription events update its status using the provider's timestamps. The checkout request and subscription are stored in memory under a server-issued, anonymous HttpOnly browser session. Use the same browser and leave the server running during the demo. Account-linked persistence and subscription-based access checks belong with the future app backend.

### Keep an existing sandbox

If the test store was created using CREEM's sandbox API, sign in with the account that should manage it at [Claim a sandbox](https://www.creem.io/claim) and submit its claim token before it expires. The existing recurring product, test key, and webhook endpoints carry over. Select **Test mode** in the dashboard and check that the recurring product matches the ID configured in Tendora. Keep the claim token and credentials in private local storage. [CREEM sandbox guide](https://docs.creem.io/ai/for-agents/sandbox)

### Run the local checkout

1. Use a recurring product and its `prod_…` ID from a CREEM **test** store, along with that store's `creem_test_…` API key. Forward `checkout.completed` and the `subscription.*` lifecycle events. To create a temporary endpoint, run `creem listen --environment test --forward-to http://localhost:5173/webhooks/creem`. To reuse a saved CLI-mode endpoint and its signing secret across restarts, add `--webhook <id>` with the endpoint ID. Use the same test key for the CLI and the app. A public HTTPS endpoint registered in **Developers → Webhooks** can also receive deliveries. [CREEM CLI guide](https://docs.creem.io/code/cli#local-webhooks)
2. Copy the repository's `.env.example` to `.env.local` at the repository root. Set `CREEM_WEBHOOK_SECRET` to the signing secret from the selected endpoint. Run `npm ci` and `npm run dev` from `app`. Use the same app origin in the browser as `CREEM_APP_URL`.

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
3. New tender → fetch documents with schema → requirements: met / hard / likely.
4. Good match → WhatsApp message.
5. Apply pressed → agent prepares the application; submits where it can.
6. WhatsApp message in → agent answers with the same tools as the API.

## Open
- [ ] App stack
- [x] WhatsApp provider: Meta Cloud API test number
- [ ] VM provider for org agents (boat?)
- [ ] MCP next to the API
