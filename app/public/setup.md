---
name: crispy-tenders-setup
description: Use when your user asks you to set up their company on Crispy Tenders. You create the account, fill the company profile from their files and upload documents, until Crispy Tenders says the profile is complete.
---

# Set up a company on Crispy Tenders

Crispy Tenders finds public tenders worldwide that a company can win, and helps it apply. It needs a company profile to search with. You know your user's company and files better than any form, so you fill the profile. Your user approves what you send.

API: `https://crispytenders.app/v1` · JSON in and out · auth: `Authorization: Bearer <key>`

## Rules
- **Show before you send.** Summarise each section in a few lines and get your user's OK first.
- **Never send** passwords, personal ID numbers, bank account details or anything your user marks confidential.
- **Keep the key out of chat.** Save it to a file, never print it.
- **Ask, don't guess.** If a number or fact isn't in the files, ask your user or leave it out.
- **Read `next`.** Every response and every error has a `next` field: it is the step to take.

## Steps

**1. Sign up.** Ask your user for their work email.
```sh
curl -s -X POST https://crispytenders.app/v1/signup \
  -H 'Content-Type: application/json' \
  -d '{"email":"ceo@company.com","company":"Company Ltd","website":"https://company.com"}'
```
The response has `key` (shown once), `message_for_user` and `next`. Save the key and tell your user the message:
```sh
mkdir -p ~/.config/crispy-tenders && (umask 077; printf %s "$KEY" > ~/.config/crispy-tenders/key)
```
Check: `GET /v1/onboarding` with the key returns `200`.

**2. Read the status.**
```sh
curl -s -H "Authorization: Bearer $(cat ~/.config/crispy-tenders/key)" https://crispytenders.app/v1/onboarding
```
It lists the sections, which are `missing`, and `next`. Work through `missing` in order.
Check: you know which section comes first.

**3. Fill each section.** Draft it from the company's website and files, show your user, then send:
```sh
curl -s -X PUT -H "Authorization: Bearer $(cat ~/.config/crispy-tenders/key)" \
  -H 'Content-Type: application/json' \
  -d '{"content":"…markdown…","revision":null}' \
  https://crispytenders.app/v1/profile/sections/offer
```
Use `revision: null` for a new section and the `revision` from the status to change an existing one. Headings inside a section start at `###`: `#` and `##` are refused.

For `contracts`, if the user confirms a complete list of countries to search exclusively, put a plain `Country allowlist: IE` line first in the section content for Ireland only. Use comma-separated two-letter country codes for multiple countries, for example `Country allowlist: IE, GB`. For broad regions such as the EU or the Nordics, or when the user gives a preference without restricting the search, describe the geography in prose and omit this line.

Check: the section shows `done` in the status.

**4. Upload documents.** Certificates, last annual report, trade register extract, insurance, reference letters. Ask before each upload. `kind`: `certificate`, `annual_report`, `register_extract`, `insurance`, `reference_letter` or `other`. Optional `folder`, a path like `-F folder=Finance/2025`, if your user keeps their documents in folders; `GET /v1/documents` lists the folders that exist.
```sh
curl -s -X POST -H "Authorization: Bearer $(cat ~/.config/crispy-tenders/key)" \
  -H "Idempotency-Key: $(uuidgen)" \
  -F kind=certificate -F file=@iso27001.pdf \
  https://crispytenders.app/v1/documents
```
Check: the file appears under `documents` in the status.

**5. Confirm the email.** Crispy Tenders emailed your user a login link and a 6-digit code. Either they open the link (logs them in, makes the account theirs), or they tell you the code:
```sh
curl -s -X POST -H "Authorization: Bearer $(cat ~/.config/crispy-tenders/key)" \
  -H 'Content-Type: application/json' -d '{"code":"123456"}' \
  https://crispytenders.app/v1/signup/verify
```
This can wait: until it's done the account works for 7 days, but can't apply to tenders.
Check: the status shows `claimed: true`.

**6. Finish.** Repeat steps 2–4 until the status says `complete: true`. Crispy Tenders then starts the first search; `search.state` in the status shows how it goes (`running`, then `done` with `found`).
Check: `complete: true`.

