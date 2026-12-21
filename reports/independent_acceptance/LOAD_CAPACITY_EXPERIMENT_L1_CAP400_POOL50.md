# Local Docker-backed load and latency test

Executed 2026-12-05T14:28:20.439Z under Node v22.23.5. Endpoint: POST /api/v1/recommendations using Docker PostgreSQL and Redis REST; same warm context; one request per offered client at each stage. The benchmark database is isolated and dropped after the run.

Each stage schedules one recommendation request per requested client. The load generator allows at most 400 active HTTP sockets. Offers above this configured cap queue in the client and are not simultaneous server connections. Per-key API throttling was avoided by distributing requests across test-only public keys, each within the configured 600/minute key allowance.

| Requested concurrency | Attempted | HTTP 200 | HTTP 200 % | Other HTTP | Client errors | 200 p50 ms | 200 p95 ms | All-attempt p95 ms | 200 req/s | Attempts/s | Peak sockets | Queued at client | Status |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 100 | 100% | 0 | 0 | 331.41 | 340.76 | 340.76 | 285.17 | 285.17 | 100 | 0 | PASS |
| 1000 | 1000 | 883 | 88.3% | 0 | 117 | 1043.04 | 1364.83 | 1363.72 | 628.86 | 712.19 | 400 | 600 | BLOCKED_LOCAL_SOCKET_CAP |
| 5000 | 5000 | 5000 | 100% | 0 | 0 | 5530.56 | 9621.11 | 9621.11 | 492.25 | 492.25 | 400 | 4600 | BLOCKED_LOCAL_SOCKET_CAP |

Successful-response percentiles include only HTTP 200 responses. Expected admission rejections are counted separately; a PASS stage means every request received HTTP 200 or the documented 503 and admitted-request p95 stayed below 500 ms. All-attempt percentiles include transport failures and guard-aborted requests. This is a single-host stress test, not a hosted capacity or production SLA result.

## Safety and recovery

- Generator RSS guard: 838,860,800 bytes; stage deadline: 60000 ms.
- Database seed: {"store":"loadtest-store","products":"162","events":"198","profiles":"17","model_version":"uci-v1"}.
- Database row counts after each stage: [{"concurrency":100,"recommendations":102},{"concurrency":1000,"recommendations":985},{"concurrency":5000,"recommendations":5985}].
- Isolated database dropped: true.
- Docker service recovery checks: [{"after_concurrency":100,"api_health":true},{"after_concurrency":1000,"api_health":true},{"after_concurrency":5000,"api_health":true}].
- Limitations: 
