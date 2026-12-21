# Local Docker-backed load and latency test

Executed 2026-12-05T15:49:26.088Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The Node HTTP load generator was capped at 10,000 sockets; requests above this cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 100% | 0 | 0 | 421.51 | 484.78 | 484.78 | 86.99 | 86.99 | 100 | 0 | PASS |
| 1000 | 1000 | 1000 | 100% | 0 | 0 | 1255.32 | 1787.33 | 1787.33 | 377.94 | 377.94 | 1000 | 0 | PASS |
| 5000 | 5000 | 5000 | 100% | 0 | 0 | 3573.17 | 5882.85 | 5882.85 | 659.06 | 659.06 | 5000 | 0 | PASS |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 12217,
    "total_ms": 7940.8,
    "mean_ms": 0.65,
    "p50_ms": 0.008,
    "p95_ms": 0.021,
    "p99_ms": 0.063,
    "max_ms": 244.875,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 3.83,
    "mean_ms": 3.832,
    "p50_ms": 3.832,
    "p95_ms": 3.832,
    "p99_ms": 3.832,
    "max_ms": 3.832,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 6114,
    "total_ms": 78800.36,
    "mean_ms": 12.889,
    "p50_ms": 11.569,
    "p95_ms": 25.264,
    "p99_ms": 43.464,
    "max_ms": 75.507,
    "max_pool_waiting": 0
  },
  "redis_rest.INCR": {
    "count": 6102,
    "total_ms": 169797.47,
    "mean_ms": 27.827,
    "p50_ms": 25.891,
    "p95_ms": 47.289,
    "p99_ms": 87.354,
    "max_ms": 136.763,
    "max_pool_waiting": 0
  },
  "redis_rest.EXPIRE": {
    "count": 12,
    "total_ms": 677.52,
    "mean_ms": 56.46,
    "p50_ms": 63.544,
    "p95_ms": 85.647,
    "p99_ms": 85.647,
    "max_ms": 85.647,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 1,
    "total_ms": 3.8,
    "mean_ms": 3.803,
    "p50_ms": 3.803,
    "p95_ms": 3.803,
    "p99_ms": 3.803,
    "max_ms": 3.803,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 1,
    "total_ms": 3.78,
    "mean_ms": 3.778,
    "p50_ms": 3.778,
    "p95_ms": 3.778,
    "p99_ms": 3.778,
    "max_ms": 3.778,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 6102,
    "total_ms": 114501.17,
    "mean_ms": 18.765,
    "p50_ms": 14.752,
    "p95_ms": 45.655,
    "p99_ms": 100.318,
    "max_ms": 119.932,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 6102,
    "closed": 6102,
    "open": 0,
    "peak_open": 5001
  },
  "postgres_pool_waiters": {
    "peak": 2,
    "observations": 36651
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
