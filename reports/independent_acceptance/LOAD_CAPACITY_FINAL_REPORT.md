# Local Docker-backed parallel latency and load-capacity report

Executed 2026-12-05 on Windows with Node 22.23.5, the local Node HTTP server, Docker PostgreSQL 16, and Docker Redis 7 through the Serverless Redis HTTP proxy. Baseline used HTTP listen backlog 8192 and PostgreSQL pool size 5. Each benchmark used an isolated PostgreSQL database seeded with 162 products, 198 events, and 17 profiles; every load database was dropped after the run. The recommendation result cache was warmed before each stage. Each successful response also inserted a recommendation row.

## Results by requested parallel level

One request was offered per requested client. The generator allowed up to 10,000 active client sockets. Thus 50,000 and 100,000 were queued offered-load runs, not true tests with 50,000 or 100,000 simultaneously open application connections. Each stage had a 60-second deadline and the generator had an 800 MiB RSS guard. API key rate limits were avoided by distributing requests among test-only public keys.

Successful latency percentiles include only HTTP 2xx responses. All-attempt p95 also includes transport failures and deadline-aborted work. Successful req/s counts only 2xx responses.

| Offered requests / concurrency | Peak active sockets | 2xx | Transport errors | Success p50 ms | Success p95 ms | Success p99 ms | Successful req/s | Peak generator RSS MiB | All-attempt p95 ms | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 0 | 400.04 | 417.00 | 417.94 | 234.61 | 65.8 | 417.00 | **PASS** |
| 1,000 | 1,000 | 1,000 | 0 | 1,900.26 | 2,068.35 | 2,080.82 | 469.82 | 88.8 | 2,068.35 | **FAIL** |
| 5,000 | 5,000 | 4,741 | 259 | 12,525.79 | 13,272.15 | 13,333.33 | 345.68 | 142.6 | 13,269.93 | **FAIL** |
| 10,000 | 10,000 | 9,552 | 448 | 24,553.81 | 26,062.01 | 26,190.96 | 357.19 | 197.6 | 26,054.12 | **FAIL** |
| 50,000 | 10,000 | 16,043 | 33,957 | 34,362.91 | 54,973.07 | 58,899.35 | 257.28 | 383.0 | 60,902.21 | **BLOCKED** |
| 100,000 | 10,000 | 10,000 | 90,000 | 47,570.66 | 50,849.41 | 51,088.11 | 139.29 | 576.4 | 70,383.20 | **BLOCKED** |

## Interpretation

- 100 concurrent requests passed: all 100 returned 200 and p95 was 417 ms.
- 1,000 returned 2xx for every request, but p95 was 2,068.35 ms, above the design target of less than 500 ms.
- 5,000 and 10,000 produced 259 and 448 transport errors and p95 values of 13.27 s and 26.06 s.
- 50,000 and 100,000 are **BLOCKED as true-concurrency acceptance tests** by the 10,000-socket generator cap and stage deadline. The offered workloads produced 16,043/50,000 and 10,000/100,000 2xx responses. At 100,000, 90,000 requests were queued beyond the active socket cap.
- Successful throughput was roughly 345–470 requests/s at 1,000–10,000 offers, while latency rose with offered load. The tested request path includes per-request API-key/store/profile reads, Redis REST rate/cache calls, and a PostgreSQL recommendation insert. This test does not isolate the time spent in each component.

## Reproduced failure, cause, mitigation, and retest

The original Node listener used the platform default backlog. Burst tests reproduced `ECONNREFUSED` and `ECONNRESET`. The listener now uses validated `HTTP_LISTEN_BACKLOG` with a default of 8192, and regression tests cover the allowed bounds. At 1,000, the subsequent run had no transport errors, but p95 still failed at 2.07 s; at 5,000 and 10,000, 259 and 448 transport errors remained.

An A/B run at backlog 16384 had zero errors at 5,000 but worse p95 (17.66 s vs 13.27 s). At 10,000 it had 503 errors and 28.38 s p95, also worse than backlog 8192. The measured default remains 8192.

The PostgreSQL pool size is configurable through bounded `PG_POOL_MAX` (1–100), with regression tests; the default remains 5. Pool size 20 yielded 2.37 s p95 at 1,000, 2,248 refused connections at 5,000, and 2,827 transport errors at 10,000. A targeted 1,000-request diagnostic replay separated pool checkout from Redis REST calls: with pool 5, checkout p95 was 884 ms and the pool saw 992 waiters; Redis `INCR`/`GET` p95 was 10.5/9.0 ms. Pool 20 lowered checkout p95 to 776 ms but still saw up to 979 waiters and 2.47 s client p95. This identifies PostgreSQL pool acquisition/queueing as the dominant measured backend bottleneck; exact SQL execution time is not separated from the pool query round trip. See [load bottleneck analysis](LOAD_BOTTLENECK_ANALYSIS.md).

## Recovery and evidence limits

The application health endpoint was healthy after baseline stages 100, 1,000, 5,000, and 10,000. After all experiments, PostgreSQL accepted connections, Redis TCP returned `PONG`, Redis REST returned `PONG`, and all isolated load databases had been dropped. The post-run evidence is in [load recovery checks](load_capacity_recovery.json); Docker services remained running, with PostgreSQL reporting healthy.

This is a localhost Docker-backed API stress test, not a hosted capacity/SLA test. The 50,000 and 100,000 levels do not demonstrate that many simultaneous connections. Hosted Netlify was not tested in this sweep; the requested order was to exercise localhost PostgreSQL and Redis before moving to hosted Netlify.

Raw stage data: [final results JSON](load_capacity_final_results.json). Per-run raw results and logs are listed in that JSON. This is an API-level test and generated no new browser screenshot or Playwright trace; the browser evidence remains in [the independent acceptance report](ACCEPTANCE_REPORT.md).
