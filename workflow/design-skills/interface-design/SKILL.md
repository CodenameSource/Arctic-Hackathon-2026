---
name: interface-design
description: Design or refine a product interface such as a tool, form, dashboard, or settings screen using its existing design system and real user workflow.
---

# Product interface design

- Start with the main user decision or action and the data needed to make it. Keep critical information visible. Give the primary action one clear place and group secondary actions by task.
- Reuse existing typography, tokens, components, navigation, and interaction patterns. For a new product, define the handful of colors, type styles, and spacing values needed by the first real screen. Add reusable components when repeated behavior earns them.
- Design the normal path and consequential empty, loading, error, and restricted states separately. Give recovery actions explicit labels. Preserve entered data when a recoverable error occurs.
- Use readable type, visible keyboard focus, sufficient contrast, and a layout that works at the smallest supported width. Preserve useful density where users compare records or scan many rows.
- Review the rendered result with realistic examples. Check the primary task, clipping, alignments, and meaningful states. Fix the issues that interfere with the workflow before polishing detail.

For hackathon work, prioritize the one flow you will demonstrate and protect its fallback state.

## Tender Intelligence

Read **Tendora design system** in Doop Guides or the packaged [Tendora reference](references/tendora.md). Check the current [repository source](https://github.com/CodenameSource/Arctic-Hackathon-2026/tree/main/design) before picking layout or components. Reuse its window chrome, square controls, tokens, and tender, requirements, or deal pattern. Reserve electric violet for the main action or selection. Use a text label with every meaningful color-coded state.
