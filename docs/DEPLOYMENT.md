# Deployment and operations

## Local development

Requires Node.js 22.13+ (`node:sqlite`) and Python 3.10+ for the data pipeline. Local mode uses SQLite and in-memory caching; it does not need PostgreSQL or Redis.

```powershell
node scripts/migrate.mjs
node scripts/seed.mjs
npm start
```

Set `SQLITE_PATH`, `SEED_PATH`, and demo values in the environment when using an alternate seed. A complete historical seed is available in `data/processed/full_uci_seed.json`; it is loaded into the separate `data/full_uci_demo.sqlite` with a local-only demo store. Keep the default sample DB isolated from the full-corpus seed.

## PostgreSQL/Redis adapters

For a prepared local demo, run `npm.cmd run start:local` from the repository root. It loads the ignored `.env`. Use `LISTEN_HOST=127.0.0.1` for loopback access. Set `DEMO_MODE=true` only for local simulated checkout. Switching it off hides order controls without erasing saved orders or restoring reserved stock. The server migrates on startup. Migration 003 adds shopper accounts, store publication and links between marketplace checkouts and seller orders. It lists the original UCI demo store unless the owner has already unpublished it. Other sellers opt in through the Stores page. Migration 004 stores account shopping lists, their revision and consented visitor links. The first signed-in visit imports older browser lists. Keep this command running while using the dashboard.

For an existing native PostgreSQL cluster, setting `LOCAL_PG_DATA=.local/pgdata` lets the launcher start that cluster with `pg_ctl` on the explicit loopback port in `DATABASE_URL`. It stops only the cluster it started on a normal Ctrl+C exit. The prepared Windows demo uses PostgreSQL 16 on port 55432. Keep `.local/` private because it contains database and initialization credentials. Omit `LOCAL_PG_DATA` for Compose or any separately managed database.

For a new local environment, install dependencies with `npm ci`. Configure the connection and unique server secrets in `.env` using `.env.example` as a guide. For a fresh demo database only, set `DEMO_PASSWORD` to the documented local demo password, `DEMO_PUBLIC_KEY=rp_local_demo_public_only` for the sample storefront and `DEMO_SERVER_KEY` to a separately generated random value. Run `node --env-file=.env scripts/seed.mjs` once. It migrates and seeds the historical sample. Do not use these demo credentials for hosting.

- `DATABASE_URL` selects PostgreSQL; the `pg` package is required. Set `JWT_SECRET` and `JOB_SECRET` through a secret manager. The default Compose file describes PostgreSQL and raw Redis TCP; `reports/independent_acceptance/docker-compose.local-infra.yml` adds the Serverless Redis HTTP proxy for local REST-adapter testing.
- `PG_POOL_MAX` bounds the PostgreSQL pool per Node process (default `5`, accepted range 1–100). Size this against the database connection limit and the maximum number of concurrent app instances. `HTTP_LISTEN_BACKLOG` sets the local Node listener backlog (default `8192`, accepted range 1–65535); it does not configure Netlify's function runtime.
- `RECOMMENDATION_MAX_IN_FLIGHT` bounds active recommendation handlers per process (default `min(PG_POOL_MAX, 50)`, accepted range 1–10000). The pool-aligned default is based on local pool-wait measurements; operators can override it only after load testing. `RECOMMENDATION_MAX_WAITING` bounds FIFO waiters (default `5000`, accepted range 0–50000), and `RECOMMENDATION_QUEUE_TIMEOUT_MS` bounds queue residence (default `30000`). The local server reserves admission before reading request bodies; API entry points use the same gate before authentication/database work. Requests receive HTTP 503 with `Retry-After: 1` only when the bounded queue is full or the wait expires. All three limits are per process/instance, so size them against the aggregate PostgreSQL connection budget and the hosting runtime's request timeout when scaling out.
- Warm, version-keyed recommendation results use a bounded per-process L1 cache (up to 1,000 entries) before Redis. Store version is read during API-key authentication and is part of the cache key, so catalog/widget/experiment version changes use a new cache entry. Redis remains the shared cache and rate-limit store.
- Use `REDIS_URL=redis://127.0.0.1:6379` for TCP Redis. A nonempty `REDIS_REST_URL` takes precedence and requires `REDIS_REST_TOKEN`. With neither URL, cache and rate limits use in-process memory. Set `TEST_REDIS_URL` to a local test instance and run `node --test tests/cache_tcp.test.mjs` to exercise both shared clients and expiration.
- Shared Redis rate-limit counters use one atomic `EVAL` operation to increment the minute bucket and set its 65-second expiry. The REST endpoint must support `EVAL`; this is verified against the local Redis REST proxy. In-memory fallback is process-local and does not enforce an aggregate limit across instances.
- `node scripts/migrate.mjs` runs schema migration; `npm run seed` is for initial demo/reference data, not live production catalog import.

