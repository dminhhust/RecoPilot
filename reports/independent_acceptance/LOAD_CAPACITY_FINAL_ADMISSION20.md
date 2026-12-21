# Local Docker-backed load and latency test

Executed 2026-12-05T14:05:43.400Z under Node v22.23.5. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The load generator allows at most 10,000 active HTTP sockets to stay within this Windows host's single-source TCP and memory limits. Therefore levels above 10,000 are queued offered-load measurements; they do not represent that many simultaneous application connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | 2xx | 4xx | 5xx | Admission rejections | Client errors | 2xx p50 ms | 2xx p95 ms | All-attempt p95 ms | 2xx req/s | Attempts/s | Peak sockets | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 20 | 0 | 80 | 80 | 0 | 160.43 | 168.92 | 164.04 | 115.61 | 578.04 | 100 | PASS |
| 1000 | 1000 | 40 | 0 | 889 | 889 | 71 | 271 | 443.94 | 372.29 | 88.98 | 2224.43 | 1000 | FAIL |
| 5000 | 5000 | 60 | 0 | 4273 | 4273 | 667 | 1332.13 | 1524.6 | 1386.73 | 38.04 | 3170.26 | 5000 | FAIL |

Successful-response percentiles include only HTTP 2xx responses. Expected admission rejections are counted separately; a PASS stage means every request received 2xx or the documented 503 and admitted-request p95 stayed below 500 ms. All-attempt percentiles also include transport failures and guard-aborted requests. Successful req/s counts only HTTP 2xx responses; attempts/s also counts failed attempts. This is a single-host stress test, not a hosted capacity or production SLA result.

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 60000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":100,"recommendations":22},{"concurrency":1000,"recommendations":62},{"concurrency":5000,"recommendations":122}].
- Isolated database dropped: true.
- Docker service recovery checks: [{"after_concurrency":100,"api_health":true},{"after_concurrency":1000,"api_health":true},{"after_concurrency":5000,"api_health":true}].
- Limitations: 
