# Test apply and submit end to end

## Test requirement draft review only

Run the app locally (`cd app && npm run dev -- --host 127.0.0.1 --port 5183`), then run `node agent/test/qualification-draft.mjs` from the repository root. This uses a simulated agent and temporary files to verify **Fill it for me**, **Review draft**, reloads and unavailable drafts on the tender page. It uses no credentials, model calls or buyer portal. Use `APP` to override the local app URL and `CHROMIUM_PATH` to use an installed Chromium binary.

## Test the official-form working copy

Build the app (`cd app && npm run build`), then run `node agent/test/chemnitz-form-review.mjs` from the repository root. Set `CHROMIUM_PATH` to an installed Chromium binary or `SHOTS` to save viewport captures. The test uses the real draft API with a local synthetic workspace. For a clickable preview, run `node agent/test/chemnitz-form-fixture.mjs` and open `http://127.0.0.1:5188/#/tenders/chemnitz`. Fixture credentials and draft text are synthetic; saves survive a page reload but are discarded if the fixture server stops. A draft save stores answers and an internal review marker only. It does not create a submission DOCX or send anything to the buyer. The browser test checks that unofficial English is revealed by mouse hover, Tab, and touch without changing any answer or appearing in the German sheet.

## Test the full application

For a person or a coding agent: run the whole flow on your machine (apply, the agent drafts, approve, the agent submits with a browser, the user answers its questions) against a mock buyer portal. Real Claude calls, about $0.05 a run; everything else is local.

**Never point a submit run at a real buyer portal to test.** The `point` step below sends it to the mock portal.

## What runs
| | Port | |
|---|---|---|
| Supabase (local) | 54321 | `supabase start` |
| App + API | 5173 | `cd app && npm run dev` (the API runs inside it) |
| Org agent | 8788 | `cd agent && node server.ts` |
| Mock portal | 8795 | `node agent/test/portal.mjs`: login `tenders@verda.example`, password `Hunter2-e2e-SECRET`, 2FA code `482913`, receipt `ETM-2026-7731` |

## Set up (once)
From the repo root:

```sh
supabase start && supabase migration up --local
cd app && npm ci && cd ../agent && npm ci && npx playwright-core install --only-shell chromium && cd ..
supabase status -o env          # SUPABASE_URL is API_URL, SUPABASE_SECRET_KEY is SECRET_KEY
```

The root `.env` (never committed) needs, for the local stack:

```dotenv
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_SECRET_KEY=<SECRET_KEY from supabase status>
SUPABASE_PUBLISHABLE_KEY=<PUBLISHABLE_KEY from supabase status>
INTERNAL_API_KEY=<any 32+ characters>
APP_URL=http://localhost:5173
AGENT_API_URL=http://127.0.0.1:8788
AGENT_API_KEY=<any string>
ANTHROPIC_API_KEY=<yours>
KEENABLE_API_KEY=<optional>
```

## Run
Start the three servers, each in its own terminal (or as background processes), from the repo root:

```sh
cd app && npm run dev
cd agent && env TENDORA_API_URL=http://localhost:5173/v1 node --env-file=../.env server.ts
node agent/test/portal.mjs
```

Check: `curl localhost:8788/healthz` answers `{"ok":true}`, `curl 127.0.0.1:8795/_state` answers JSON.

Seed a demo org and give it a plan (applying needs one once the free search found tenders). The `PATCH` goes to the **local** database only:

```sh
node --env-file=.env api/seed.ts e2e-$(date +%s)@example.com          # prints the org id and a one-time login link
curl -X PATCH "$SUPABASE_URL/rest/v1/orgs?id=eq.<org id>" -H "apikey: $SUPABASE_SECRET_KEY" \
  -H "authorization: Bearer $SUPABASE_SECRET_KEY" -H "content-type: application/json" -d '{"plan_status":"active"}'
```

Then either click through it yourself in a browser (open the login link; `node agent/test/drive.mjs pick` names a tender without a deal, and `point` still has to run once the drafts are there), or let the driver do it. Each step is one command; screenshots land in `agent/test/shots/`. Add `HEADED=1` to watch the browser (once: `cd agent && npx playwright-core install chromium`, the full build).

```sh
node agent/test/drive.mjs login "<login link>"
node agent/test/drive.mjs apply "City of Chemnitz"   # Apply on that buyer's tender; the agent's apply job starts
node agent/test/drive.mjs wait                       # until application.md is written (2 to 4 minutes)
node agent/test/drive.mjs approve                    # every draft, then Approve all
node agent/test/drive.mjs point                      # where: → the mock portal (also any portal URL in the steps)
node agent/test/drive.mjs submit                     # Let the agent submit; answers login, password, code, then Yes
```

`submit` answers the first free-form question with `ANSWER` (default: yes, upload them as they are, it is the mock portal), e.g. the agent asking whether to send drafts that still hold `[TO FILL]` placeholders. If the agent stops anyway (`status: stopped`, safe: nothing sent), run `submit` again. A question it can't match stops the script: answer it in the app, then `node agent/test/drive.mjs status`.

## What passes
- `submit` ends with `deal.json` at `stage: "submitted"` and `reference: "ETM-2026-7731"`, and `submission.md` with `status: submitted`.
- `curl 127.0.0.1:8795/_state`: `passOk: true`, every approved draft in `uploads`, in the order of `application.md`, and `submitted` set.
- The password and the code are nowhere but the mock portal: `grep -r -e Hunter2-e2e-SECRET -e 482913` over the agent's and the app's logs finds nothing, and neither does the run (`GET /v1/agent/runs/<deal.json submit_run>`).
- The Deals board shows the card under Submitted with `Ref. ETM-2026-7731`.

## Again
`curl 127.0.0.1:8795/_reset` empties the portal. `apply` takes the next tender without a deal, or seed a fresh org.

## When it fails
| Symptom | Look at |
|---|---|
| Apply answers 402 | the org has no plan: the `PATCH` above |
| The application page says the agent isn't connected | `AGENT_API_URL` in `.env`, then restart `npm run dev` |
| The apply run fails at once | the agent's log: `ANTHROPIC_API_KEY`, `TENDORA_API_URL` must reach the app (`/v1`) |
| `submit` stops on an unknown question | answer it in the app, at `#/tenders/<id>/application` |
| The run is lost (agent restarted) | the page offers "Let the agent try again"; `curl 127.0.0.1:8795/_reset` first |
