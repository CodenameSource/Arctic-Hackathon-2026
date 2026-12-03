# Arctic Express design skills

This pack is optional. You can read the workflow in Doop Guides or copy the Codex skill folders you want to use. Fetch this branch from your normal Tendora checkout and extract the pack to a temporary folder.

```sh
git fetch origin workflow/tendora-design-skills
bundle_dir=$(mktemp -d)
git archive FETCH_HEAD workflow/design-skills | tar -xf - -C "$bundle_dir"
printf '%s\n' "$bundle_dir/workflow/design-skills"
```

Open the printed folder and follow **Set up your device** below to install the skills you want. Keep reading the current GitHub issue and Doop frame as you work.

Each folder contains a portable Codex `SKILL.md`. Add the folders you need to your Codex skills directory. Check for an existing skill with the same name before copying a folder over it.

| Skill | Use it for |
| --- | --- |
| `ux-design-first` | Agree on the demo flow and its scope before implementation when a design-first review is useful. |
| `interface-design` | Design the working interface and its important states. |
| `ui-designer` | Build and verify editable mockups in the team's Doop workspace. |
| `ux-audit` | Walk the workflow and triage usability problems. |
| `web-design-guidelines` | Review the implemented web UI for accessibility and responsive behavior. |

Use the team's configured Doop connection and your own account. The same skill files are available under Guides on the private Arctic Express canvas.

## Tender Intelligence design workflow

Open [Tendora · main](https://lot-doop.tail727dfa.ts.net/c/_dqB02blc2?page=6POZxzau7L) for editable snapshots of the current six app screens. The source is [GitHub main at e1cc7c7](https://github.com/CodenameSource/Arctic-Hackathon-2026/tree/e1cc7c725371fb1815fab6f86d51b6189b19e484/app). For a UI issue, copy the matching screen to an issue frame before editing.

Use [Tendora](https://github.com/CodenameSource/Arctic-Hackathon-2026/tree/main/design) for product screens. Open **Tendora design system** in Doop Guides for the source files, style rules, and patterns. In this ZIP the same reference is in [Tendora design system](interface-design/references/tendora.md).

1. Follow the [repo’s parallel-work rules](https://github.com/CodenameSource/Arctic-Hackathon-2026/blob/main/AGENTS.md). Check the open issues and PRs, assign an available issue to yourself or your agent’s human owner, and leave the scope in a comment. Use one issue, one branch, and one PR with `Closes #N`.
2. For work that changes the user flow or a screen, check for an existing Doop frame. Update the issue’s canonical editable frame or name a new frame `#N · Screen or task`. Add the frame link to the issue. For screen changes that overlap, agree on ownership in the issue comments before editing the same frame.
3. Reuse the closest Tendora pattern and cover the primary task and any state that changes the user’s next action. Check the render, then record review decisions, remaining states, and blockers in the GitHub issue or PR. For a requested design-first review, record the owner’s approval before implementation.
4. Link the Doop frame and the tested app preview or screenshot in the PR. Before handoff, leave a comment with the current state, next step, and any owner or blocker. Unassign yourself when dropping the issue.

Use the [Arctic Express canvas](https://lot-doop.tail727dfa.ts.net/c/_dqB02blc2) Guides for the shared runbook and the five skills.

### Set up your device

1. **Tailscale**. Accept the team invitation and connect using the account you were invited with. Open the [Tailscale board](https://lot-doop.tail727dfa.ts.net/c/_dqB02blc2).
   **WireGuard**. Create an empty tunnel and send Kaloyan your device label and public key. Keep your private key on your device. Connect with the peer settings he sends, trust the verified team certificate, and open the [WireGuard board](https://doop.lot.internal/c/_dqB02blc2).
2. Sign up for Doop with your own email and tell Kaloyan which address to grant board access.
3. For Codex, unzip the skill pack and copy the five skill folders into `~/.codex/skills/` on your computer. Keep `interface-design/references/` with its parent folder. If a folder name already exists, use the Doop guide for this project or compare the files before replacing your local version. In Doop, create your own key under **Settings → Agent keys** and make it available privately as `DOOP_AGENT_KEY` in the environment where you launch Codex.
4. Register the team connection once, then start a fresh Codex session. Use the command below for Tailscale. For WireGuard, use `https://doop.lot.internal/mcp` as the URL.

```sh
codex mcp add arctic-doop --url https://lot-doop.tail727dfa.ts.net/mcp --bearer-token-env-var DOOP_AGENT_KEY
```

For a first check, ask Codex: “Open the Arctic Express canvas using arctic-doop and list the guides.” Then give it one screen to sketch and share the frame for review.
