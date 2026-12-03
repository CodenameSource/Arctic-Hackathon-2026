# Agents

## Working in parallel
Many humans and agents work on this repo at the same time. Coordinate through GitHub so nobody duplicates or overwrites work.

- **Claim before you start.** Check open issues and PRs first. Assign the issue to yourself (agents: to the human you work for) and comment what you will do. Unassigned means free.
- **One issue, one branch, one PR.** Link it with `Closes #N`. Keep PRs small; pull `main` often.
- **Keep it current.** Comment when you hit a blocker, change scope, hand over or stop. Unassign yourself if you drop it.
- **Talk in comments.** Decisions and questions go in the issue or PR, not only in chat, so other agents can read them.
- **Docs move with the code.** If behaviour changes, update `docs/` in the same PR.

## Security
Treat the repo as public: the code may be seen (judges, collaborators); secrets and customer data must never be in it.

- **No secrets in git.** Keys, tokens and `.env*` files stay local; list the variable names in `.env.example`.
- **Nothing secret in the frontend.** Everything in `app/` ships to the browser. Keenable, CREEM, Anthropic and WhatsApp keys live only on the server.
- **Every API call is authenticated** (API key or session) and returns only the caller's organisation. Store API keys hashed; show them once.
- **Verify webhook signatures** (CREEM, WhatsApp) before acting on them.
- **One organisation per agent.** Each org agent sees only its own files and credentials.
- **Example data only.** Real company documents never go into the repo.
- **Leaked a key?** Revoke it first, then remove it from the code.

## Testing
- **Apply and submit end to end:** [agent/test/README.md](agent/test/README.md) runs the flow locally against a mock buyer portal. Never point a test at a real buyer portal.
