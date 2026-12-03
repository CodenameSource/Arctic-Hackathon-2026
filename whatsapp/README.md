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
| `WHATSAPP_ORGS` | `4917612345678:verda,4915112345678:acme`: sender phone (digits) → org |
| `AGENT_URL`, `AGENT_API_KEY` | agent endpoint (#8). Empty = echo |
| `PORT`, `WHATSAPP_API_VERSION` | default `8787`, `v23.0` |

## Agent contract
`POST AGENT_URL` `{ "org": "verda", "session": "4917612345678", "text": "Any new tenders?" }` → `{ "reply": "markdown" }`. `session` is the sender's phone, so each person keeps their own thread.

## Run on the team VM
Meta needs a public HTTPS URL. Tailscale Funnel gives the VM one, no extra server:

```sh
tailscale funnel --bg 8787    # → https://<vm>.<tailnet>.ts.net
```

Callback URL in Meta: `https://<vm>.<tailnet>.ts.net/webhooks/whatsapp`, subscribe to `messages`. Funnel must be allowed for the VM in the tailnet policy (`nodeAttrs` → `funnel`).

## Limits
- Text only. Replies only within 24 h of the user's last message; proactive alerts need approved templates.
- Meta's test number reaches at most 5 verified phones.
