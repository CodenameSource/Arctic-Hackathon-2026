# Creem live switch runbook

This is a future operator action. Deploying the app code with no new settings and a valid current sandbox configuration does not activate or query live Creem, change the existing sandbox product price, copy customer IDs, or change test entitlement rules. Do not copy any old subscription or customer ID into a live column.

## Preparation with checkout closed

1. Keep `CREEM_BILLING_MODE=test`. Keep the old `CREEM_API_KEY=creem_test_…`, sandbox product and webhook secret. Keep the existing sandbox webhook at `/webhooks/creem`.
2. Review and apply the **additive** migration separately under the usual production approval. Existing rows remain unchanged; five new live-only fields start null. No bulk updates, backfills or cross-mode migration. Do not enable live checkout on an instance without the new columns and upgraded routes.
3. Separately approve the production storefront and price. Populate only server-side: `CREEM_LIVE_API_KEY`, `CREEM_LIVE_PRODUCT_ID`, `CREEM_LIVE_WEBHOOK_SECRET`, `CREEM_LIVE_WEBHOOK_URL` (exact public HTTPS `APP_URL` origin + `/webhooks/creem/live`), `CREEM_LIVE_APPROVED_PRICE_MINOR`, `CREEM_LIVE_APPROVED_CURRENCY`, `CREEM_LIVE_APPROVED_PERIOD`, and `CREEM_LIVE_APPROVED_TAX_MODE` (inclusive or exclusive). Set `CREEM_LIVE_METERING=off`. Confirm in Creem that the named product is fixed-price recurring and not connected to a usage meter or overage add-on. The API does not send Creem usage records in either mode.
4. With no checkout enabled, run `node api/creem-live-preflight.ts` from the exact rollout tree and with the intended launch env. It uses only GET against the fixed production hostname and checks the product, recurring cadence, currency, amount, tax mode, and supported metering indicators, and emits no secret, product/customer ID or provider body. It does **not** prove dashboard review or that Creem is sending webhooks.
5. Register the live webhook separately in the correct Creem store. Verify DNS, HTTPS, path, mode, signature configuration, zero pending replay, and the dashboard's approval status. Do not add a per-store signing secret to the test route. Do not make a real charge or generate a live checkout to test unless separately approved. Repeat test-mode smoke to confirm legacy purchase and cancellation still behave as before.

## Open live checkout only after explicit approval

- Apply the same server-side config to **both** standalone API and embedded Vite/API listeners, then verify both. A different mode across listeners can issue a checkout against the wrong store. Keep `CREEM_BILLING_MODE=live` and `CREEM_LIVE_CHECKOUT=off` until the checks above pass; `CREEM_LIVE_CHECKOUT=on` then permits new live checkout only after current provider product terms match the approved values. Unknown modes, incomplete/mixed credentials, no schema, no approved fixed terms and price drift fail closed.
- Before setting the mode to live, review legacy sandbox users/demo access and communicate any approved entitlement change. Sandbox-only or unclassified records are deliberately **not live paid**. Neither mode transfers customers, portal IDs or subscriptions. Customers purchase live voluntarily; migrations never create a charge.
- Audit delivered lifecycle events and payment/webhook correspondence with the supported production payload contract. A first live binding requires a correctly signed event from this app's explicit live checkout, its workspace metadata, and the current matching subscription reachable from the live API. Later events verify the same live subscription and update only live fields. A verified test event can only update test fields.
- Never put credentials into browser bundles, logs or source control. For mode/key/portal uncertainty, leave checkout closed. Use the existing $0 test flow to rehearse promotion and rollback.

## Rollback after real customers exist

Set `CREEM_LIVE_CHECKOUT=off` on both entrypoints and keep `CREEM_BILLING_MODE=live`, the live webhook path, signing secret, and verified live credentials and product unchanged. **Do not roll back to the test-only implementation or remove the migration** while any live subscription, existing hosted checkout link, retry or renewal can remain. Closing the gate prevents new checkout links; links already minted may still complete. Keep live portal and webhook intake operating, verify queue and renewal health, and reconcile links/events with Creem support before any more invasive action. Before any real links/customers exist, returning to test mode is safe after verifying there are no outstanding live lifecycle events.

References: [Creem API reference](https://docs.creem.io/skills/creem-api/REFERENCE), [Creem webhook reference](https://docs.creem.io/skills/creem-api/WEBHOOKS).
