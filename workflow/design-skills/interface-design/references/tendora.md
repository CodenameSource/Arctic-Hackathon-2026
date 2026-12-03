# Tendora design system

Use this guide for Tender Intelligence product screens in the Arctic Hackathon 2026 repository and their Doop mockups. The [Tendora source](https://github.com/CodenameSource/Arctic-Hackathon-2026/tree/main/design) is the source of truth. Mustafa introduced it in [PR #3](https://github.com/CodenameSource/Arctic-Hackathon-2026/pull/3).

Read `design/README.md`, the shared tokens in `design/src/index.css`, and the window, control, and table styles in `design/src/tendora.css`. Find working examples and primitives in `design/src/Tendora.tsx`, reusable controls in `design/src/components/ui/`, and previews in `design/shots/`. Run `npm install` and `npm run dev` from `design/` to inspect the reference. The examples use fictional data. Keep product actions and labels aligned with the issue and the actual app.

## Foundations

- Use ink `#000114`, a white background, and greys `#E7E7E7`, `#A1A1A1`, and `#4D4D4D` for chrome. Reserve primary electric violet `#2F0AC2` for the main action and selection. Use the existing focus token.
- Use Inter with regular, tightly spaced headings and 15px body text. Use JetBrains Mono for numbers and code and for uppercase metadata labels at 11px with approximately .09em tracking.
- Use square corners, 1px ink outlines, and fine interior dividers. Where elevation is needed, use hard ink offsets of 2px for small controls and 4px for windows and dialogs. Use grey title bars with the three-square motif and a short title. An electric title bar can signal agent work alongside a text status.
- Reuse the repository’s shadcn/ui Base Nova variants, Lucide icons, and semantic tokens where applicable. Use the existing `td-` patterns for windows, tables, tabs, meters, and cards. In standalone Doop HTML, use the same values and font families, with system fallbacks. For motion that carries meaning, use stepped timing and honor reduced-motion preferences.

## Product patterns

| Surface | Follow the reference |
| --- | --- |
| Tender list | A selectable, filterable table with buyer, fit, value, and deadline visible together. Use a numeric label with the segmented fit meter. Make selection keyboard-operable. |
| Requirement detail | Show Met, Likely, and Hard in text alongside color. Put supporting evidence or the missing item next to its requirement, with a specific next action. Give status text foreground contrast on its actual background. |
| Deal board | Use the Preparing, Submitted, Won, and Lost stages where the product uses those states. Keep lost deals visible. Show the real state of agent work, progress, and what the user can do next. |
| Forms and dialogs | Keep entered data when a dialog is dismissed or a recoverable error occurs. Give each empty state a way forward. |

Use the Tendora showcase for visual and interaction patterns. For the demo path discussed in the Tender Intelligence session, keep the tender source and evidence visible, distinguish uncertain from missing evidence, and show the human approval step when the flow reaches a submission decision.
