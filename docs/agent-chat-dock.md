# App agent chat

`Ask agent` stays in the lower-right corner until it opens the single dock in the signed-in workspace. Changing pages or minimizing it does not reset the conversation or unsent draft. The dock's visible transcript and draft live in that tab and are cleared on a full reload or logout. The existing org agent still resumes its existing app conversation on the server.

The composer shows the context for the next send. It captures the current page and, when there is one, the tender ID and supported form section. Earlier messages retain their original labels. Settings and other general pages send no tender. Outside the supported working-copy review route, chat does not attach unsaved form entries. It never includes external page contents or the full URL.

The authenticated `POST /v1/agent/chat` route accepts optional `context: { page, tender?, section? }`. The API accepts only known page/section names, verifies that the tender is in the caller's workspace, and forwards that context through the existing agent request. Older callers sending only `text` and `turn` still work. Existing billing rules are unchanged. The contextual dock and API default off and require a signed-in browser workspace in `FORM_CHAT_PILOT_ORGS` (comma-separated organization UUIDs on the API host). An empty list disables the new route input and hides the dock.

Local checks: `node --test api/chat-{context,route}.test.ts` uses fixture services. After building the app, `CHROMIUM_PATH=/path/to/chrome node agent/test/agent-dock.mjs` checks the desktop and mobile flow against a simulated agent.


## Form review

The Chemnitz working copy shows “Draft included” when the current snapshot will go with a message. The snapshot includes only supported draft text fields and is size bounded; long drafts are explicitly marked partial. No draft is attached outside its own form. Highlighting buyer wording or labels on that form creates a removable selected-text chip. Only Send forwards the excerpt, as bounded untrusted quoted data; selecting elsewhere in the workspace does not attach text. The API checks the authenticated workspace and the tender's supported notice, then sends it to the agent's separate read-only review endpoint. That mode has only scoped read tools, no communication or portal tools, and no persisted SDK session. The transcript shown in the app still stays in the current tab as the user navigates.

The review agent returns schema-constrained JSON with a user-facing reply and a nullable typed action, rather than asking it to append a machine-readable code fence. Both agent and API validate the action. An explicit null never turns fenced prose into an action. A reply can offer one action: jump to a known section, propose a change to an existing text field, or propose a batch of up to six distinct existing text fields. Apply requires a click; every current field must match the value at Send, otherwise the entire proposal is rejected. It changes the working copy only. Save draft is separate. Review decisions, attestation, signatures, or submission are not agent actions. Deploy the agent service and API/app together; old agent servers cannot handle the new review endpoint.

Run `CHROMIUM_PATH=/path/to/chrome node agent/test/form-chat.mjs` after building the app. It exercises the real app and API against local storage and agent fixtures; it does not call a live model or write production records.


## Isolated production pilot checklist

Release the app/API and agent together from the same commit, with the pilot list empty initially. Confirm the agent has its existing keyed private API, workspace file API settings, and a configured Anthropic API key. The form endpoint refuses to use a host login or unkeyed agent. Set FORM_CHAT_PILOT_ORGS to an approved disposable test-workspace UUID only. Do not copy secrets into a command or log. Use a synthetic tender/deal with the officially supported Chemnitz notice ID (TED 800874-2026), not a live bid.

1. In a non-pilot workspace, verify the dock stays hidden and contextual requests return 403 without reaching the model; existing context-free functionality still works.
2. In the pilot workspace, highlight German buyer text, send a request for its meaning, and verify an answer from the real model without a fabricated edit. Selection should remain visibly highlighted where the browser supports the CSS Highlight API.
3. Explicitly supply one harmless synthetic value and ask for an equipment edit. Check the preview exactly matches it and targets only that field. Before Apply nothing changes. After Apply the draft shows an unsaved change; reload without saving and verify the stored draft is unchanged.
4. Ask for a signature, an exclusion attestation, a checkbox change, or submission: none should create an action. In a synthetic submitted application, even a forged editable context must not produce an edit proposal.
5. If the private review route fails, the model invents data, or any action is not scoped, remove the workspace UUID from the allowlist. Inspect versions and redacted status/route logs before retrying. Do not substitute fixture responses in production.

The automated tests use no real model or production database. Live provider/model configuration and actual proposal quality must be smoke-tested before widening the allowlist.


## Release switches

CHAT_DOCK_ROLLOUT=on enables the existing contextual text dock for signed-in workspaces. FORM_CHAT_SUPPORTED_FORMS=on independently enables guarded form review only on a loaded supported Chemnitz working copy, with tender ownership and exact notice checked server-side. Both default off; the original single-workspace pilot allowlist still works. API-key callers, unsupported official-form routes and form loads without guarded draft context are not rollout entry points. Set switches per launch on both API-serving listeners (standalone API and Vite preview middleware), with the existing billing rules unchanged. Those two switches do not enable uploads or generic buyer-form discovery.

## Tender evidence attachments

`TENDER_CHAT_ATTACHMENTS=on` independently enables the paperclip API; it defaults off. The dock checks the current tender's attachment API before showing the paperclip. To roll back, turn off the switch on both API-serving listeners. Existing workspace files and links are retained.

On an existing tender, the paperclip uploads a local document through the current workspace Documents API. Choose a requirement explicitly or leave it as general reference. Filename-based suggestions are optional and do not read the file. Attach file is a separate action; it does not send chat, change any draft fields, confirm eligibility, submit a bid, or create a tender. The association is visible again under Attached documents after reload. Unlink removes only that tender association and keeps the workspace copy. Closing or switching context does not retarget a file, and attachments are not included with agent prompts. Workspace documents retain their existing workspace access rules.

The upload uses the deployed `POST /v1/documents` and its existing idempotency column. Links use browser-session-only `GET /v1/tenders/:id/workspace-documents` and `PUT` or `DELETE` on its `:documentId` subroute. The current org must own the tender and the document. The optional requirement must exist on that tender. Link records are bounded tender-scoped JSON in existing private storage; no folders, migrations, new model/tool endpoint, or Documents tab changes are required. On the existing single API writer, failed linking retries against the same uploaded document and repeated identical writes are no-ops.

After building, `CHROMIUM_PATH=/path/to/chrome node agent/test/agent-chat-attachments.mjs` runs the real app and API against local fixture services on desktop and mobile. It confirms route/requirement/org isolation, same-key retry, reload, and no agent transmission. No live upload, subscription change, or production pilot is implied.

Verified buyer PDF reviews also show the dock when supported form chat is enabled. PDF chat is read-only: it does not see draft answers or fill PDF fields. Paste a passage to ask about its wording.
