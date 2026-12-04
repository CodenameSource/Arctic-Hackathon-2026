-- Documents tab (#121): folders the user arranges documents in. A folder is a path like "Finance/2025"; '' is the root.
-- The file stays at documents/<id>/<filename>, so moving a document or renaming a folder never copies a file.
alter table documents
  add column folder text not null default '';
alter table orgs
  add column document_folders text[] not null default '{}';  -- every folder the org created, empty ones included