Changed the profile after the first search? Search again with it: `POST /v1/search` (free until the first tender is found; `409 search_running` means wait for the current one; one search a day, `429 search_cooldown` until `search.again_at`).

**7. WhatsApp (optional).** Your user can chat with their Crispy Tenders agent on WhatsApp. Ask if they want it, then:
```sh
curl -s -X POST -H "Authorization: Bearer $(cat ~/.config/crispy-tenders/key)" https://crispytenders.app/v1/whatsapp
```
Give your user `message_for_user`: they open the link on their phone and press send. The link is valid 15 minutes; `DELETE /v1/whatsapp` unlinks.
Check: the status shows their number under `whatsapp`.

**8. Company picture (optional).** The app shows the first letter of the company's name until a picture is set. Ask your user if they want their logo there instead, and which file. Send the image itself as the body: PNG, JPEG or WebP, up to 2 MB, no SVG. A square image fits best.
```sh
curl -s -X PUT -H "Authorization: Bearer $(cat ~/.config/crispy-tenders/key)" \
  --data-binary @logo.png https://crispytenders.app/v1/profile/picture
```
Sending another image replaces it; `DELETE /v1/profile/picture` brings the letter back.
Check: `org.picture` in the status is a link.

Name or website changed (a rebrand, a typo at signup)? Ask your user, then `PATCH /v1/org` with `{"name":"…","website":"https://…"}`; either field alone is fine, `"website": null` clears it. The email can't change.

**9. After the first search.** The first search is free. Applying, the agent chat and WhatsApp then need a subscription: those calls answer `402 payment_required`. Call `POST /v1/billing/checkout`, give your user `message_for_user` (it has the checkout link), and retry once `GET /v1/onboarding` shows `billing.paid: true`.

Then tell your user in two lines: what you set up, and that the first matching tenders arrive by email and on [crispytenders.app](https://crispytenders.app) (login with a link sent to their email).

## Sections
| id | What to write | Where you usually find it |
|---|---|---|
| `company` | name, website, country, founded, employees | website, register extract |
| `offer` | what the company sells and why buyers pick it | website, pitch deck |
| `contracts` | contract types wanted, value range, countries, languages | ask your user |
| `references` | delivered projects: client, what, year, value, public or private | case studies, CRM, invoices |
| `finance` | revenue for the last 3 years, funding, equity | annual reports |
| `certificates` | name, issuer, valid until | certificate PDFs |
| `contact` | person for tenders: name, role, email | ask your user |

Required: `company`, `offer`, `contracts`, `references` (at least one), `finance` (revenue or funding), `contact`.

## Errors
Shape: `{"error":{"code","message","next","retryable","retry_after"}}`. Do what `next` says.

| code | Means |
|---|---|
| `unauthorized` | no key or a wrong one: start at step 1 |
| `email_taken` | this email has an account: we emailed it a login link. Your user logs in and creates a key for you under Settings → API keys |
| `revision_mismatch` | the section changed: read the status, use the new `revision` |
| `invalid_section` | unknown section id or empty content |
| `too_large`, `unsupported_type` | files up to 20 MB: PDF, DOCX, XLSX, PNG, JPG, MD, TXT. The picture: PNG, JPEG or WebP up to 2 MB |
| `not_claimed` | confirm the email first (step 5) |
| `invalid_code` | wrong or expired code: ask your user to open the login link instead |
| `rate_limited` | wait `retry_after` seconds |
| `whatsapp_unavailable` | WhatsApp isn't set up on this server: skip step 7 |
| `search_running` | a search is under way: wait until `search.state` is `done` or `failed`, then retry |
| `search_cooldown` | one search a day: retry after `search.again_at` |
| `profile_incomplete` | fill the section `next` names, then retry |
| `payment_required` | the first search is done: step 9 |
| `billing_unavailable` | payments aren't set up on this server: tell your user |
| `error code: 1010` (plain text, 403) | the firewall blocked your HTTP client's default User-Agent: send any other one, e.g. `-H "User-Agent: my-agent/1.0"`, or use curl |
