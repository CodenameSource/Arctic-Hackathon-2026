create table orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null
);

create table members (
  org_id uuid not null references orgs on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  primary key (org_id, user_id)
);

create table api_keys (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs on delete cascade,
  key_hash text not null unique
);

create table documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs on delete cascade,
  path text not null
);

create table tenders (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references orgs on delete cascade
);

-- No policies: only the secret key, which bypasses RLS, can reach these tables.
alter table orgs enable row level security;
alter table members enable row level security;
alter table api_keys enable row level security;
alter table documents enable row level security;
alter table tenders enable row level security;

insert into storage.buckets (id, name, public) values ('org-files', 'org-files', false);
