# Storage

How we store data, how to read and write files through our API, and how to change the database schema.

## Concepts
- **One Supabase project.** Auth for logins, Postgres for the few things we look up, Storage for files.
- **Content lives in files, the database points at them.** A company's profile, its documents and its tenders are files in its own folder. Tables hold ids, ownership and paths.
- **Each org has its own folder**, named after its id, in the private `org-files` bucket. The API maps every request to the caller's org and never lets a path leave that folder.
- **Everything goes through our API.** The browser, the CEO's agent and our org agents use the same endpoints; none of them talks to Supabase directly, so access rules live in one place.

## Org folder
Paths in the API are relative to the org's folder:

```
profile.md                         company profile
search-terms.md                    markets and search terms the org agent derived from the profile
picture/<random>.<png|jpg|webp>    the company's picture in the app (PUT /v1/profile/picture, orgs.picture points at it)
buyers/<slug>.md                   one buyer's past contract awards, the basis of its tenders' chance
documents/<id>/<filename>          deal room: company documents; the folder the user files one in is on its row, not in the path
tenders/<id>/tender.md             tender details, requirements, stage
tenders/<id>/source/<filename>     notice and tender documents we fetched
tenders/<id>/drafts/<filename>     cover letter, filled forms, the pack we submit
tenders/<id>/application.md        how and where to submit, the documents the bid needs and their state (org agent)
tenders/<id>/deal.json             stage, approvals, submission (app and API, never the org agent)
```

## Login
Every call carries `Authorization: Bearer <token>`. The API turns the token into an org:

| Caller | Token |
|---|---|
| Human in the browser | Supabase access token, after logging in with a magic link |
| CEO's agent | `tnd_…` key returned once by `POST /v1/signup` ([onboarding.md](onboarding.md)) |
| Org agent | internal key, plus `X-Org-Id` |

The CEO can log in later in the browser with a magic link to the signup email and lands in the same org.

## File API
| Call | Does |
|---|---|
| `GET /v1/files?prefix=tenders/` | `{files: [{path, size, updated}]}` under a folder, recursively |
| `GET /v1/files/{path}` | text files (`.md`, `.txt`, `.json`): the content. Other files: `302` to a signed URL valid 10 minutes |
| `PUT /v1/files/{path}` | create or replace a file; the body is the file. Up to 20 MB |
| `DELETE /v1/files/{path}` | delete a file; `204`, or `404` if it wasn't there |
| `POST /v1/tenders {title}` | `201 {id, path}`: a tender row and `tenders/<id>/tender.md` starting with `# <title>` |

```sh
curl -H "Authorization: Bearer $KEY" "$API/v1/files?prefix=documents/"
curl -H "Authorization: Bearer $KEY" "$API/v1/files/profile.md"
curl -X PUT -H "Authorization: Bearer $KEY" --data-binary @notes.md "$API/v1/files/tenders/$ID/notes.md"
```

Rules:
- Paths are relative: no `..`, `.` or empty segments, no dot files. Extensions are allow-listed: `.md .txt .json .pdf .png .jpg .jpeg .webp .docx .xlsx`.
- Writes replace the whole file; the last write wins. Keep files small and separate (one per tender) so two writers rarely collide.
- Large files never stream through the API on the way out: clients download from the signed URL.
- `documents/` is written only by `POST /v1/documents` ([onboarding.md](onboarding.md)), because a document needs a row and a kind; `PUT` there returns `409`. Deleting a document's file deletes its row too. Folders, names and kinds change with `PATCH /v1/documents/{id}` and `/v1/documents/folders`, which never move the file.
- `picture/` is written only by `PUT /v1/profile/picture`, which checks the image and moves `orgs.picture`; `PUT` or `DELETE` there returns `409`.
- Org agents set `TENDORA_API_URL` to the API's `/v1` base and send the internal key with `X-Org-Id: <org id>`.

### Buyer-form working copy

