# Local Docker-backed load and latency test

Executed 2026-12-05T14:27:08.065Z under Node v22.23.5. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The load generator allows at most 200 active HTTP sockets. Offers above this configured cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 100% | 0 | 0 | 325.65 | 356.92 | 356.92 | 272.53 | 272.53 | 100 | 0 | PASS |
| 1000 | 1000 | 1000 | 100% | 0 | 0 | 986.94 | 1494.88 | 1494.88 | 655.21 | 655.21 | 200 | 800 | BLOCKED_LOCAL_SOCKET_CAP |
| 5000 | 5000 | 5000 | 100% | 0 | 0 | 5176.49 | 9635.09 | 9635.09 | 490.34 | 490.34 | 200 | 4800 | BLOCKED_LOCAL_SOCKET_CAP |

Successful-response percentiles include only HTTP 200 responses. Expected admission rejections are counted separately; a PASS stage means every request received HTTP 200 or the documented 503 and admitted-request p95 stayed below 500 ms. All-attempt percentiles include transport failures and guard-aborted requests. This is a single-host stress test, not a hosted capacity or production SLA result.

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 60000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":100,"recommendations":102},{"concurrency":1000,"recommendations":1102},{"concurrency":5000,"recommendations":6102}].
- Isolated database dropped: true.
- Docker service recovery checks: [{"after_concurrency":100,"api_health":true},{"after_concurrency":1000,"api_health":true},{"after_concurrency":5000,"api_health":true}].
- Limitations: 
