# Local Docker-backed load and latency test

Executed 2026-12-05T14:59:16.279Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. Docker k6 ran 50000 virtual users on the shared recopilot-local-qa_default Docker network. Each VU issued one request. The API ran in a Node container on the same bridge. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 50000 | 50000 | 30142 | 60.28% | 0 | 19858 | 36936.898040500004 | 51868.355723149994 | 50863.1057496 | 453.84 | 752.84 | null | 0 | FAIL |

A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 60335,
    "total_ms": 36855.69,
    "mean_ms": 0.611,
    "p50_ms": 0.01,
    "p95_ms": 0.038,
    "p99_ms": 0.09,
    "max_ms": 498.701,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 2.63,
    "mean_ms": 2.63,
    "p50_ms": 2.63,
    "p95_ms": 2.63,
    "p99_ms": 2.63,
    "max_ms": 2.63,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 30190,
    "total_ms": 124427.44,
    "mean_ms": 4.121,
    "p50_ms": 1.779,
    "p95_ms": 14.856,
    "p99_ms": 53.525,
    "max_ms": 198.948,
    "max_pool_waiting": 0
  },
  "redis_rest.INCR": {
    "count": 30144,
    "total_ms": 291855.41,
    "mean_ms": 9.682,
    "p50_ms": 3.272,
    "p95_ms": 29.236,
    "p99_ms": 150.724,
    "max_ms": 427.365,
    "max_pool_waiting": 0
  },
  "redis_rest.EXPIRE": {
    "count": 169,
    "total_ms": 13306.77,
    "mean_ms": 78.738,
    "p50_ms": 7.714,
    "p95_ms": 286.524,
    "p99_ms": 347.134,
    "max_ms": 352.464,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 4,
    "total_ms": 27.76,
    "mean_ms": 6.939,
    "p50_ms": 4.655,
    "p95_ms": 13.161,
    "p99_ms": 13.161,
    "max_ms": 13.161,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 3,
    "total_ms": 15.35,
    "mean_ms": 5.118,
    "p50_ms": 3.96,
    "p95_ms": 8.568,
    "p99_ms": 8.568,
    "max_ms": 8.568,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 30144,
    "total_ms": 217470.39,
    "mean_ms": 7.214,
    "p50_ms": 2.448,
    "p95_ms": 21.018,
    "p99_ms": 133.327,
    "max_ms": 243.713,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 30144,
    "closed": 30144,
    "open": 0,
    "peak_open": 6482
  },
  "postgres_pool_waiters": {
    "peak": 2,
    "observations": 181005
  }
}
```

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 180000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":50000,"recommendations":30144}].
- Isolated database dropped: true.
- Docker service recovery checks: [{"after_concurrency":50000,"api_health":true}].
- Limitations: 
