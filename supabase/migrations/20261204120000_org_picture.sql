-- The company's picture in the app (#99): a file in the org folder under picture/, set by the user or an agent.
alter table orgs
  add column picture text;                         -- path relative to the org folder; null shows the name's first letter
