# Local Docker-backed load and latency test

Executed 2026-12-05T15:11:45.905Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The Node HTTP load generator was capped at 10,000 sockets; requests above this cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 100% | 0 | 0 | 442.84 | 524.43 | 524.43 | 85.09 | 85.09 | 100 | 0 | PASS |
| 1000 | 1000 | 1000 | 100% | 0 | 0 | 1287.66 | 1787.3 | 1787.3 | 373.83 | 373.83 | 1000 | 0 | PASS |
| 5000 | 5000 | 5000 | 100% | 0 | 0 | 3862.76 | 6173.4 | 6173.4 | 658.86 | 658.86 | 5000 | 0 | PASS |
| 10000 | 10000 | 10000 | 100% | 0 | 0 | 5860.31 | 10580.64 | 10580.64 | 783.56 | 783.56 | 10000 | 0 | PASS |
| 50000 | 50000 | 50000 | 100% | 0 | 0 | 57181.74 | 87292.51 | 87292.51 | 529.06 | 529.06 | 50000 | 0 | PASS |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 132272,
    "total_ms": 18917.23,
    "mean_ms": 0.143,
    "p50_ms": 0.007,
    "p95_ms": 0.015,
    "p99_ms": 0.031,
    "max_ms": 540.303,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 2.27,
    "mean_ms": 2.272,
    "p50_ms": 2.272,
    "p95_ms": 2.272,
    "p99_ms": 2.272,
    "max_ms": 2.272,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 66169,
    "total_ms": 1031542.97,
    "mean_ms": 15.59,
    "p50_ms": 13.078,
    "p95_ms": 25.346,
    "p99_ms": 116.226,
    "max_ms": 153.245,
    "max_pool_waiting": 0
  },
  "redis_rest.INCR": {
    "count": 66102,
    "total_ms": 1986428.82,
    "mean_ms": 30.051,
    "p50_ms": 26.172,
    "p95_ms": 54.835,
    "p99_ms": 139.22,
    "max_ms": 609.473,
    "max_pool_waiting": 0
  },
  "redis_rest.EXPIRE": {
    "count": 334,
    "total_ms": 16663.03,
    "mean_ms": 49.889,
    "p50_ms": 26.447,
    "p95_ms": 128.714,
    "p99_ms": 180.345,
    "max_ms": 184.82,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 2,
    "total_ms": 33.02,
    "mean_ms": 16.512,
    "p50_ms": 3.146,
    "p95_ms": 29.878,
    "p99_ms": 29.878,
    "max_ms": 29.878,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 2,
    "total_ms": 34.31,
    "mean_ms": 17.155,
    "p50_ms": 3.34,
    "p95_ms": 30.971,
    "p99_ms": 30.971,
    "max_ms": 30.971,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 66102,
    "total_ms": 1052741.68,
    "mean_ms": 15.926,
    "p50_ms": 13.484,
    "p95_ms": 28.097,
    "p99_ms": 115.455,
    "max_ms": 175.246,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 66104,
    "closed": 66104,
    "open": 0,
    "peak_open": 29987
  },
  "postgres_pool_waiters": {
    "peak": 2,
    "observations": 396816
  }
}
```

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 180000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":100,"recommendations":102},{"concurrency":1000,"recommendations":1102},{"concurrency":5000,"recommendations":6102},{"concurrency":10000,"recommendations":16102},{"concurrency":50000,"recommendations":66102}].
- Isolated database dropped: true.
- Docker service recovery checks: [{"after_concurrency":100,"api_health":true},{"after_concurrency":1000,"api_health":true},{"after_concurrency":5000,"api_health":true},{"after_concurrency":10000,"api_health":true},{"after_concurrency":50000,"api_health":true}].
- Limitations: 
