-- Separate live provenance. Existing org plan/customer/subscription columns remain sandbox/legacy unchanged.
alter table public.orgs
  add column creem_live_status text,
  add column creem_live_customer_id text,
  add column creem_live_subscription_id text unique,
  add column creem_live_updated_at timestamptz,
  add column creem_live_period_end timestamptz,
  add constraint creem_live_entitlement_has_mapping check (
    creem_live_status is null or (creem_live_subscription_id is not null and creem_live_updated_at is not null)
  );
