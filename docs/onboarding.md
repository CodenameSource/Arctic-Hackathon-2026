# Onboarding

The CEO's own agent sets the company up. The agent follows [`app/public/setup.md`](../app/public/setup.md), served at `/setup.md`. This file is the contract behind it.

Learned from our other products: instant key on signup and errors that say what to do next (Mobilebox), sections merged by id with a revision check and a status that names the next call (FifteenA).

## Flow
| Step | Agent | Human |
|---|---|---|
| 1 | `POST /v1/signup` → key at once, account unclaimed for 7 days | gives the email |
| 2–4 | `GET /v1/onboarding` → fills `missing` sections, uploads documents | approves each section |
| 5 | asks the user to open the login link in the email | opens it: logged in, account claimed |
| 6 | status `complete: true` → API starts the first search (#8) | logs in later with a magic link |

Three human touches. Nothing waits on email: the link can be opened any time within 7 days (a new one: log in at the app).

## Endpoints
| Call | Returns |
|---|---|
| `POST /v1/signup {email, company, website}` | `201 {key, claimed: false, expires_at, message_for_user, next}`; known email: `409 email_taken`, login link sent |
| `POST /v1/signup/verify {code}` + bearer | `200 {claimed: true, next}`; without bearer `{email, code}`: `201 {key}`, older keys revoked. |
| `GET /v1/onboarding` | see Status |
| `PUT /v1/profile/sections/{id} {content, revision}` | `200 {id, revision, next}`; stale `revision`: `409 revision_mismatch` |
| `PATCH /v1/org {name?, website?}` | `200 {org, next}`: renames the company or changes its website (`null` clears it), same rules as signup. The email stays: it is the login |
| `PUT /v1/profile/picture` body: the image | `200 {picture}`: the company's picture in the app, PNG, JPEG or WebP up to 2 MB (`415 unsupported_type`, `413 too_large`). Replaces the last one |
| `DELETE /v1/profile/picture` | `204`; the app shows the name's first letter again |
| `POST /v1/documents` multipart `file`, `kind`, optional `folder` + `Idempotency-Key` | `201 {id, path, kind, folder}`; same key again: `200`, same document. `folder` is a path like `Finance/2025`, created if new; none: the top |
| `GET /v1/documents?q=&folder=` | `200 {folders, documents: [{id, name, kind, folder, size, path, created_at}]}`. Without `q`: the documents in `folder` (all without it). With `q`: every word matches the name, kind or folder; `folder` narrows the search to it and its subfolders |
| `GET /v1/documents/{id}` | `200` the document plus `url`, a download link valid 10 minutes |
| `PATCH /v1/documents/{id} {name?, folder?, kind?}` | `200` the document. `name` keeps its extension; the file itself stays at `path` |
| `DELETE /v1/documents/{id}` | `204`: the file and its row |
| `POST /v1/documents/folders {path}` | `201 {folder, folders}`: an empty folder, and the folders above it |
| `PATCH /v1/documents/folders {from, to}` | `200 {folders}`: renames or moves a folder with its subfolders and documents. `409 folder_exists`, `404` for an unknown `from` |
| `DELETE /v1/documents/folders?path=` | `204`: empty folders only, else `409 folder_not_empty` |
| `POST /v1/whatsapp` | `201 {link, expires_at, whatsapp, message_for_user, next}`: a `wa.me` link with a one-time code, valid 15 minutes |
| `DELETE /v1/whatsapp` | `200 {whatsapp: null}` |
| `POST /v1/search` | `202 {search, next}`: searches again with the current profile, e.g. after a section changed. `409 search_running` while a search is starting or running, `429 search_cooldown` (with `retry_after`) until a day after the last finished search started, `409 profile_incomplete`, `402 payment_required` once the org has a tender and no plan, `503 agent_offline` |
| `POST /v1/billing/checkout` | `201 {checkout_url, message_for_user, next}`: CREEM checkout for the plan. After the first search, Apply, the agent chat and WhatsApp answer `402 payment_required` until it is paid ([architecture.md](architecture.md#creem-test-mode)) |

**WhatsApp:** the phone that sends `link <code>` to our number is linked to the org (`orgs.whatsapp`), so nobody can claim a number they don't hold. One phone, one org: a new link moves it. The status shows `whatsapp`. The bridge asks `POST /internal/whatsapp {phone, text}` with `INTERNAL_API_KEY` → `{org, name, linked}`, or `404 not_linked`.

**Picture:** optional. The file goes to the org folder under `picture/` with a new name each time, and `orgs.picture` points at it. The status carries `org.picture`: a signed link valid a day, the same one until it is changed, or `null`, and then the app shows the first letter of the name. The org agent sets it with `set_profile_picture` from a public image URL, when the user asks.

**Documents:** the app's Documents tab uploads, arranges and searches them with the calls above. A folder lives on the document's row (`documents.folder`) and in the org's folder list (`orgs.document_folders`, which keeps empty folders); the file stays at `documents/<id>/<filename>` whatever its folder, so moving or renaming never breaks a deal or the agent's links to it.

Sections are written into the org's `profile.md` as `## <id>` blocks (headings inside start at `###`; resending identical content is a no-op); documents follow [storage.md](storage.md).

The first nonblank line of `## contracts` can hold an optional `Country allowlist: IE, GB` when the user confirms an exclusive list of buyer countries. Use comma-separated ISO alpha-2 codes. Omit the line to use the geography in the section as search guidance. Existing profiles need no migration or changes to onboarding status.

## Status
```json
{
  "complete": false,
  "claimed": false,
  "progress": { "done": 3, "required": 6 },
  "sections": [
    { "id": "company", "status": "done", "revision": "a1b2c3d4e5f6a7b8", "chars": 412 },
    { "id": "references", "status": "missing", "why": "Buyers ask for at least one delivered project" }
  ],
  "documents": [{ "id": "doc_1", "kind": "certificate", "name": "iso27001.pdf" }],
  "next": { "call": "PUT /v1/profile/sections/references", "say": "Add at least one delivered project: client, what, year, value." },
  "search": null
}
```
Status is computed from `profile.md` and the documents table: no separate state. A section is `partial` when it is under 20 characters, or when `references` has no year, `finance` no amount, or `contact` no email.
`revision`: first 16 hex characters of SHA-256 over the section content.
`complete` = every required section `done` (required list in `setup.md`).

`search`: the org's latest search on the org agent, `null` until `complete`. The first starts on its own; `POST /v1/search` starts another. The API keeps the run id (`orgs.search_run`) and asks the agent for its state on each read:

| `state` | Means |
|---|---|
| `offline` | no agent connected (`AGENT_API_URL` unset): the search starts once one is |
| `starting` | handing it to the agent (up to ~1 minute); a handover that never finished starts over after 3 minutes |
| `running` | the agent is searching; `run`, `started_at` |
| `done` | `found`: tenders written by the run, `ended_at`; `again_at` until a day after `started_at`: the next `POST /v1/search` (one a day; a failed search can be retried at once) |
| `failed` | `error`: the agent refused it or the run failed |
| `unreachable` | a run exists but the agent doesn't answer right now |

If the agent restarts and loses the run before any tender exists, the next read starts the search again.

## Keys
- `tnd_` + 32 random bytes, base64url. Store SHA-256 and the first 12 characters for display; show the key once.
- One org per key. Revoke in Settings; a revoked key returns `401 unauthorized`.
- Unclaimed accounts: profile and documents only, no applications; deleted after 7 days.

## Errors
Every error: `{"error":{"code","message","next","retryable","retry_after"}}`. A `401` without a key points `next` at `/setup.md`. Codes are listed in `setup.md`.

## Limits
**Email:** Supabase Auth sends it through custom SMTP (Gmail, sender "Crispy Tenders", 20 an hour) and checks the codes: one email with a login link and a 6-digit code, valid 1 hour, single use. Opening the link or sending the code claims the account. Template and SMTP: Supabase dashboard → Authentication → Emails.

Signup: 5 per hour per IP. Uploads: 20 MB, allow-listed types.

## Not now
MCP (later: same handlers, OAuth with PKCE), saved logins, webhooks, multi-org keys.
