# Architecture (sketch)

```
CEO's agent ── API / MCP ─┐
Browser ─── magic link ───┤
WhatsApp ─── provider ────┤
                          ▼
                    App + API ──── DB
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
| Auth | agents: API key from signup; humans: email magic link | own code + email provider |
| Payment | subscription checkout, status via webhook | CREEM |
| AI search | find tenders, read notices and documents, extract requirements as JSON, watch portals | Keenable |
| Tender data | EU notices with CPV, value, deadline; free, no key | TED API |
| Agent runtime | one agent per organisation: search, requirements, help with documents, apply | Claude Agent SDK |
| WhatsApp | alerts out, yes/no back | open |
| DB | company, tenders, requirements, deals | open |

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
4. Good match → WhatsApp alert.
5. Apply pressed → agent prepares the application; submits where it can.

## Open
- [ ] App stack and DB
- [ ] WhatsApp provider: Twilio sandbox vs. Meta Cloud API test number
- [ ] Email provider for magic links
- [ ] Where org agents run: worker on our server vs. one sandbox per org (boat)
- [ ] MCP next to the API
