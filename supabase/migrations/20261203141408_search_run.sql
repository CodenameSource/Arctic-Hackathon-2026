-- The first search's run on the org agent, so the app shows whether it is running, done or failed instead of guessing.
alter table orgs
  add column search_run text,     -- run id from the org agent's POST /agent/runs; null until the agent took the search
  add column search_error text;   -- why the agent did not take it (refused, unreachable); cleared when the search starts again
