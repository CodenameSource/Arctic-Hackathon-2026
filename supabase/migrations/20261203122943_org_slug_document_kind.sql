-- The slug names the org's folder in org-files and is how the API and agents refer to an org.
alter table orgs add column slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$');
alter table orgs add column search_started_at timestamptz;

alter table documents add column kind text not null;
