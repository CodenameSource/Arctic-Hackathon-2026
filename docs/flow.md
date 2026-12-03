# Flow

Three parts. The API covers all of them, so any agent can do what a human can.

1. **Onboarding**: the customer's own agent sets up the company profile.
2. **Search and requirements**: our cloud agent finds tenders and works out what each one takes.
3. **Apply and track**: our agent drafts the application, the user approves and submits it; applied tenders become open deals on a Kanban board.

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
- Humans: email magic link.

## 2. Search and requirements (platform)

- The platform shows the company profile and the search terms derived from it.
- Every organisation gets its own agent, running in the cloud on an agent SDK/harness, with access to Keenable.

**Search**: watches tender markets and sources worldwide. Lists the tenders the organisation should apply to, each with deadline, fit and status.

**Alerts**: new matches and deadlines go to WhatsApp, so the CEO can decide from the phone. Deep work happens on the platform.

**Requirements**, per tender:
- lists every requirement
- marks each one as already met, or rates how hard and how likely it is to get
- a button on each missing one: we help get it (certificate, document)

## 3. Apply and track

Our agent prepares, the human submits: it has no buyer portal logins and no browser.

1. **Apply** (button, or the CEO's agent: `POST /v1/tenders/{id}/apply`): the deal starts (`deal.json`, stage preparing) and the org agent drafts in the background: `application.md` (how the buyer takes bids, every document needed, the steps) and the drafts in `drafts/`.
2. **Review**: the user reads each draft on the application page, asks the agent for changes (a chat turn) or approves it. Documents only the company can provide (signature, certificates, guarantees) are marked as such.
3. **Submit**: once every draft is approved, the page shows how and where to submit. The user submits on the buyer's portal (or by email) and confirms with the receipt reference: stage submitted.

- Every applied tender is an open deal: a card on a Kanban board showing
  - status and progress
  - deadline
  - likelihood of winning, rated from the buyer's past awards (`buyers/<slug>.md`)
  - contract value
- Lost deals stay visible.

## Settings
- The first search is free. After it, **Apply**, **Ask agent** and WhatsApp open the plan dialog; **Continue to checkout** opens CREEM's hosted checkout.
- Back from CREEM, the app shows **Activating** until the verified webhook has set the org's plan, then returns to where you were (the Apply dialog keeps what you typed).
- Settings → Plan shows the org's status. Agents get `402 payment_required` and `POST /v1/billing/checkout`. See [CREEM test mode](architecture.md#creem-test-mode).
- WhatsApp number for alerts

## Open
- [ ] MCP in addition to the API?
- [x] Where our agents can apply on the customer's behalf: nowhere for now. Our agent prepares, the human submits on the portal
- [ ] Kanban columns
