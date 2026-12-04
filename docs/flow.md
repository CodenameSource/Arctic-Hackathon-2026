# Flow

Three parts. The API covers all of them, so any agent can do what a human can.

1. **Onboarding**: the customer's own agent sets up the company profile.
2. **Search and requirements**: our cloud agent finds tenders and works out what each one takes.
3. **Apply and track**: our agent drafts the application, the user approves it, and our agent submits it with the user in the loop; applied tenders become open deals on a Kanban board.

## 1. Onboarding (agent-first)

**Entry**
- A link made for AI agents. Found on our website or shared by someone.
- The CEO pastes it into their own agent (local or coding agent). That agent already has the company's data and documents.
- The page behind the link tells the agent how to set up the company on our platform.

**What the agent fills in**
- Company name and website
- Value propositions
- Types of contracts wanted
- Use cases already delivered (references)
- Funding raised, capital available
- Anything else that decides eligibility for tenders and RFPs, plus supporting documents

The agent runs in the background and keeps the CEO in the loop.

**Interface**
- API that guides the agent step by step: what to fill next.
- Status endpoint: onboarding progress and what is still missing.

**Authentication**
- Agents: the agent creates an API key, registers a user with an email address, and keeps the key for later calls.
- Humans: email magic link. On the start screen, **Log in** and **Log in with email** move keyboard focus to **Work email**.

## 2. Search and requirements (platform)

- The platform shows the company profile and the search terms derived from it.
- Every organisation gets its own agent, running in the cloud on an agent SDK/harness, with access to Keenable.

**Search**: watches tender markets and sources worldwide: EU (TED), Germany, France (BOAMP, PLACE), Switzerland, United Kingdom, United States, Canada and the Nordics. Lists the tenders the organisation should apply to, each with deadline, fit and status. The first search runs when the profile is complete. The app shows what the agent is doing (searching, done, failed, not connected) from the run itself.

When a profile has a valid [country allowlist](onboarding.md#endpoints), each search reads it at the start and checks the buyer country before creating or updating a tender. An Ireland-only list accepts `country: IE` in the `eu` market and rejects `country: GB` (including the legacy alias `UK`). The `market` field groups tenders for display. A missing or unrecognized country, including `EU` for EU institutions, leaves the result eligible for review. Legacy prose, broad regions, and empty or invalid allowlists leave search unrestricted by country.

**Alerts**: new matches and deadlines go to WhatsApp, so the CEO can decide from the phone. Deep work happens on the platform.

**Requirements**, per tender:
- lists every requirement
- marks each one as already met, or rates how hard and how likely it is to get
- a button on each missing one: we help get it (certificate, document)
- **Upload** on a requirement a document proves (the agent marks it `doc: true`; older tenders go by the requirement's name, such as a certificate, insurance or register extract): the file goes to Documents and the requirement turns met at once, with a note naming the file and its path in `file`. No agent run, so it works without a plan.
- **Fill it for me** and other drafting actions save a Markdown file in the tender's `drafts/` folder and record its relative path in the requirement's `draft` field in `tender.md`. **Review draft** opens the saved file from the row, including before Apply. Existing draft references in a requirement note also work if they identify one saved file in the same tender.
- Review each `[CONFIRM]` item against company records before using the draft. Drafting and viewing leave eligibility open. If a draft can't be saved or is missing, the original action is available to retry.

Tender details show the company fit rating and, when supported by documented buyer awards, a win estimate with its basis. **This tender** opens the buyer's award history when available. With no documented awards, the detail and submitted deal card show why an estimate is unavailable. Older files with a percentage alone still load and show their fit rating.

## 3. Apply and track

Our agent prepares and, once the user approved, submits on the buyer's portal with the user in the loop.

1. **Apply** (button, or the CEO's agent: `POST /v1/tenders/{id}/apply`): the deal starts (`deal.json`, stage preparing) and the org agent drafts in the background: `application.md` (how the buyer takes bids, every document needed, the steps) and the drafts in `drafts/`.
2. **Review**: a **Next step** bar on the application page says the one thing to do now, with its button: review the next draft, provide the next document, approve the application. The user reads each draft, asks the agent for changes (a chat turn) or approves it.
   - Documents only the company can provide indicate whether the bid needs them now or the buyer asks for them later (`needed` in `application.md`). **Upload the file** gives the agent a file to send from `documents/`. **I'll send it myself** keeps a required document in the guided submission flow. Both choices are recorded by document name in `deal.json` under `provided` and can be undone.
3. **Submit**: once every draft is approved (`approved_at`), the page shows how and where to submit.
   - **The agent submits** (portal bids, `POST /v1/tenders/{id}/submit`). Each draft must exist at its approved storage revision, and each required company document must have an available upload. Unavailable on-request documents can wait. For older approvals recorded with only a date, review the draft again to use agent submission. The application page shows missing documents and drafts that need review. The server checks readiness before starting a run, and the runner checks again before execution, around file uploads and before the final click. The user provides the portal login and any 2FA codes through the app and must answer yes to the final "submit now?" question. The agent writes `submission.md` with the outcome and receipt if available. A successful outcome moves the deal to Submitted.
   - **Guided, by hand** (fallback: email or post bids, the user prefers it, or the agent's run stopped or failed): the user submits on the portal (or by email) following the steps and confirms with the receipt reference: stage submitted.

- Every applied tender is an open deal: a card on a Kanban board showing
  - status and progress
  - deadline
  - submitted deals show a win estimate with its award basis when supported, or explain why it is unavailable
  - contract value
- Lost deals stay visible.

## Settings
- The first search is free. After it, **Apply**, **Ask agent** and WhatsApp open the plan dialog; **Continue to checkout** opens CREEM's hosted checkout.
- Back from CREEM, the app shows **Activating** until the verified webhook has set the org's plan, then returns to where you were (the Apply dialog keeps what you typed).
- Settings → Plan shows the org's status. Agents get `402 payment_required` and `POST /v1/billing/checkout`. See [CREEM test mode](architecture.md#creem-test-mode).
- WhatsApp number for alerts

## Open
- [ ] MCP in addition to the API?
- [x] Where our agents can apply on the customer's behalf: on buyer portals, once the user approved, with the user giving the login live and confirming the final submit. Email and post bids stay guided, by hand
- [ ] Kanban columns

### Who to reach

The bottom of each tender shows sourced people, their organizations, relevant past projects, and verified public engagement opportunities. On a paid plan, first opening a tender starts research if there is no live result yet. Hover over a name or open it with a click, tap, or Enter to see the person's role, evidence, and published contact routes. Shared office lines are labeled separately from direct contacts. Hover over **This tender**, or open it with a click, tap, or Enter, to see the contracting authority, award decision-maker, and review body. Tender questions go through the published bidder channel.

Use **Plan approach** for a possible teaming partner or **See event plan** for a public speaker. A teaming plan lets you copy an intro, record that you sent it, and pause or resume tracking. The plan shows a suggested check-in date after the user records the intro. The app does not send messages or register users for events. The shortlist explains which capability or reference to confirm with each partner.
