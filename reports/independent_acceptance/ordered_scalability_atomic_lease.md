# Local Docker-backed load and latency test

Executed 2026-12-05T15:56:52.229Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The Node HTTP load generator was capped at 10,000 sockets; requests above this cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 100% | 0 | 0 | 347.85 | 393.96 | 393.96 | 96.96 | 96.96 | 100 | 0 | PASS |
| 1000 | 1000 | 1000 | 100% | 0 | 0 | 1148.84 | 1686.67 | 1686.67 | 401.78 | 401.78 | 1000 | 0 | PASS |
| 5000 | 5000 | 5000 | 100% | 0 | 0 | 3442.35 | 5461.86 | 5461.86 | 727.83 | 727.83 | 5000 | 0 | PASS |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 12224,
    "total_ms": 7271.63,
    "mean_ms": 0.595,
    "p50_ms": 0.009,
    "p95_ms": 0.02,
    "p99_ms": 0.057,
    "max_ms": 181.799,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 2.68,
    "mean_ms": 2.678,
    "p50_ms": 2.678,
    "p95_ms": 2.678,
    "p99_ms": 2.678,
    "max_ms": 2.678,
    "max_pool_waiting": 0
  },
  "postgres.client_query.ALTER": {
    "count": 2,
    "total_ms": 2.56,
    "mean_ms": 1.28,
    "p50_ms": 1.052,
    "p95_ms": 1.509,
    "p99_ms": 1.509,
    "max_ms": 1.509,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 6109,
    "total_ms": 77560.68,
    "mean_ms": 12.696,
    "p50_ms": 11.468,
    "p95_ms": 24.392,
    "p99_ms": 39.831,
    "max_ms": 64.493,
    "max_pool_waiting": 0
  },
  "redis_rest.EVAL": {
    "count": 6102,
    "total_ms": 172509.7,
    "mean_ms": 28.271,
    "p50_ms": 26.672,
    "p95_ms": 47.612,
    "p99_ms": 62.023,
    "max_ms": 151.032,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 1,
    "total_ms": 3.35,
    "mean_ms": 3.354,
    "p50_ms": 3.354,
    "p95_ms": 3.354,
    "p99_ms": 3.354,
    "max_ms": 3.354,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 1,
    "total_ms": 4.56,
    "mean_ms": 4.564,
    "p50_ms": 4.564,
    "p95_ms": 4.564,
    "p99_ms": 4.564,
    "max_ms": 4.564,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 6102,
    "total_ms": 89160.36,
    "mean_ms": 14.612,
    "p50_ms": 13.834,
    "p95_ms": 27.428,
    "p99_ms": 40.566,
    "max_ms": 62.05,
    "max_pool_waiting": 0
  },
  "postgres.client_query.UPDATE": {
    "count": 5,
    "total_ms": 102.48,
    "mean_ms": 20.496,
    "p50_ms": 21.02,
    "p95_ms": 37.07,
    "p99_ms": 37.07,
    "max_ms": 37.07,
    "max_pool_waiting": 0
  },
  "postgres.client_query.BEGIN": {
    "count": 5,
    "total_ms": 66.46,
    "mean_ms": 13.292,
    "p50_ms": 12.008,
    "p95_ms": 32.619,
    "p99_ms": 32.619,
    "max_ms": 32.619,
    "max_pool_waiting": 0
  },
  "postgres.client_query.WITH": {
    "count": 5,
    "total_ms": 67.16,
    "mean_ms": 13.432,
    "p50_ms": 12.772,
    "p95_ms": 29.762,
    "p99_ms": 29.762,
    "max_ms": 29.762,
    "max_pool_waiting": 0
  },
  "postgres.client_query.COMMIT": {
    "count": 5,
    "total_ms": 68.91,
    "mean_ms": 13.783,
    "p50_ms": 12.08,
    "p95_ms": 38.099,
    "p99_ms": 38.099,
    "max_ms": 38.099,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 6102,
    "closed": 4104,
    "open": 1998,
    "peak_open": 5001
  },
  "postgres_pool_waiters": {
    "peak": 2,
    "observations": 36672
  }
}
```

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 180000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":100,"recommendations":102},{"concurrency":1000,"recommendations":1102},{"concurrency":5000,"recommendations":6102}].
- Isolated database dropped: true.
- Docker service recovery checks: [{"after_concurrency":100,"api_health":true},{"after_concurrency":1000,"api_health":true},{"after_concurrency":5000,"api_health":true}].
- Limitations: 
