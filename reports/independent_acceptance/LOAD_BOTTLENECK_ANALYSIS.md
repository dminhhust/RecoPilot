# Load-log bottleneck analysis

## Current instrumented finding (2026-12-05)

The latest same-bridge Docker Node sweep offered 100, 1,000, 5,000, 10,000 and 50,000 recommendation requests. Every completed stage returned 100% HTTP 200 with no transport failures. The 50,000 stage took 94.5 seconds overall, reached 87.3 seconds p95 and achieved 529 successful responses/s. The load generator observed 50,000 client sockets, while the app instrumentation peaked at 29,987 open accepted sockets. Treat this as a 50,000-offer result, not proof of 50,000 simultaneously accepted app sockets. The 100,000 stage was not run because the prior k6 generator reached about 9.3 GiB; see the [high-load report](HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md).

### Bottleneck evidence

With `PG_POOL_MAX=50` and the new default active cap of 50, the 66,100-request instrumented sweep recorded PostgreSQL pool checkout p95 0.015 ms, peak pool waiters 2, client `SELECT` p95 25.35 ms, and client `INSERT` p95 28.10 ms. Redis REST `INCR` p95 was 54.84 ms (mean 30.05 ms). Recommendation-result L1 caching reduced Redis `GET` calls to two warmup reads for the entire multi-stage run. These client-side round trips include network and event-loop time; they are not server-side SQL execution measurements.

The pool-aligned cap materially reduced pool pressure versus a pool-50/active-200 sample: checkout p95 went from 91.4 ms to 0.015 ms, peak waiters from 149 to 2, and SELECT/INSERT p95 from 41.7/44.0 ms to 25.3/28.1 ms. The 5,000-stage p95 changed from 6.10 s to 5.73 s in separate k6 runs; the no-override Node verification measured 5.48 s. The small throughput difference is directional because the generator changed between runs.

After pool wait was removed as the dominant cost, Redis REST rate-limit `INCR` became the highest measured single dependency round trip. Every recommendation still needs this shared atomic rate-limit operation and a persisted recommendation-row insert. The next optimization candidate is a lower-overhead shared Redis connection path; replacing it with a process-local-only counter would weaken cross-instance enforcement. Any asynchronous/batched recommendation persistence must preserve attribution durability and recovery semantics.

The 500 ms p95 design target still fails under moderate/high concurrency. At 50,000 offers, only 50 requests run actively and up to 50,000 wait; the queue absorbs the surge but makes the tail very long. Increasing the queue would raise memory use and response time, not processing capacity. For the tested single process, 50 active plus 50,000 waiting requests form the configured outstanding bound. Results, pool/SQL/Redis timings and cleanup evidence are in [the experiment report](HIGH_LOAD_OPTIMIZATION_EXPERIMENT.md), [50k sweep JSON](load_capacity_node_pool50_highsweep2_results.json), and [no-override 5k JSON](load_capacity_pool50_dynamic_default_results.json).

### Earlier runs and caveats

Older Windows-host runs had transport errors caused by local loopback/Docker forwarding and queue pressure. They remain historical diagnostics and are not used as the latest capacity result. The new preloader records `Pool.connect()` checkout separately from `Client.query()` round trip. Client query duration includes DB/network/event-loop time; it is not server-side SQL execution time.

## Historical pre-fix finding

Before admission control, PostgreSQL client-pool acquisition was the strongest measured bottleneck. Increasing the pool from 5 to 20 reduced checkout p95 only modestly and left nearly 1,000 requests waiting, so pool size 5 was a contributor, not a complete remedy.

## Dependency timing reproduction

I reran the 1,000-request stage with request timing enabled and a diagnostic preloader around `pg.Pool.connect/query` and the Redis REST `fetch`. These diagnostic runs are not the official latency figures: per-request logging and the timing wrapper add overhead. They were used to identify where time accumulates. Each run returned HTTP 2xx for all 1,000 offered requests and had 100% recommendation result-cache hits.

| Pool size | Client p95 | API handler p95 | PG checkout p95 | PG SELECT p95 | PG INSERT p95 | Peak PG pool waiters | Redis INCR p95 | Redis GET p95 |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 5 | 2,604 ms | 2,168 ms | 884 ms | 891 ms | 793 ms | 992 | 10.5 ms | 9.0 ms |
| 20 | 2,473 ms | 2,008 ms | 776 ms | 823 ms | 774 ms | 960–979 | 67.3 ms | 29.6 ms |

