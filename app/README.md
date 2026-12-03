# Crispy Tenders app (UI)

The platform screens on the design system (`../design`), on live data: `npm run dev` mounts the API (`../api`, `/v1/*` and `/setup.md`) on the app's own origin, against the Supabase project in the root `.env`. After the first search, Apply, "Ask agent" and WhatsApp open the plan dialog ([CREEM](../docs/architecture.md#creem-test-mode)).

```sh
cp .env.example .env        # repo root; SUPABASE_SECRET_KEY and INTERNAL_API_KEY from a teammate
cd app && npm install
npm run dev                 # http://localhost:5173
node ../api/seed.ts you@company.com   # once: the Verda demo org with that login email; prints a one-time login link
```

**Login.** Humans: magic link to the email the agent signed up with (`POST /v1/login`); the link lands on `#access_token=…`, and the Supabase session is the bearer for every API call. Agents: `tnd_` keys. The hosted project sends at most 2 login emails an hour without custom SMTP; the seed's printed link needs no email.

**Data.** Tenders are `tenders/<id>/tender.md` as the org agent writes them (front matter in [agent/prompts.ts](../agent/prompts.ts)), all in one `GET /v1/tenders`. Their `odds` block (the buyer's past awards: count, median bids, SME wins, incumbent, notes) is the basis under Chance and the buyer panel; the panel opens the buyer's full history, `buyers/<slug>.md`, through `GET /v1/files/{path}`. No `odds`: the chance is a rough guess and the panel says so. A deal is `tenders/<id>/deal.json` (`stage`, `contact`, `note`, `applied_at`, `run`, `approved`, `approved_at`, `submitted_at`, `reference`), written by the API and the app, never by the agent. Apply calls `POST /v1/tenders/{id}/apply`, which starts the org agent's apply job; it writes `tenders/<id>/application.md` (how and where to submit, language, the documents in order, steps) and the drafts in `tenders/<id>/drafts/`. The application page reads them: you approve each draft (`approved: [{file, at}]`; a draft that changed after `at` needs review again) or ask for changes, a chat turn (`POST /v1/agent/chat`), then approve all (`approved_at`). Then the page guides the submission: the company submits on the buyer's portal (or by email, post) itself, following the steps with the approved files, and confirms with the receipt (`reference`, `submitted_at`, stage `submitted`). Our agent never logs in to buyer portals. Requirement buttons send a chat turn too; without `AGENT_API_URL` the app says the agent isn't connected. WhatsApp in Settings uses `POST /v1/whatsapp` (needs `WHATSAPP_NUMBER`).

Elsewhere: `npm run build` and serve `dist/` with `VITE_API_URL` pointing at the API (CORS is open, bearer only).

| Route | Page |
|---|---|
| `#/start` | public start page: prompt for your agent, magic-link login |
| `#/` | tenders: market map, agent log, list with fit, deadline, status, effort |
| `#/tenders/{id}` | one tender: requirements, apply, people, source |
| `#/tenders/{id}/application` | the application: method, language, documents in order; read, approve or ask for changes per draft; once approved, how to submit and the receipt |
| `#/deals` | Kanban: preparing, submitted, won, lost |
| `#/profile` | company profile as markdown files, search terms |
| `#/settings` | plan (the org's CREEM status), WhatsApp (open chat or scan QR; `VITE_WHATSAPP_NUMBER`), API keys |

## Where things live
| File | Holds |
|---|---|
| `src/api.ts` | API calls, login session (magic link, refresh) |
| `src/store.tsx` | org, tenders and deals from the API; hash router |
| `src/data.ts` | types for tender.md and deal.json, markets |
| `src/tenders.ts` | tender.md parser, days left, status, money |
| `src/application.ts` | application.md parser, review state of each draft |
| `src/md.tsx` | the small markdown renderer for agent files |
| `../api/seed.ts` | the Verda example data, written through the API |
| `src/ds.tsx` | design system primitives (copied from `design/src/CrispyTenders.tsx`) + world map |
| `src/app.css` | page layouts, `ap-` prefix, on top of `crispy-tenders.css` |
| `src/world.json` | dotted world map, generated with `dotted-map` |

![Tenders](shots/tenders.png)
