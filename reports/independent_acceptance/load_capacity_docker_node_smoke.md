# Local Docker-backed load and latency test

Executed 2026-12-05T15:08:37.256Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The Node HTTP load generator was capped at 10,000 sockets; requests above this cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 100% | 0 | 0 | 451.6 | 484.88 | 484.88 | 89.71 | 89.71 | 100 | 0 | PASS |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 210,
    "total_ms": 8715.36,
    "mean_ms": 41.502,
    "p50_ms": 0.044,
    "p95_ms": 187.251,
    "p99_ms": 189.498,
    "max_ms": 251.144,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 2.24,
    "mean_ms": 2.237,
    "p50_ms": 2.237,
    "p95_ms": 2.237,
    "p99_ms": 2.237,
    "max_ms": 2.237,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 107,
    "total_ms": 2700.41,
    "mean_ms": 25.237,
    "p50_ms": 24.429,
    "p95_ms": 45.158,
    "p99_ms": 65.49,
    "max_ms": 84.351,
    "max_pool_waiting": 0
  },
  "redis_rest.INCR": {
    "count": 102,
    "total_ms": 5985.22,
    "mean_ms": 58.679,
    "p50_ms": 60.583,
    "p95_ms": 109.914,
    "p99_ms": 110.08,
    "max_ms": 110.099,
    "max_pool_waiting": 0
  },
  "redis_rest.EXPIRE": {
    "count": 2,
    "total_ms": 39.5,
    "mean_ms": 19.748,
    "p50_ms": 4.31,
    "p95_ms": 35.185,
    "p99_ms": 35.185,
    "max_ms": 35.185,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 1,
    "total_ms": 2.93,
    "mean_ms": 2.934,
    "p50_ms": 2.934,
    "p95_ms": 2.934,
    "p99_ms": 2.934,
    "max_ms": 2.934,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 1,
    "total_ms": 3.62,
    "mean_ms": 3.62,
    "p50_ms": 3.62,
    "p95_ms": 3.62,
    "p99_ms": 3.62,
    "max_ms": 3.62,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 102,
    "total_ms": 2285.63,
    "mean_ms": 22.408,
    "p50_ms": 18.95,
    "p95_ms": 46.554,
    "p99_ms": 48.14,
    "max_ms": 64.345,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 102,
    "closed": 100,
    "open": 2,
    "peak_open": 102
  },
  "postgres_pool_waiters": {
    "peak": 2,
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
- Limitations: 