PG checkout is measured from `Pool.connect()` invocation until a client is acquired. `Pool.query()` round-trip includes checkout plus SQL execution and completion. The similar p95 values, with near-1,000 waiting borrowers, show that connection acquisition dominates the measured database round trip. The metrics do not prove the exact SQL execution time because there was no PostgreSQL slow-query logging or server-side tracing during these runs.

The 5-connection pool issued 2,010 SELECTs and 1,002 INSERTs in the diagnostic sample (roughly two reads and one write for each recommendation request, plus warm-up/health operations). It reached 992–993 waiting borrowers. Pool size 20 lowered checkout p95 by about 108 ms, but p95 remained well above the 500 ms goal and the pool still recorded 960–979 waiters. In separate 5,000/10,000 tests, pool size 20 produced 2,248/2,827 transport errors. Do not raise the default pool blindly; capacity must be tuned with the database's sustainable connection/query rate and the application's instance count.

Redis REST command p95 was 9–11 ms at pool size 5, far below the PostgreSQL checkout/query p95 in the same diagnostic run. At pool size 20 Redis p95 rose to 30–67 ms, so it is a variable secondary pressure point, but it did not approach the measured PostgreSQL wait. Redis container logs show normal RDB snapshots after 10,000 changes; the saves completed in about 0.1 s and no Redis errors were logged.

## Historical correlation with the earlier full concurrency sweep

The official, non-instrumented Docker/PostgreSQL/Redis sweep plateaued at 345–470 successful req/s for 1,000–10,000 offers. Successful p95 increased from 2.07 s at 1,000 to 13.27 s at 5,000 and 26.06 s at 10,000. This is consistent with requests queueing behind a saturated dependency path rather than ranking work: cache hits were 100%, while success throughput stopped scaling.

At 5,000, all 259 failures were `ECONNREFUSED`. At 10,000, the 448 failures were 274 `ECONNREFUSED` and 174 `ECONNRESET`. These are transport failures, not PostgreSQL HTTP/SQL errors. Increasing the listener backlog to 8,192 removed connection errors at 1,000 but not at 5,000/10,000. Backlog 16,384 eliminated errors in one 5,000 run but worsened latency and had 503 errors at 10,000. Thus listener/TCP acceptance pressure is a second issue; changing backlog does not address the backend queue.

## Log caveats

- The original load server logs only contain startup lines. No request/dependency logging was enabled then; the dependency evidence above comes from the targeted diagnostic runs linked below.
- PostgreSQL logs had no application SQL errors during the load stages. The `role "root" does not exist` entries at 12:27, 12:35, 12:38 and 12:41 UTC came from `pg_isready` probes run as the container's root user, not application requests. The probe still reported that PostgreSQL accepted connections. The `relation "events" does not exist` entry at 11:36 UTC came from a manual diagnostic query using the wrong table name (`interaction_events` is the schema table).
- PostgreSQL periodic checkpoints at 11:17 and 11:27 UTC logged unusually long write phases (about 270 s and 215 s), before the load sweep began around 12:23 UTC. Later checkpoints around the test database create/drop operations completed in milliseconds. The earlier checkpoint timing is a separate possible Docker-volume I/O concern; it is not evidence that checkpointing caused the measured load latency.
- No CPU, event-loop delay, PostgreSQL `pg_stat_activity` wait-event, or disk-latency samples were saved during the official load stages. The idle `docker stats` output after the run cannot identify which resource saturated at peak.

## Diagnostic evidence

- Pool 5: [raw results](load_capacity_dependency_timing_pool5_1000.json), [server request/dependency log](load_capacity_server_dependency_timing_pool5_1000.log).
- Pool 20: [raw results](load_capacity_dependency_timing_pool20_1000.json), [server request/dependency log](load_capacity_server_dependency_timing_pool20_1000.log).
- Full offer-level measurements: [final load report](LOAD_CAPACITY_FINAL_REPORT.md) and [raw JSON](load_capacity_final_results.json).

## Next useful experiment

The next latency experiment should compare the REST rate-limit call with a native shared Redis connection while preserving atomic cross-instance limits, then measure end-to-end p95 and Redis command time under the same pool-50 profile. Separately run the 100,000-client point on a larger, distributed load host with server-side socket, event-loop, DB and Redis telemetry. Do not increase the in-process wait queue to claim more processing capacity; the current 50,000-offer p95 is already 87.3 seconds.
