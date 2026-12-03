---
name: web-design-guidelines
description: Review web UI code for actionable accessibility, interaction, and responsive-layout issues, using current Web Interface Guidelines when available.
---

# Web implementation review

1. Read the changed files and the affected user path. Fetch the current [Vercel Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md) when network access is available.
2. Inspect real semantics and controls, accessible names, keyboard and focus behavior, error and progress feedback, overflow at supported widths, and reduced-motion behavior where relevant. Check the running view when a code reading cannot establish the behavior.
3. Return only actionable findings, most consequential first. Use `file:line` and give the expected behavior next to the issue. Separate editor or browser observations from source-only conclusions.

When a dependency, network restriction, or missing build blocks a check, state the affected check and continue reviewing the evidence you can access.

## Tender Intelligence

Compare the implementation with the [Tendora source](https://github.com/CodenameSource/Arctic-Hackathon-2026/tree/main/design) and the issue’s Doop frame. Check keyboard operation of tender selection and view filters, readable status text, table or board overflow, and stepped motion with reduced-motion enabled. Use the app’s actual supported widths and report actionable deviations with source locations.
