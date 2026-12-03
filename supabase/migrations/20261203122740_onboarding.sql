-- Agent-first onboarding (#4, docs/onboarding.md): unclaimed accounts, email codes, key display and revocation, document kinds.

alter table orgs
  add column email text unique,
  add column website text,
  add column created_at timestamptz not null default now(),
  add column expires_at timestamptz,          -- unclaimed accounts lapse; null once claimed
  add column claimed_at timestamptz,
  add column code_hash text,                  -- sha256 of the current 6-digit code
  add column code_expires_at timestamptz,
  add column code_tries int not null default 0,
  add column search_started_at timestamptz;   -- first search triggered on complete

alter table api_keys
  add column prefix text,                     -- first 12 characters, for display
  add column created_at timestamptz not null default now(),
  add column revoked_at timestamptz;

alter table documents
  add column kind text not null default 'other',
  add column name text,
  add column size bigint,
  add column idempotency_key text,
  add column created_at timestamptz not null default now(),
  add constraint documents_idempotency unique (org_id, idempotency_key);
