-- Keenable Monitors (#70): standing web searches per paid org, from the `monitors` list in its search-terms.md.
-- Written only by the API (api/monitors.ts); the secret never leaves the server.
create table monitors (
  id uuid primary key default gen_random_uuid(),   -- also the webhook path: /webhooks/keenable/<id>
  org_id uuid not null references orgs on delete cascade,
  query text not null,                             -- the topic, as the agent wrote it in search-terms.md
  keenable_id text unique,                         -- mon_…; null only while the create call is in flight
  secret text,                                     -- whsec_…, shown once by Keenable; null: no webhook, the API polls instead
  status text not null default 'active',           -- active | paused (flag off, or the plan lapsed) | disabled (by Keenable)
  created_at timestamptz not null default now(),
  unique (org_id, query)
);

-- Pages a monitor found, waiting for the org agent's triage job.
create table monitor_hits (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs on delete cascade,
  monitor_id uuid not null references monitors on delete cascade,
  url text not null,
  title text,
  summary text,
  importance int,                                  -- Keenable's 1 to 5 for the monitor's topic
  published_at timestamptz,
  state text not null default 'new',               -- new | sent (to a triage run) | failed (the agent refused it)
  run text,                                        -- the triage run's id
  sent_at timestamptz,                             -- when it went to that run: MONITOR_RUNS_PER_DAY counts runs over 24 hours
  created_at timestamptz not null default now(),
  unique (monitor_id, url)                         -- a redelivered or re-polled page is stored once
);
create index monitor_hits_new on monitor_hits (org_id) where state = 'new';
create index monitor_hits_sent on monitor_hits (org_id, sent_at) where state = 'sent';

-- No policies: only the secret key, which bypasses RLS, can reach these tables.
alter table monitors enable row level security;
alter table monitor_hits enable row level security;

-- Paused by the org in Settings: its monitors are paused at Keenable and its pages wait. Null: on.
alter table orgs add column monitors_paused_at timestamptz;