Local Docker PostgreSQL 16.16 migrations, repeatable seed, Node integration tests and browser smoke passed. The Redis REST adapter also passed against Redis 7 through the community Serverless Redis HTTP proxy documented by [Upstash for local testing](https://upstash.com/docs/redis/sdks/ts/developing). This verifies the local adapters, not a managed Upstash account or hosted production operations; see `reports/independent_acceptance/postgres_redis_docker_test.txt`.

The baseline and successive optimization experiments are recorded in `reports/independent_acceptance/HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md`. Docker Node load clients delivered 100% HTTP 200 through 50,000 offered requests using a 50-active/50,000-waiter test profile; at 50,000 offers, p95 was 87.3 seconds and the app-side accepted-socket peak was about 30,000. A 100,000 simultaneous-client test remains unverified. These are local measurements, not hosted capacity or production SLA results.

## Netlify configuration

`netlify.toml` publishes `frontend`, uses Node 22, includes migration SQL and Python artifact JSON, and redirects `/api/v1/*` to `netlify/functions/api.mjs`. Scheduled functions exist for maintenance and queue work; the queue/worker handlers require hosting configuration and a secret. The storefront demo checkout is disabled in Netlify and production environments.

### Local build verification

`npm exec --yes --package=netlify-cli -- netlify build --offline` completed locally and bundled `api.mjs`, `maintenance.mjs`, `queue.mjs`, and `worker-background.mjs`. A normal online `netlify build` stopped because this workspace has no linked Netlify project ID. No hosted site was initialized or linked, and no hosted preview or deployment occurred.

The local Netlify CLI server was also run with `--offline` against Docker PostgreSQL 16.16 and Redis 7 via the REST proxy under Node 22.23.5, matching the configured Node major. Playwright passed 9/9 checks across dashboard login, analytics and experiment redirects, PostgreSQL-backed recommendations, a repeated Redis cache hit, persisted consent, and the disabled checkout guard. The guard returned its expected 404 and the cart remained available. Evidence is in `reports/independent_acceptance/netlify_local_results.json`, `netlify_local_trace.zip`, `netlify_local_server.log`, `netlify_local_database_state.json`, and the associated screenshots. The CLI emitted a Node `DEP0060` dependency deprecation warning. Logged smoke timings are not a controlled performance benchmark, and no hosted preview/runtime check was possible without a linked site.

The ordered local capacity comparison, two-replica ramp/soak, resource snapshots and PostgreSQL worker lease checks are recorded in `reports/independent_acceptance/ORDERED_SCALABILITY_RUN.md`. It sustained 500 req/s for 60 seconds locally with two app replicas; this is not a hosted Netlify capacity claim.

The follow-up 3–8 API replica laptop capacity sweep, including per-profile burst/soak metrics and sampled Docker resource use, is recorded in `reports/independent_acceptance/LOCAL_3_TO_8_API_REPLICA_CAPACITY.md`. All tested local configurations passed their specified checks; this does not establish a maximum sustainable rate or hosted Netlify capacity.

For an authorized staging deployment, configure database/JWT/job/Redis secrets, run migration, create a least-privilege owner/admin, import a store catalog, create public/server keys, set exact store domains, and test the deployed API, scheduled jobs, consent, attribution and restore procedure. No staging credentials or deployment were available here, and no public/production deployment was attempted.

## Health, logs and operations

- `GET /api/v1/health` checks database connectivity.
- `LOG_REQUESTS=1` enables request timing logs; unhandled errors log request ID and message.
- `netlify/functions/maintenance.mjs` schedules daily retention/aggregation; `queue.mjs` schedules queued work every five minutes; `worker-background.mjs` checks `JOB_SECRET`.
- PostgreSQL workers claim jobs with `FOR UPDATE SKIP LOCKED`; claimed jobs carry renewable leases, and expired leases are retried up to three attempts before failure. Keep import and aggregation handlers idempotent because a worker can crash after side effects commit but before it records completion. The SQLite adapter uses an atomic `UPDATE ... RETURNING` claim for local development; SQLite remains a single-process development option, not the horizontal worker store.
- The job claim query has a `(status, created_at)` index. The default batch remains 10; tune batch size and invocation frequency against the function timeout and database budget before scaling workers.
- Backups, observability dashboards, alerting, production capacity, and recovery drills remain operator work before launch.
