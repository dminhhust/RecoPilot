# Local Docker-backed load and latency test

Executed 2026-12-05T15:09:36.552Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The Node HTTP load generator was capped at 10,000 sockets; requests above this cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 100% | 0 | 0 | 422.4 | 508.02 | 508.02 | 49.14 | 49.14 | 100 | 0 | PASS |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 210,
    "total_ms": 7871.07,
    "mean_ms": 37.481,
    "p50_ms": 0.026,
    "p95_ms": 168.812,
    "p99_ms": 194.468,
    "max_ms": 220.51,
    "max_pool_waiting": 0
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 2.12,
    "mean_ms": 2.121,
    "p50_ms": 2.121,
    "p95_ms": 2.121,
    "p99_ms": 2.121,
    "max_ms": 2.121,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 107,
    "total_ms": 2137.36,
    "mean_ms": 19.975,
    "p50_ms": 20.392,
    "p95_ms": 34.89,
    "p99_ms": 35.507,
    "max_ms": 35.804,
    "max_pool_waiting": 0
  },
  "redis_rest.INCR": {
    "count": 102,
    "total_ms": 4320.79,
    "mean_ms": 42.361,
    "p50_ms": 40.598,
    "p95_ms": 63.341,
    "p99_ms": 68.606,
    "max_ms": 68.633,
    "max_pool_waiting": 0
  },
  "redis_rest.EXPIRE": {
    "count": 101,
    "total_ms": 4472.05,
    "mean_ms": 44.278,
    "p50_ms": 45.314,
    "p95_ms": 67.961,
    "p99_ms": 68.228,
    "max_ms": 68.401,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 1,
    "total_ms": 2.78,
    "mean_ms": 2.781,
    "p50_ms": 2.781,
    "p95_ms": 2.781,
    "p99_ms": 2.781,
    "max_ms": 2.781,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 102,
    "total_ms": 2010.96,
    "mean_ms": 19.715,
    "p50_ms": 14.377,
    "p95_ms": 40.379,
    "p99_ms": 41.71,
    "max_ms": 55.047,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 102,
    "closed": 100,
    "open": 2,
    "peak_open": 102
  },
  "postgres_pool_waiters": {
    "peak": 1,
    "observations": 630
  }
}
```

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 180000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":100,"recommendations":102}].
- Isolated database dropped: true.
- Docker service recovery checks: [{"after_concurrency":100,"api_health":true}].
- Limitations: Load harness setup or execution raised an error; inspect the error and server log before treating later stages as tested.
