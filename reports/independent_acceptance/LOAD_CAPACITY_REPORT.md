# Local Docker-backed load and latency test

Executed 2026-12-05T14:56:47.263Z with host Node v24.14.0. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. Docker k6 ran 50000 virtual users on the shared recopilot-local-qa_default Docker network. Each VU issued one request. The API ran in a Node container on the same bridge. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|


A stage passes the HTTP 200 objective when at least 99% of offered requests receive HTTP 200, no transport errors occur, and any non-200 response is the documented admission 503. Latency percentiles are recorded independently and have no arbitrary pass threshold. Successful-response percentiles include only HTTP 200 responses. All-attempt percentiles include failures where measured. This is a single-host stress test, not a hosted capacity or production SLA result.

## Dependency and socket diagnostics

```json
{
  "postgres.pool_acquire.CONNECT": {
    "count": 10,
    "total_ms": 30.25,
    "mean_ms": 3.025,
    "p50_ms": 0.095,
    "p95_ms": 18.815,
    "p99_ms": 18.815,
    "max_ms": 18.815,
    "max_pool_waiting": 1
  },
  "postgres.client_query.CREATE": {
    "count": 1,
    "total_ms": 1.98,
    "mean_ms": 1.982,
    "p50_ms": 1.982,
    "p95_ms": 1.982,
    "p99_ms": 1.982,
    "max_ms": 1.982,
    "max_pool_waiting": 0
  },
  "postgres.client_query.SELECT": {
    "count": 7,
    "total_ms": 11.75,
    "mean_ms": 1.679,
    "p50_ms": 1.313,
    "p95_ms": 2.861,
    "p99_ms": 2.861,
    "max_ms": 2.861,
    "max_pool_waiting": 0
  },
  "redis_rest.INCR": {
    "count": 2,
    "total_ms": 16.43,
    "mean_ms": 8.213,
    "p50_ms": 3.167,
    "p95_ms": 13.259,
    "p99_ms": 13.259,
    "max_ms": 13.259,
    "max_pool_waiting": 0
  },
  "redis_rest.EXPIRE": {
    "count": 1,
    "total_ms": 3.65,
    "mean_ms": 3.646,
    "p50_ms": 3.646,
    "p95_ms": 3.646,
    "p99_ms": 3.646,
    "max_ms": 3.646,
    "max_pool_waiting": 0
  },
  "redis_rest.GET": {
    "count": 1,
    "total_ms": 2.32,
    "mean_ms": 2.321,
    "p50_ms": 2.321,
    "p95_ms": 2.321,
    "p99_ms": 2.321,
    "max_ms": 2.321,
    "max_pool_waiting": 0
  },
  "redis_rest.SET": {
    "count": 1,
    "total_ms": 3.36,
    "mean_ms": 3.358,
    "p50_ms": 3.358,
    "p95_ms": 3.358,
    "p99_ms": 3.358,
    "max_ms": 3.358,
    "max_pool_waiting": 0
  },
  "postgres.client_query.INSERT": {
    "count": 2,
    "total_ms": 4.2,
    "mean_ms": 2.098,
    "p50_ms": 1.734,
    "p95_ms": 2.461,
    "p99_ms": 2.461,
    "max_ms": 2.461,
    "max_pool_waiting": 0
  },
  "http_server_sockets": {
    "accepted": 2,
    "closed": 0,
    "open": 2,
    "peak_open": 2
  },
  "postgres_pool_waiters": {
    "peak": 2,
    "observations": 30
  }
}
```

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 180000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [].
- Isolated database dropped: true.
- Docker service recovery checks: [].
- Limitations: Load harness setup or execution raised an error; inspect the error and server log before treating later stages as tested.
