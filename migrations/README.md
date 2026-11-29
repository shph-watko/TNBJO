# D1 migrations

Apply migrations in order against the target database. Never point local development at production data by accident.

For the Cloudflare CLI workflow, obtain the D1 database ID with cf d1 list, then apply:

```sh
cf d1 migrations apply <DATABASE_ID> --dir migrations
```

Use a separate D1 database for local, staging, and production. The first migration creates the schema and contains no seeded business records.
