# Tendora app (UI)

The platform screens on the design system (`../design`). The app uses example data and its local server supports [CREEM test-mode billing](../docs/architecture.md#creem-test-mode).

```sh
cd app
npm install
npm run dev     # http://localhost:5173
```

| Route | Page |
|---|---|
| `#/start` | public start page: prompt for your agent, magic-link login |
| `#/` | tenders: market map, agent log, list with fit, deadline, status, effort |
| `#/tenders/{id}` | one tender: requirements, apply, people, source |
| `#/deals` | Kanban: preparing, submitted, won, lost |
| `#/profile` | company profile as markdown files, search terms |
| `#/settings` | plan (CREEM), WhatsApp (open chat or scan QR; `VITE_WHATSAPP_NUMBER`), API keys |

## Where things live
| File | Holds |
|---|---|
| `src/data.ts` | all example data; swap for the API (#4) and storage (#5) |
| `src/store.tsx` | deals state, hash router |
| `src/tenders.ts` | derived values: days left, status, money |
| `src/ds.tsx` | design system primitives (copied from `design/src/Tendora.tsx`) + world map |
| `src/app.css` | page layouts, `ap-` prefix, on top of `tendora.css` |
| `src/world.json` | dotted world map, generated with `dotted-map` |

![Tenders](shots/tenders.png)
