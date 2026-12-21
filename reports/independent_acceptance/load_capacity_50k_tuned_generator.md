# Local Docker-backed load and latency test

Executed 2026-12-05T15:03:18.230Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. Docker k6 ran 50000 virtual users on the shared recopilot-local-qa_default Docker network. Each VU issued one request. The API ran in a Node container on the same bridge. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 50000 | 50000 | 41726 | 83.45% | 0 | 0 | 45225.923481 | 70942.07629475 | 70942.07629475 | 447.86 | 447.86 | null | 0 | FAIL |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 87035,
    "total_ms": 161262.02,
    "mean_ms": 1.853,
    "p50_ms": 0.01,
    "p95_ms": 0.03,
    "p99_ms": 0.072,
    "max_ms": 3954.884,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 2.41,
    "mean_ms": 2.412,
    "p50_ms": 2.412,
    "p95_ms": 2.412,
    "p99_ms": 2.412,
    "max_ms": 2.412,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 43544,
    "total_ms": 272916.85,
    "mean_ms": 6.268,
    "p50_ms": 1.722,
    "p95_ms": 13.637,
    "p99_ms": 93.132,
    "max_ms": 3202.018,
    "max_pool_waiting": 0
  },
  "redis_rest.INCR": {
    "count": 43488,
    "total_ms": 461456.46,
    "mean_ms": 10.611,
    "p50_ms": 3.37,
    "p95_ms": 26.894,
    "p99_ms": 192.742,
    "max_ms": 1759.451,
    "max_pool_waiting": 0
  },
  "redis_rest.EXPIRE": {
    "count": 252,
    "total_ms": 26344.7,
    "mean_ms": 104.542,
    "p50_ms": 6.069,
    "p95_ms": 319.869,
    "p99_ms": 1707.304,
    "max_ms": 3011.891,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 4,
    "total_ms": 25.18,
    "mean_ms": 6.295,
    "p50_ms": 4.215,
    "p95_ms": 12.708,
    "p99_ms": 12.708,
    "max_ms": 12.708,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 3,
    "total_ms": 11.66,
    "mean_ms": 3.886,
    "p50_ms": 4.111,
    "p95_ms": 4.114,
    "p99_ms": 4.114,
    "max_ms": 4.114,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 43485,
    "total_ms": 344126.88,
    "mean_ms": 7.914,
    "p50_ms": 2.501,
    "p95_ms": 21.167,
    "p99_ms": 149.012,
    "max_ms": 3106.636,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 43492,
    "closed": 43490,
    "open": 2,
    "peak_open": 4432
  },
  "postgres_pool_waiters": {
    "peak": 2,
    "observations": 261105
  }
}
```

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 180000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":50000,"recommendations":43522}].
- Isolated database dropped: true.
- Docker service recovery checks: [].
- Limitations: Stopped higher stages after 50000 concurrency hit Docker k6 exited 137.
