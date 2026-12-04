# Crispy Tenders design system

One page that shows the foundations, every component and the product patterns (tenders, requirements, deals, API) running on example data.

```sh
cd design
npm install
npm run dev     # live page
npm run build   # → dist/
```

![Tender list](shots/tenders.png)
![Deal board](shots/deals.png)

## Stack
shadcn/ui (base-nova style on Base UI) · Tailwind CSS v4 · Recharts · Sonner · Lucide · Inter + JetBrains Mono (self-hosted via @fontsource).
Add parts with `npx shadcn@latest add <component>`; they pick up the tokens automatically.

## Where things live
| File | Holds |
|---|---|
| `src/index.css` | tokens shadcn reads (`--primary`, `--border`, `--radius: 0`, …), fonts |
| `src/crispy-tenders.css` | the system's own chrome: windows, buttons, tabs, tables, motion (`td-` prefix) |
| `src/CrispyTenders.tsx` | the page: primitives (`Win`, `Px`, `Meter`, `Tag`, `TextLink`, `PixelField`) + examples |
| `src/components/ui/` | stock shadcn components |

## Rules
- **Colour**: ink `#000114` for text and lines, greys `#E7E7E7 / #A1A1A1 / #4D4D4D` for chrome, neutral `#EFEFF1 / #F6F6F7` for hover and highlights. Orange `#F25410` is rare, so it means something: the one primary action of a view, a requirement's next step (filled when the agent can do it), the page you are on in the nav, what needs the user (a missing requirement, a document only they can provide, the agent waiting for an answer, a failed payment), the logo and the focus ring. Selected states, tabs, bullets, icons and the agent at work are ink. Status: met ink, to confirm light grey, missing orange; deals preparing and won ink, submitted dark grey, lost grey.
- **Type**: Inter 400 for headings (tight, −2.5 to −3%), 15px body; JetBrains Mono 11px uppercase (+9%) for labels, mono for numbers and code.
- **Shape**: radius 0 everywhere. 1px ink around a component, `#E7E7E7` inside.
- **Elevation**: hard ink offsets only: 2px on small controls, 4px on windows and dialogs. No blur shadows.
- **Windows**: the main container. Grey title bar with three squares, a file-like title, one action on the right, optional status bar. A lead window (the one to look at first) has an ink bar.
- **Motion**: `steps()` timing, 160–320ms, so things snap like pixels. Respect reduced motion.
- **Behaviour**: dialogs keep typed input on Esc; the trailing button is the next step; every empty state has a way forward.
