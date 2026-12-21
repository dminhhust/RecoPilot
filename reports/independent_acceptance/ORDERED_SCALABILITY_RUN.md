# Ordered scalability optimization run

**Run date:** 2026-12-05 (Asia/Saigon)  
**Environment:** local Docker PostgreSQL 16 and Redis 7, Redis REST proxy, Node 22 app containers, Node 22 load generators on the same Docker bridge.  
**Scope:** implement and measure the previously proposed local vertical/horizontal optimization sequence. This is not a hosted Netlify capacity test.

## Ordered execution

1. **Preflight and baseline.** Confirmed PostgreSQL and Redis were healthy, and captured a single-app-replica burst sweep at 100, 1,000 and 5,000 concurrent recommendation requests.
2. **Bound work and remove avoidable operations.** Retained the bounded admission gate and authentication's reuse of its validated store. Made Redis rate-limit increment and expiry one atomic `EVAL`; added a job claim index and leased, retryable worker claims. Added regression tests for atomic rate limits, admission and worker lease recovery. The Redis change is primarily an atomicity/correctness improvement: the measured EVAL p95 (47.612 ms) was not lower than the prior INCR p95 (47.289 ms), so this run does not claim a Redis latency gain.
3. **Verify database work and job safety.** Captured read-only PostgreSQL plans for API-key authentication and eligible-product lookup; both use existing indexes. On two independent PostgreSQL pools, verified only one worker claims a job, an expired lease is reclaimed, and a job at its attempt limit is failed. The isolated QA databases were dropped.
4. **Scale the API horizontally.** Repeated the same 100/1,000/5,000 sweep using two app replicas and the same aggregate PostgreSQL pool budget (50 connections): one replica used a pool of 50; two replicas used 25 each. PostgreSQL and Redis remained shared.
5. **Ramp and sustain load.** With two replicas, ramped from 100 to 500 requests/s for 20 seconds, then ran 500 requests/s for 60 seconds. Repeated the standalone 60-second soak.
6. **Re-run checks and record limits.** Ran the complete Node test suite and offline Netlify build after the changes. Confirmed the local service containers were still up and no test databases remained.

## Burst sweep results

Every offered request returned HTTP 200 at all three burst sizes in both runs. The measurements are single local runs and should be treated as comparative evidence, not confidence intervals or a production SLA.

| Offered concurrent requests | One replica p95 | One replica throughput | Two replicas p95 | Two replicas throughput | Two-replica HTTP 200 |
|---:|---:|---:|---:|---:|---:|
| 100 | 433.43 ms | 217.11 req/s | 275.68 ms | 331.11 req/s | 100% (100/100) |
| 1,000 | 1,713.17 ms | 537.21 req/s | 1,172.21 ms | 769.53 req/s | 100% (1,000/1,000) |
| 5,000 | 5,803.98 ms | 774.41 req/s | 3,829.02 ms | 1,149.22 req/s | 100% (5,000/5,000) |

At 5,000 offered requests, two replicas had about 34% lower p95 and 48% higher throughput than one replica at the same total pool budget. The 5,000-request p95 remains about 3.83 seconds; horizontal replication improved capacity but did not make a very large burst low-latency.

The two-replica shared rate-limit check sent 601 attempts across both instances: 600 returned 200 and the expected final request returned 429. This confirms the tested counter was shared across those local replicas.

## Ramp and soak

| Scenario | Completed | HTTP 200 | Throughput | p95 | p99 |
|---|---:|---:|---:|---:|---:|
| Ramp 100→500 req/s, 20 seconds | 6,000/6,000 | 6,000 | 299.91 req/s average | 6.72 ms | Not recorded |
| Soak 500 req/s, 60 seconds | 30,000/30,000 | 30,000 | 499.92 req/s | 9.73 ms | 28.68 ms |
| Independent 500 req/s, 60-second reproduction | 30,000/30,000 | 30,000 | 499.93 req/s | 9.56 ms | 19.62 ms |

The independent soak and final combined run completed without transport errors. An earlier combined attempt recorded one `ECONNRESET`; it did not recur in the two subsequent soak runs. Its cause is not established, so it remains a non-reproduced anomaly rather than a product defect cleared by root cause.

## Dependency and resource observations

At steady 500 req/s, per-replica PostgreSQL pool acquisition p95 was 0.021–0.022 ms and peak waiters were 0–1 in the standalone soak. PostgreSQL SELECT p95 was about 1.0 ms, INSERT p95 about 3.5 ms, and Redis REST EVAL p95 about 2.0 ms. During the higher-volume combined run, the pool acquisition p95 remained about 0.020 ms with up to one waiter per replica; SELECT p95 was 8.4–8.7 ms, INSERT p95 11.8–12.0 ms, and EVAL p95 19.5–19.8 ms. Event-loop delay p95 was approximately 11–12 ms (p99 approximately 17–24 ms, peak approximately 55 ms).

