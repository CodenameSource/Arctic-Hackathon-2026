# Supabase

Our database, logins and file storage. The design is in [docs/storage.md](../docs/storage.md).
Locally, the Supabase CLI runs the whole stack in Docker; `config.jsonc` is its configuration.

## Run it locally
You need Docker running (Docker Desktop or OrbStack) and the Supabase CLI:

```sh
brew install supabase/tap/supabase
```

From the repo root:

```sh
supabase start      # first run downloads the images, a few minutes
```

This starts the containers and applies every file in `migrations/`. When it's done:

| What | Where |
|---|---|
| Studio: tables, files, users | http://127.0.0.1:54323 |
| API (`SUPABASE_URL`) | http://127.0.0.1:54321 |
| Database | `postgresql://postgres:postgres@127.0.0.1:54322/postgres` |
| Mailpit: magic-link emails land here | http://127.0.0.1:54324 |

`supabase status` prints these again, with the local keys. The local keys are the same on every machine and not secret.

## Everyday commands
```sh
supabase start      # start, applying new migrations
supabase db reset   # wipe the local database, re-run every migration
supabase stop       # stop the containers; data is kept
```

## Change the schema
```sh
git pull
supabase migration new <name>   # creates migrations/<timestamp>_<name>.sql
# write the SQL
supabase db reset               # check it applies on a clean database
```

Open a PR. After it merges, its author applies it to the hosted project:

```sh
supabase db push --remote --dry-run  # what would run
supabase db push --remote
```

Without `--remote`, `db push` targets the local stack.

## Hosted project
Project `tendora` in the Supabase organisation **Tendora**, region Stockholm (eu-north-1).
Dashboard: https://supabase.com/dashboard/project/sdcnmvcgnddvtevkaxpt. Ask a teammate to invite you to the organisation.

Once per machine:

```sh
cp .env.example .env                 # then fill in the secrets from a teammate
supabase login
supabase link --project-ref sdcnmvcgnddvtevkaxpt   # asks for SUPABASE_DB_PASSWORD
```

Rules for migrations: [docs/storage.md](../docs/storage.md#migrations).

## Troubleshooting
- **`Cannot connect to the Docker daemon`**: start Docker Desktop or OrbStack.
- **Port already in use**: another Supabase project is running; `supabase stop --project-id <id>` it, or `docker ps` to find it.
- **Weird local state**: `supabase stop --no-backup` then `supabase start` gives a fresh database.
