-- CREEM subscription (#10), one plan per org. Written only by the verified CREEM webhook (api/server.ts).
alter table orgs
  add column plan_status text,                     -- CREEM subscription status (active, trialing, canceled, …); null: never subscribed
  add column creem_customer_id text,
  add column creem_subscription_id text unique,
  add column plan_updated_at timestamptz;          -- CREEM's updated_at of the last applied event; older events are ignored
