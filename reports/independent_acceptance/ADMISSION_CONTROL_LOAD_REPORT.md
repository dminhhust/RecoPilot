# Admission control and PostgreSQL load verification

> Superseded for current settings and capacity results by [HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md](HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md). This report is a historical cap-20/5,000-offer diagnostic; the runtime default now follows `min(PG_POOL_MAX, 50)` and the Docker Node generator completed 50,000 offers with 100% HTTP 200, at high queue latency.

## Changes under test

- API-key authentication now returns the validated, scoped store row from its existing key/store/merchant join. API-key requests reuse this row for store scope instead of issuing a second `SELECT * FROM stores`; owner/admin store lookup behavior and cross-tenant, active-store, merchant-status, and key-status checks remain.
- Recommendation requests use a non-queuing, per-process in-flight limit. The selected default is 20. Rejected requests receive HTTP 503 with `Retry-After: 1` before authentication/database work. The local Node server performs the same admission check before reading the request body; the API handler retains its gate for function/runtime entry points.
- Regression tests cover lookup count, cross-tenant and inactive-store denial, capacity shedding, release on downstream errors, and reservation reuse between the local server and API handler.

## Final Docker-backed sweep

Executed 2026-12-05 under Node 22.23.5 against Docker PostgreSQL 16 and Redis 7 through the local Redis REST proxy. The API used the default recommendation cap of 20, PostgreSQL pool max 5, and listener backlog 8,192. Each stage offered that many simultaneous HTTP/1.1 requests using one warm recommendation context and persisted recommendation rows. The isolated test database was dropped after the run; API health checks passed after all three stages.

| Offered sockets | 2xx | Admission 503 | Client transport errors | Successful p95 | All-attempt p95 | Stage |
|---:|---:|---:|---:|---:|---:|---|
| 100 | 20 | 80 | 0 | 168.92 ms | 164.04 ms | PASS with shedding |
| 1,000 | 40 | 889 | 71 `ECONNREFUSED` | 443.94 ms | 372.29 ms | FAIL |
| 5,000 | 60 | 4,273 | 667 `ECONNREFUSED` | 1,524.60 ms | 1,386.73 ms | FAIL |

The stage status is FAIL if even one offered request fails at the transport layer, or if successful-response p95 is at least 500 ms. The 100 stage returned a response for every offer. The 1,000 stage's admitted-response p95 was below 500 ms, but it was not a clean pass because 71 clients did not receive an HTTP response. At 5,000, both transport errors and admitted-response latency failed.

Admission shedding kept database work proportional to admitted traffic: the three stages persisted 20, 40, and 60 recommendation rows, not thousands. On the final 5,000 offer, the server accepted 4,335 TCP sockets (peak open 4,335); the client recorded 667 refused connections. A separate backlog experiment at 65,535 accepted 4,450 sockets and still refused 552 at 5,000. The backlog increase therefore did not remove the single-host connection limit.

## Dependency timings

The following metrics aggregate the final instrumented run, including warm-up and health queries. Pool checkout is measured from `pg.Pool.connect()` until a client is acquired. Client query timing starts after checkout for pool queries and records the client-side SQL round trip; it includes database/network/event-loop time and is not PostgreSQL server execution time alone. Pool waiter high-water sampling occurred 762 times during the run.

| Measurement | Count | p50 | p95 | p99 | Maximum / high-water |
|---|---:|---:|---:|---:|---:|
| PostgreSQL pool checkout | 254 | 4.08 ms | 135.78 ms | 170.82 ms | 183.08 ms |
| PostgreSQL waiters | 762 observations | — | — | — | 15 |
| PostgreSQL client `SELECT` round trip | 131 | 14.22 ms | 134.17 ms | 194.67 ms | 202.38 ms |
| PostgreSQL client `INSERT` round trip | 122 | 5.52 ms | 13.12 ms | 14.58 ms | 32.71 ms |
| Redis REST `INCR` | 122 | 25.35 ms | 145.68 ms | 195.09 ms | 214.98 ms |
| Redis REST `GET` | 122 | 15.90 ms | 159.79 ms | 174.26 ms | 200.48 ms |

The first cap-100 diagnostic run reached 93 pool waiters and a 1,114 ms p95 pool checkout. With cap 20, the final run observed at most 15 waiters and a 136 ms checkout p95. This is a material reduction in PostgreSQL queueing. Redis REST and HTTP connection scheduling still develop long tails during the 5,000-socket burst, so admission control does not make this single-process host support 5,000 simultaneous connections with a sub-500 ms p95.

## Reproducibility and recovery

- Command: `node reports/independent_acceptance/load_capacity_test.mjs` with `LOAD_LEVELS=100,1000,5000`, `PG_POOL_MAX=5`, `HTTP_LISTEN_BACKLOG=8192`, and no recommendation-limit override (default 20). Dependency diagnostics were loaded using `LOAD_DIAGNOSTIC_PRELOAD=reports/independent_acceptance/load_dependency_diagnostics.mjs`.
- Full results: [JSON](load_capacity_final_admission20_100_to_5000.json), [stage report](LOAD_CAPACITY_FINAL_ADMISSION20.md), and [server/dependency log](load_capacity_server_final_admission20_100_to_5000.log).
- Repeated cap-20 and backlog-65,535 experiments are retained in [pre-body admission results](load_capacity_after_prebody_admission20_100_to_5000.json) and [backlog A/B results](load_capacity_after_backlog65535_100_to_5000.json). They show run-to-run variation around the 1,000 stage and persistent 5,000-socket failures.
- Automated regression suite: 24 passed, 0 failed. JavaScript syntax checks passed.
- Test database cleanup: passed. Post-stage API health: passed after 100, 1,000, and 5,000.

## Acceptance assessment

The redundant store lookup is removed without weakening tenant/status checks. Admission control is implemented and regression-covered; default 20 is selected from the reduction in observed pool waiters and checkout tail. The 100 stage is clean with expected overload responses. The 1,000 and 5,000 stages remain FAIL because this local Windows single-process HTTP/1.1 test intermittently refuses connections, and the 5,000 stage also exceeds the admitted-request latency target. The cap is per process/instance; horizontal Netlify/serverless scaling can multiply the aggregate cap and must be paired with an appropriate database connection budget or shared edge admission policy.

These results characterize this local Docker-backed setup only. Validate hosted capacity with a distributed load generator and the actual Netlify/database/Redis topology before making a production capacity claim.
