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
| WhatsApp | a chat with the org agent: we receive each message, pass it to the agent, send its reply | open |
| Storage | orgs, tenders and the deal room (company documents): ids and paths in Postgres, content in files. See [storage.md](storage.md) | Supabase Postgres + Storage |

## API (agent-facing, mirrors the UI)
- `POST /signup`: email → API key
- `GET /onboarding/status`: progress, next field to fill
- `PUT /company`, `POST /documents`: profile and supporting files
- `GET /tenders`, `GET /tenders/{id}`: matches with fit, deadline, requirements
- `POST /tenders/{id}/apply`, `GET /deals`, `PATCH /deals/{id}`: applications and open deals
- Webhooks in: `/webhooks/creem`, `/webhooks/keenable`, `/webhooks/whatsapp`

## Agent loop
1. Profile changes → derive search terms → set Keenable Monitors.
2. Monitor hit or scheduled run → search Keenable + TED → score fit → store tender.
3. New tender → fetch documents with schema → requirements: met / hard / likely.
4. Good match → WhatsApp message.
5. Apply pressed → agent prepares the application; submits where it can.
6. WhatsApp message in → agent answers with the same tools as the API.

## Open
- [ ] App stack
- [ ] WhatsApp provider: Twilio sandbox vs. Meta Cloud API test number
- [ ] VM provider for org agents (boat?)
- [ ] MCP next to the API
