-- WhatsApp (#7): the phone that chats with an org's agent. Linked by sending a one-time code from that phone,
-- so nobody can claim someone else's number. One phone, one org.
alter table orgs
  add column whatsapp text unique,                 -- digits with country code, as Meta sends them
  add column whatsapp_code_hash text unique,       -- sha256 of the current link code
  add column whatsapp_code_expires_at timestamptz;
