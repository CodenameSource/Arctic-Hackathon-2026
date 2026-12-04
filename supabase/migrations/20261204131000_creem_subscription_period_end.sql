-- CREEM's signed current_period_end_date, used to retain access through a cancellation.
alter table orgs add column plan_period_end timestamptz;
