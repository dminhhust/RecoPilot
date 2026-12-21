# Local Docker-backed load and latency test

Executed 2026-12-05T15:21:19.413Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The Node HTTP load generator was capped at 10,000 sockets; requests above this cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 100% | 0 | 0 | 287.79 | 377.55 | 377.55 | 105.14 | 105.14 | 100 | 0 | PASS |
| 1000 | 1000 | 1000 | 100% | 0 | 0 | 1087.37 | 1621.39 | 1621.39 | 409.61 | 409.61 | 1000 | 0 | PASS |
| 5000 | 5000 | 5000 | 100% | 0 | 0 | 3355.77 | 5482.66 | 5482.66 | 735.45 | 735.45 | 5000 | 0 | PASS |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 12218,
    "total_ms": 6890.05,
    "mean_ms": 0.564,
    "p50_ms": 0.008,
    "p95_ms": 0.02,
    "p99_ms": 0.058,
    "max_ms": 301.56,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 2.21,
    "mean_ms": 2.207,
    "p50_ms": 2.207,
    "p95_ms": 2.207,
    "p99_ms": 2.207,
    "max_ms": 2.207,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 6115,
    "total_ms": 80386.54,
    "mean_ms": 13.146,
    "p50_ms": 12.036,
    "p95_ms": 23.39,
    "p99_ms": 45.599,
    "max_ms": 61.722,
    "max_pool_waiting": 0
  },
  "redis_rest.INCR": {
    "count": 6102,
    "total_ms": 164202.9,
    "mean_ms": 26.91,
    "p50_ms": 25.966,
    "p95_ms": 41.045,
    "p99_ms": 62.423,
    "max_ms": 190.752,
    "max_pool_waiting": 0
  },
  "redis_rest.EXPIRE": {
    "count": 12,
    "total_ms": 390.97,
    "mean_ms": 32.581,
    "p50_ms": 24.749,
    "p95_ms": 74.399,
    "p99_ms": 74.399,
    "max_ms": 74.399,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 1,
    "total_ms": 2.77,
    "mean_ms": 2.772,
    "p50_ms": 2.772,
    "p95_ms": 2.772,
    "p99_ms": 2.772,
    "max_ms": 2.772,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 1,
    "total_ms": 3.26,
    "mean_ms": 3.257,
    "p50_ms": 3.257,
    "p95_ms": 3.257,
    "p99_ms": 3.257,
    "max_ms": 3.257,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 6102,
    "total_ms": 89304.9,
    "mean_ms": 14.635,
    "p50_ms": 14.11,
    "p95_ms": 25.688,
    "p99_ms": 33.7,
    "max_ms": 62.85,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 6103,
    "closed": 6102,
    "open": 1,
    "peak_open": 5001
  },
  "postgres_pool_waiters": {
    "peak": 2,
    "observations": 36654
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
