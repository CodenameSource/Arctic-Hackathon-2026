# Flow

Three parts. The API covers all of them, so any agent can do what a human can.

1. **Onboarding**: the customer's own agent sets up the company profile.
2. **Search and requirements**: our cloud agent finds tenders and works out what it takes to win them.
3. **Apply and track**: applications move across a Kanban board.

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
- API, possibly also MCP, that guides the agent step by step: what to fill next.
- Status endpoint: onboarding progress and what is still missing.

**Authentication**
- Agents: the agent creates an API key, registers a user with an email address, and keeps the key for later calls.
- Humans: email magic link.

## 2. Search and requirements (platform)

- The profile and the derived search terms are visible in the hosted platform.
- Every organisation gets its own agent, running in the cloud on an agent SDK/harness, with access to Keenable.

**Search**: finds tenders and RFPs worldwide that the organisation should apply to.

**Requirements**, per tender:
- lists every requirement
- rates how easy or hard each one is to meet or obtain
- helps apply and get missing certificates

## 3. Apply and track

Every application is a card on a Kanban board showing:
- status and progress
- deadline
- likelihood of winning
- contract value

## Open
- [ ] MCP in addition to the API?
- [ ] Kanban columns
