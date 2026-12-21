# Local Docker-backed load and latency test

Executed 2026-12-05T16:01:14.681Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The Node HTTP load generator was capped at 10,000 sockets; requests above this cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 5000 | 5000 | 5000 | 100% | 0 | 0 | 4151.88 | 6232.65 | 6232.65 | 664.53 | 664.53 | 5000 | 0 | PASS |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 10018,
    "total_ms": 12445.76,
    "mean_ms": 1.242,
    "p50_ms": 0.01,
    "p95_ms": 0.02,
    "p99_ms": 0.063,
    "max_ms": 263.163,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 2.23,
    "mean_ms": 2.228,
    "p50_ms": 2.228,
    "p95_ms": 2.228,
    "p99_ms": 2.228,
    "max_ms": 2.228,
    "max_pool_waiting": 0
  },
  "postgres.client_query.ALTER": {
    "count": 2,
    "total_ms": 2.75,
    "mean_ms": 1.374,
    "p50_ms": 1.348,
    "p95_ms": 1.4,
    "p99_ms": 1.4,
    "max_ms": 1.4,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 5007,
    "total_ms": 63848.76,
    "mean_ms": 12.752,
    "p50_ms": 11.873,
    "p95_ms": 22.898,
    "p99_ms": 27.688,
    "max_ms": 38.24,
    "max_pool_waiting": 0
  },
  "redis_rest.EVAL": {
    "count": 5002,
    "total_ms": 142193.36,
    "mean_ms": 28.427,
    "p50_ms": 27.047,
    "p95_ms": 44.549,
    "p99_ms": 53.354,
    "max_ms": 202.924,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 1,
    "total_ms": 2.96,
    "mean_ms": 2.957,
    "p50_ms": 2.957,
    "p95_ms": 2.957,
    "p99_ms": 2.957,
    "max_ms": 2.957,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 1,
    "total_ms": 3.31,
    "mean_ms": 3.313,
    "p50_ms": 3.313,
    "p95_ms": 3.313,
    "p99_ms": 3.313,
    "max_ms": 3.313,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 5002,
    "total_ms": 74818.67,
    "mean_ms": 14.958,
    "p50_ms": 14.646,
    "p95_ms": 26.971,
    "p99_ms": 32.292,
    "max_ms": 46.757,
    "max_pool_waiting": 0
  },
  "postgres.client_query.UPDATE": {
    "count": 3,
    "total_ms": 80.11,
    "mean_ms": 26.704,
    "p50_ms": 21.258,
    "p95_ms": 44.396,
    "p99_ms": 44.396,
    "max_ms": 44.396,
    "max_pool_waiting": 0
  },
  "postgres.client_query.BEGIN": {
    "count": 3,
    "total_ms": 35.58,
    "mean_ms": 11.86,
    "p50_ms": 11.772,
    "p95_ms": 12.366,
    "p99_ms": 12.366,
    "max_ms": 12.366,
    "max_pool_waiting": 0
  },
  "postgres.client_query.WITH": {
    "count": 3,
    "total_ms": 59.22,
    "mean_ms": 19.741,
    "p50_ms": 18.669,
    "p95_ms": 23.419,
    "p99_ms": 23.419,
    "max_ms": 23.419,
    "max_pool_waiting": 0
  },
  "postgres.client_query.COMMIT": {
    "count": 3,
    "total_ms": 44.67,
    "mean_ms": 14.891,
    "p50_ms": 8.707,
    "p95_ms": 28.75,
    "p99_ms": 28.75,
    "max_ms": 28.75,
    "max_pool_waiting": 0
  },
  "event_loop_delay_ms": {
    "mean": 15.843,
    "p50": 13.664,
    "p95": 26.329,
    "p99": 35.75,
    "max": 190.448
  },
  "http_server_sockets": {
    "accepted": 5002,
    "closed": 5002,
    "open": 0,
    "peak_open": 5002
  },
  "postgres_pool_waiters": {
    "peak": 2,
    "observations": 30054
  }
}
```

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 180000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":5000,"recommendations":5002}].
- Isolated database dropped: true.
- Docker service recovery checks: [{"after_concurrency":5000,"api_health":true}].
- Limitations: 
