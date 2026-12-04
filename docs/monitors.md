# Keenable Monitors: new tenders between searches (#70)

A search finds what is open today. Monitors watch the web for what gets published next: [Keenable Monitors](https://docs.keenable.ai/products/monitors) are standing queries, and each newly crawled page that matches one comes to us minutes later.

## How it works
1. **Topics.** The org agent's search writes `search-terms.md` with a `monitors:` list in its front matter: up to 3 topics in plain words (`agent/prompts.ts`).
   ```markdown
   ---
   monitors:
     - "Public tender notices for port logistics software in Germany or the Netherlands"
   ---
   ```
2. **Monitors.** A minute after `search-terms.md` is written (by a search, or anyone through `PUT /v1/files/search-terms.md`), the API (`api/monitors.ts`) makes that **paid** org's Keenable monitors match the list: it creates new topics, deletes dropped ones and resumes paused ones. An hourly pass (the first a minute after start) does the same for every paid org and catches the rest: a lapsed plan pauses the org's monitors, a monitor Keenable disabled is turned back on, a create that did not finish is finished. Table `monitors`: one row per monitor, with its Keenable id and webhook secret. The row is written before the create call and its id is the call's idempotency key, so a create whose answer was lost is asked again under the same key and Keenable returns the monitor it already made (keys last 24 hours).
3. **Pages in.** Keenable posts each new page to `POST /webhooks/keenable/<monitor row id>`. The API checks the [Standard Webhooks](https://www.standardwebhooks.com) signature with that monitor's own secret (timestamp within 5 minutes), then stores the page in `monitor_hits`. A page already stored is skipped. Without a public https address (`PUBLIC_API_URL` or `APP_URL`, e.g. locally), monitors are created without a webhook and the API polls their results instead.
4. **Triage.** A minute after a page arrives (and on every pass), the org's new pages, up to 20 and the most important first, go to the org agent as one `triage` run (`POST /agent/runs {org, job: "triage", pages}`). One dispatch per org at a time, so a page never goes to two runs. The agent reads them, drops news and duplicates, and stores open tenders with fit 3 or more, checking buyers the same way a search does and keeping to the profile's country allowlist. For a tender with fit 4 or more it texts the user on WhatsApp (`send_whatsapp`, when the bridge is set).
5. **Cost cap.** Each triage is a full agent run and may text the user, so an org gets at most `MONITOR_RUNS_PER_DAY` (default 3) in 24 hours. Pages over the cap stay `new` and go in the next run once the window allows, most important first.

## In the app
**Settings → monitors** (`app/src/components/Monitors.tsx`, from `GET /v1/monitors`) shows the org's watch: each topic and its state (watching, starting, paused, turning back on, stopping), the agent runs used out of the daily limit, and the last 30 pages found. Pages not yet checked are listed as waiting (or queued, when the daily limit is used up); checked pages are grouped by the agent's run, live while it works (polled, and on the live socket), then with its summary. A triage run in the Agent activity panel links here. The view carries no secrets and no Keenable ids.

The card also lets the org steer it (`PATCH /v1/monitors`, applied at once, not at the next pass):
- **Pause / Resume.** Paused (`orgs.monitors_paused_at`): its monitors are paused at Keenable, the hourly pass leaves them alone, and pages that still arrive wait. Resume: the monitors follow `search-terms.md` again and the waiting pages go to triage.
- **Edit topics.** Up to 3 sentences, written into the front matter of `search-terms.md` with `monitors_by: user`. The search prompt keeps a list marked so; otherwise the agent may change its own topics at a search when the profile changed. Saving no topics removes both, and the next search picks topics again.

## Feature flag
`KEENABLE_MONITORS`, read by the API on every pass. **On by default.** `0` (or `off`, `false`) turns it off. It is also off while `KEENABLE_API_KEY` is unset, so a server without a key behaves as before.

| | On | Off |
|---|---|---|
| `search-terms.md` written, and every hour | monitors follow search-terms.md, new pages go to triage | our active monitors are **paused** (kept, with their secrets) by the next hourly pass |
| `POST /webhooks/keenable/<id>` | signature checked, page stored | signature checked, answered `204`, dropped (an error would make Keenable retry, then disable the monitor) |
| Searches, apply, submit, everything else | unchanged | unchanged |

Back on: the next pass resumes them. A restart runs a pass a minute after start, so the kill switch below takes about a minute. Errors in this loop are logged (`{"monitors": ...}`) and never touch the rest of the API.

## Limits
- Keenable allows 100 active monitors per Keenable account, so about 33 paid orgs at 3 each. Over that, creates fail with `403 monitor_limit_reached` (logged).
- A new monitor does not backfill: it only sees pages crawled after it was created. The first search covers what is already open.
- Keenable does not deliver pages under importance 3 (of 5), so the API does not filter on it.
- Keenable disables a monitor after 3 days of failed deliveries; the next pass turns it back on.
- Nobody has checked yet that Keenable sends tender notices (TED, national portals) and not only news about them. Watch the first days (see step 7 below) before you count on it.

## Production wiring (instructions for the deploying agent)
Production is one VM: the app and the API run in `vite preview` behind the named Cloudflare tunnel at https://crispytenders.app (see `~/tendora/DEPLOY.md` on the VM), and the org agent runs in the `agent` container (`agent/README.md#run-in-the-vm`). Do these in order and stop to ask a human when a step fails.

1. **Get a Keenable API key** with Monitors and credits, from the Keenable console (or `keenable login`). Ask the human for it. Never paste it into chat, a commit or a PR.
2. **Apply the migration** `supabase/migrations/20261204160000_monitors.sql` to the hosted project with the Supabase CLI (`supabase db push`, project linked). Let the human approve it. Run no ad-hoc SQL against production.
3. **API env** (the root `.env` that `vite preview` reads):
   - `KEENABLE_API_KEY=<key>`
   - `APP_URL=https://crispytenders.app` (already set). Webhooks go to the first https one of `PUBLIC_API_URL` and `APP_URL`, so nothing else is needed. If `PUBLIC_API_URL` is set, it must be https and reach the API too.
   - Leave `KEENABLE_MONITORS` unset (on).
4. **Agent env** (`agent.env`): set the same `KEENABLE_API_KEY`. It also lifts the keyless search rate limit ([agent-model-eval.md](agent-model-eval.md)). Rebuild and restart the container, since the `triage` job is new: `docker build -t crispy-tenders-agent agent/`, then the `docker run` from `agent/README.md`.
5. **Restart `vite preview`** and check its log for `{"monitors":"on, webhooks to https://crispytenders.app"}`. `off: no KEENABLE_API_KEY` means step 3 did not reach the process.
6. **Check the route through the tunnel:**
   ```sh
   curl -s -X POST https://crispytenders.app/webhooks/keenable/00000000-0000-0000-0000-000000000000 -d '{}'
   # → {"error":{"code":"not_found","message":"No such monitor.",...}} from our API, not an HTML page
   ```
7. **Watch the first pass** (a minute after the restart, then every hour):
   - Only orgs with a paid plan and a `monitors:` list get monitors. Orgs whose last search ran before this change have no list yet: their next search writes one, and their monitors follow a minute later. The user starts one with Search again on the Tenders page (once a day). To start one for an org now, run a search through the agent (`POST /agent/runs {"org": "<id>", "job": "search"}` on the agent, with `AGENT_API_KEY`).
   - The log shows `{"org":…,"monitor":…,"created":"mon_…","webhook":true}`; the Keenable console lists monitors named `crispy-tenders <org id prefix>: <topic>`.
   - Pages: `{"monitor":…,"hit":"new"}`, then `{"org":…,"triage":N,"agent":202,"run":…}`. `{"org":…,"triage":"waiting","runsToday":3}` means the org hit its daily cap. No deliveries after a day? Check Keenable's deliveries list for the monitor (`GET /v1/monitors/{id}/deliveries`) for the last error.
8. **Kill switch:** set `KEENABLE_MONITORS=0` and restart `vite preview`. Within a minute every monitor is paused and deliveries are dropped. To remove them for good, delete them in the Keenable console (the next pass with the flag on would create them again).

## Local development
The root `.env` usually has a `KEENABLE_API_KEY` for the agent, which turns monitors on in `npm run dev` too: local paid orgs then get real monitors on the shared Keenable account, polled instead of webhooked. Set `KEENABLE_MONITORS=0` in your `.env` unless you are working on this. `node api/check.ts` covers all of it with Keenable and the agent stubbed.
