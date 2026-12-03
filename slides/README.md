# Pitch slides

Five HTML slides in the app's colours (ink and greys, electric only for the main action), kept light: lots of white space, thin rules, soft fades. The team, the claim, the market numbers, a live demo of the app, and the technical architecture. The architecture is the one dark slide: channels, the API (Creem for payments) and its Supabase storage, and one sandboxed org agent per company with its MCP tools (Keenable search, Playwright for submitting). A scripted run loops on it while it is shown: the search query types out, files land in the org's bucket folder, packets travel the wires, and a secret reaches the portal only as a handle. Its figures ($0.10 a search, 14× cheaper than Opus) come from one run in [docs/agent-model-eval.md](../docs/agent-model-eval.md).

## Run

```sh
cd app && npm run dev                         # the app, on http://localhost:5173
python3 -m http.server 5180 -d slides         # from the repo root, in a second terminal
```

Open http://localhost:5180 (use `localhost`, not `127.0.0.1`, so the app frame shares your login) and press F for full screen.

The scripted demo runs on a real workspace: before presenting, open http://localhost:5173 in the same browser and log in with the demo account. It uses the first open tender, and applying to it creates a real deal in that workspace. To point the demo at another app address, add `?app=`, for example `http://localhost:5180/?app=https://your-app.example/`.

## Keys

| Key | Does |
|---|---|
| → / Space | Next slide. On the demo slide: next demo step (or next cue while live) |
| ← | Previous slide |
| 1 to 5 | Jump to a slide |
| Enter | Run the whole scripted demo |
| 0 | Reset the demo |
| L | Start or stop a live session |
| D | Next design direction (or use the picker that shows while the mouse moves) |
| T / R | Show a 3:00 timer / reset it |
| F | Full screen |

## Design directions

Move the mouse to show the theme picker at the bottom, or press D. `?theme=` picks one in the URL, and the last choice is remembered.

- **Classic**: the app's own palette, kept light. The lifted step card's shadow turns a light orange. The tenders from `tenders/` are redrawn as coarse lilac blocks on one grid and baked into each slide's background, so they read as texture rather than objects.
- **Classic orange**: Classic with orange in place of electric. Lives in `themes/orange.css`.

Both use the app's pixel T mark and its fonts, Inter and JetBrains Mono (licences in `fonts/`). Classic orange only overrides colours, in `themes/orange.css`. Partner and tool logos in `logos/` belong to their owners; we use them only to name the services the app is built on.

## The demo slide

- **Scripted**: the app loads in the window with `?demo`. The slides send each step to the app, which clicks through it with a pixel cursor: prompt, tenders, the first open tender's requirements, a task the agent can do itself, apply, deal board. A full run takes about 40 seconds.
- **Live session**: press L or "Show a live session" and pick a window or tab. To show a friend's session, have them share their screen in a call (Meet, Zoom, Discord) and pick that call's window. The step list then turns into cues you move with →.

## Sources for the numbers

- €2.6T a year in the EU: [European Commission](https://single-market-economy.ec.europa.eu/single-market/public-procurement_en)
- $2.8T a year in the US: $793B federal, FY2025 ([GAO](https://www.gao.gov/blog/snapshot-government-wide-contracting-fy-2025-interactive-dashboard)), and $2T+ state and local ([Jorpex](https://jorpex.com/guides/state-local-government-contracts/))
- 60 to 70% of EU tenders only on national portals: [Jorpex](https://jorpex.com/sources/ted/). In the US, 91,000 local buyers publish with no central feed ([TrackTender](https://tracktender.com/us/blog/how-to-find-federal-contracts-on-sam-gov/))
- Tender alerts: GovWin $12K to $42K a year ([Fed-Spend](https://fed-spend.com/blog/govwin-govspend-govtribe-bloomberg-pricing-compared-2026)), €3K to €15K+ in the EU ([Duke](https://duke.yt/blog/best-tender-alert-services-compared-2026))
- A proposal expert per bid: $1.5K to $5K ([WinAContract](https://govcon.winacontract.com/proposal-writing-services)), €1.5K to €5K ([Caneva](https://www.caneva.fr/actualites/combien-coute-un-marche-public))
