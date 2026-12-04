# WhatsApp bridge

WhatsApp chat ⇄ org agent. Meta sends each message to `/webhooks/whatsapp`; we pass it to the agent and send the reply back. Standalone, no dependencies, Node ≥ 23.6.

```sh
node whatsapp/check.ts             # self-check
set -a; . ./whatsapp.env; set +a   # see env below
node whatsapp/server.ts            # listens on :8787
```

## Env
| Var | |
|---|---|
| `WHATSAPP_VERIFY_TOKEN` | any random string; same value in Meta → WhatsApp → Configuration |
| `WHATSAPP_APP_SECRET` | Meta app → Settings → Basic; checks every webhook signature |
| `WHATSAPP_ACCESS_TOKEN` | Meta → WhatsApp → API Setup. Empty = replies are logged, not sent |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta → WhatsApp → API Setup |
| `TENDORA_API_URL`, `INTERNAL_API_KEY` | the API (`api/`), which knows each org's linked phone and handles `link <code>` messages |
| `WHATSAPP_ORGS` | only without the API: `4917612345678:<org uuid>`, sender phone (digits) → org |
| `AGENT_URL`, `AGENT_API_KEY` | agent endpoint (#8). Empty = echo |
| `WHATSAPP_PROGRESS_SECONDS` | a long turn's one progress note after this many seconds; default `25`, `0` off |
| `PORT`, `WHATSAPP_API_VERSION` | default `8787`, `v23.0` |

## Agent texts its user
`POST /send {org, text}` with `Authorization: Bearer $INTERNAL_API_KEY`: looks up the org's linked phone (`GET /v1/onboarding` via the API) and sends. The org agent's `send_whatsapp` tool calls it. Answers `{status, message}`: `404` no phone linked, `409` the user hasn't written in 24 h (WhatsApp then only allows approved templates), `429` over `WHATSAPP_SENDS_PER_HOUR` (default 5 per org).

`POST /send-image {org, png, caption?}` (same key; `png` base64, up to 5 MB): uploads it to Meta's media store and sends it as an image message. The agent's `send_whatsapp_visual` calls it, in chats too, so it has its own limit: `WHATSAPP_IMAGES_PER_HOUR` (default 20 per org). Same answers as `/send`.

## Agent contract
`POST AGENT_URL` `{ "org": "verda", "session": "4917612345678", "text": "Any new tenders?" }` → `{ "reply": "markdown" }`. `session` is the sender's phone, so each person keeps their own thread. The bridge asks for `application/x-ndjson`: the agent then streams one line per step (`{"kind":"step","text":"Searching the web: …"}`) before `{"reply"}`; plain JSON works too.

## While the agent works
A turn can take minutes (a web search, a draft). The bridge marks the message read with typing dots and renews them every 20 s (WhatsApp shows them ~25 s). Once, after `WHATSAPP_PROGRESS_SECONDS` (default 25, `0` off), it sends the agent's current step in italics, e.g. _Searching the web: cleaning services Oslo…_. A tapped button reads as its title.

## Run on the team VM
Meta needs a public HTTPS URL. No root on the VM, so a Cloudflare quick tunnel (no account) provides it:

```sh
whatsapp/start.sh                       # tmux session "wa": bridge + tunnel
grep -o 'https://.*trycloudflare.com' tunnel.log | head -1
```

Callback URL in Meta: `<that URL>/webhooks/whatsapp`, subscribe to `messages`. The URL changes whenever the tunnel restarts; update Meta then. After an env change restart only the bridge, which keeps the URL: `tmux respawn-window -k -t wa:0`. Expects `node` and `cloudflared` in `~/.local/bin`.

## Limits
- Text and button taps only. A photo, voice note, file, location or contact gets a fixed answer (the agent can't read it; for the company picture: the Profile page or a link) and never reaches the agent. Replies only within 24 h of the user's last message; proactive alerts need approved templates.
- Meta's test number reaches at most 5 verified phones.