The sampled Docker resource maxima during the combined run were approximately: each API process 142–144% CPU and 181–210 MiB RSS; PostgreSQL 109% CPU and 235 MiB; Redis REST proxy 234% CPU and 94 MiB; Redis server 12% CPU and 7 MiB. Docker CPU percentages can exceed 100% on multicore hosts. These are one-second local snapshots, not container limits or hosted measurements. The Redis REST proxy and application processes were more CPU-active than the Redis server itself; the measured soak did not show PostgreSQL pool waiters as the limiting factor.

The query plans use `api_keys_key_hash_key` for the API-key lookup and `idx_product_store` for the eligible-product lookup. No extra recommendation hot-path index was justified by these small local plan captures. `idx_jobs_claim(status, created_at)` supports worker scheduling.

## Automated verification

- `npm test`: **PASS**, 31 tests passed, 0 failed, 0 skipped.
- `npm exec --yes --package=netlify-cli -- netlify build --offline`: **PASS**, packaged `api.mjs`, `maintenance.mjs`, `queue.mjs` and `worker-background.mjs`.
- PostgreSQL worker claim/lease integration: **PASS**; evidence records single claim, expiry recovery and max-attempt failure.
- Docker service check: **PASS** for PostgreSQL readiness, Redis `PONG`, and Redis REST HTTP root. No `recopilot_load_*` or `recopilot_replicas_*` databases remained at cleanup.
- Hosted Netlify deployment/runtime capacity: **BLOCKED**. No Netlify site is linked in this workspace; no hosted function region, managed Redis behavior, or hosted scaling claim is made.
- 10,000, 50,000 and 100,000 concurrency: **NOT RUN in this ordered comparison**. The earlier 50,000-offer experiment is documented in `HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md`; 100,000 simultaneous clients remain unverified.

## Artifacts

- One- and two-replica burst metrics: [`ordered_scalability_api_replicas_1.json`](ordered_scalability_api_replicas_1.json), [`ordered_scalability_api_replicas_2.json`](ordered_scalability_api_replicas_2.json).
- Reproduced soak metrics and per-replica diagnostics: [`ordered_scalability_soak_reproduction.json`](ordered_scalability_soak_reproduction.json).
- PostgreSQL worker lease verification: [`ordered_scalability_postgres_workers.json`](ordered_scalability_postgres_workers.json).
- PostgreSQL query plans and index definitions: [`ordered_scalability_query_plans.txt`](ordered_scalability_query_plans.txt).
- Docker resource samples: [`ordered_scalability_full_ramp_soak_docker_stats.txt`](ordered_scalability_full_ramp_soak_docker_stats.txt).
- Original and post-change single-replica measurements: [`ordered_scalability_baseline.md`](ordered_scalability_baseline.md), [`ordered_scalability_atomic_lease.md`](ordered_scalability_atomic_lease.md).
- Local offline browser smoke evidence from the earlier QA pass: [`netlify_local_results.json`](netlify_local_results.json) and [`netlify_local_trace.zip`](netlify_local_trace.zip).

## Acceptance summary

| Criterion | Status | Evidence / boundary |
|---|---|---|
| Local PostgreSQL/Redis-backed app runs | PASS | Docker health and two-replica harness |
| 100/1,000/5,000 burst requests return at least 99% HTTP 200 | PASS | 100% HTTP 200 in both replica configurations |
| Two local replicas share rate-limit state | PASS | 600 allowed and one expected 429 across both replicas |
| Worker claims are exclusive and leases recover | PASS | PostgreSQL integration artifact |
| 500 req/s sustained for 60 seconds | PASS | Two clean 30,000-request runs |
| 5,000-request burst meets low-latency target | FAIL if target is 500 ms p95 | Observed two-replica p95 3,829.02 ms; no claim of meeting a sub-500-ms burst objective |
| Hosted Netlify scale and service-region behavior | BLOCKED | No linked or deployed hosted site |
| 100,000 simultaneous clients | BLOCKED | Not executed in this run |

**Verdict:** Local optimization sequence passes its HTTP-success objective through 5,000 offered concurrent recommendation requests and sustains 500 req/s for one minute across two API replicas with shared local PostgreSQL/Redis. It does not establish hosted capacity, 100,000-client capacity, or a low-latency 5,000-request burst. The 500 ms row is conditional because a normative latency target was not present in the available local design files.
