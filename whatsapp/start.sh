#!/bin/sh
# Starts the WhatsApp bridge + public tunnel in tmux session "wa". Public URL: grep trycloudflare tunnel.log
cd "$(dirname "$0")/.."
tmux new-session -d -s wa "set -a; . ./whatsapp.env; set +a; ~/.local/bin/node whatsapp/server.ts 2>&1 | tee bridge.log"
tmux new-window -t wa "~/.local/bin/cloudflared tunnel --no-autoupdate --url http://localhost:8787 2>&1 | tee tunnel.log"