The Chemnitz form for TED 800874-2026 stores bidder working-copy answers separately at `tenders/<id>/official-form-working-copy.json`. This file does not drive eligibility, approvals, generated application drafts or submission. Only an authenticated workspace owner session can read and explicitly save it via `GET|PUT /v1/tenders/{id}/official-form-draft`; generic file API access is blocked for this reserved path. GET never creates a file. PUT accepts `{answers, revision}`; use the revision from GET (or null for a new copy). A stale revision gets HTTP 412; applications past preparation get HTTP 409 on save. A successful response returns the updated revision. An exclusion review value is an internal marker only, not a declaration or attestation.

The revision check and write share the server's existing per-process queue; deploying more than one API writer would require a storage-level compare-and-swap before enabling edits. Standard single-instance deployment is assumed. The user-facing review is not an export or a replacement for the buyer's official form.


## Migrations
Every schema change is a SQL file in `supabase/migrations/`, reviewed in a PR like code.

**Once per machine**
```sh
brew install supabase/tap/supabase
supabase login
supabase link --project-ref sdcnmvcgnddvtevkaxpt   # asks for the database password
```

**Change the schema**
```sh
git pull                                 # get everyone's migrations first
supabase migration new add_tender_stage  # creates supabase/migrations/<timestamp>_add_tender_stage.sql
# write the SQL, open a PR
supabase db push --remote --dry-run      # shows what would run against the hosted project
```
After the PR merges, its author runs `supabase db push --remote` from an up-to-date `main`.

**Rules**
- Never edit a migration that has been pushed. Write a new one.
- No schema changes in the dashboard. They're invisible to everyone else and the next push won't know about them.
- Add tables and columns only when a feature needs them. Prefer adding over renaming or dropping: someone else's code may still read the old name.
- Every new table gets row level security turned on with no policies, so only the API (secret key) can reach it.
- If `db push` refuses because your file is older than one already pushed, run `supabase migration new` again and move your SQL into the new file.

## Configuration
| Variable | Used by | Notes |
|---|---|---|
| `SUPABASE_URL` | API, browser | |
| `SUPABASE_PUBLISHABLE_KEY` | browser | login only |
| `SUPABASE_SECRET_KEY` | API | never in the browser or the repo |
| `INTERNAL_API_KEY` | API, org agent runner | |
### Tender people and outreach

- `tenders/<id>/buyer-map.json` holds the most recent sourced authority, award role, formal questions channel, people, projects and partner leads. A paid research run reuses the org agent's existing Keenable search and fetch MCP tools and validates structured output before replacing this file. A failed refresh leaves the previous map available. The app displays only maps with `origin: "keenable"`. First viewing a tender on a paid plan starts research if no live map is stored.
- Refreshes revisit the previous buyer-side sources. A result with no named buyer contact triggers a focused buyer research pass. If that pass finds no named contacts, the refresh keeps any previously sourced buyer contacts while updating the supplier leads.
- For named profiles that still lack an image, the research job searches for public professional portraits separately. It stores a direct image URL and the credited source page when it finds a match.
- The shortlist shows `sharedPartnerCheck` once above the leads. Each lead has its own `checks` list. The API reads older maps that contain a single `verify` field.
- Optional `tenders/<id>/portraits.json` holds verified portrait crops with a credited source, the person's ID, name and organization, and normalized crop coordinates. Images are stored under that tender's `portraits/` folder. The API signs matching images for the app. A research refresh leaves the portrait files available.
- `tenders/<id>/outreach.json` holds the org's user-recorded tracking state by person ID. The API serializes updates to the file. The research job has no write access to this file.
- `GET /v1/tenders/{id}/buyer-map` loads the map, portraits and outreach. `POST /v1/tenders/{id}/buyer-map/research` starts or returns the active research run. With `?if_missing=1`, it returns `{run: null}` when a live map already exists. The UI follows runs via `GET /v1/agent/runs/{id}`.
- `POST /v1/tenders/{id}/buyer-map/outreach` accepts `{personId, action}` for a teaming plan, with `start`, `sent`, `pause` or `resume`. Recording an intro is a state change only.
