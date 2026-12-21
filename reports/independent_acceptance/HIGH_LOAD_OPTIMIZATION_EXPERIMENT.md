# High-load optimization experiment

**Run date:** 2026-12-05  
**Scope:** local Docker PostgreSQL 16, Redis 7 through the REST proxy, and the RecoPilot Node app on the same Docker bridge. This is not a hosted capacity result.

## Changes under test

- Reused the store row already validated during API-key authentication, removing the redundant store lookup while preserving store status, key scope and tenant checks.
- Added a bounded FIFO recommendation admission queue before the local server reads request bodies. Client aborts and queue timeouts remove waiters; full or expired queues return `503` with `Retry-After: 1`.
- Added a bounded process-local L1 for versioned recommendation results. Redis remains shared; the cache key continues to include the store/catalog version.
- Changed the default active recommendation limit to `min(PG_POOL_MAX, 50)`. Operators may override the limit, queue size and timeout after measuring their database and instance budget.
- Tuned only the isolated load-test containers' socket backlog and generator port range to avoid measuring Windows-to-Docker forwarding limits.

## Results

Each stage offered one recommendation request per client, with the same warm recommendation context. The default 100/1,000/5,000 sweep used pool size 50 and no explicit active-limit override; the derived active cap was 50. The larger sweep used the same cap, 50,000 FIFO waiters and a 120,000 ms queue timeout.

| Offered clients | HTTP 200 | Other HTTP | Transport errors | HTTP 200 rate | Successful p95 | Successful req/s | Peak client sockets | Peak generator RSS | Result |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|
| 100 | 100 | 0 | 0 | 100% | 378 ms | 105 | 100 | 65 MiB | PASS |
| 1,000 | 1,000 | 0 | 0 | 100% | 1,621 ms | 410 | 1,000 | 88 MiB | PASS |
| 5,000 | 5,000 | 0 | 0 | 100% | 5,483 ms | 735 | 5,000 | 173 MiB | PASS |
| 10,000 | 10,000 | 0 | 0 | 100% | 10,581 ms | 784 | 10,000 | 244 MiB | PASS |
| 50,000 | 50,000 | 0 | 0 | 100% | 87,293 ms | 529 | 50,000 | 768 MiB | PASS |

The pass condition for the current status objective is at least 99% HTTP 200 with no transport failures and no unexpected HTTP status. Latency is reported separately. The design's 500 ms p95 target is still missed above the 100-client stage; high HTTP-200 rates do not imply acceptable response time.

## Resource use and timing shape

The concurrency levels ran **sequentially**, not all together: each stage started after the previous one completed and its health check passed. Inside each stage, the Node generator created all requests together using `Promise.all` and allowed one socket per offered client. This was a short flash-burst/queue-drain test, not a gradual ramp or a sustained-duration soak. Observed stage durations were 1.18 s (100), 2.67 s (1,000), 7.59 s (5,000), 12.76 s (10,000), and 94.51 s (50,000), about two minutes total for the five stages before setup/cleanup overhead.

| Resource | Measurement during the 50,000 stage | Source / caveat |
|---|---:|---|
| Host memory | 15.7 GiB total; 4.0 GiB free before the run; about 1.8 GiB free at the lowest sampled point; about 2.0 GiB free at harness completion | OS readings; free memory recovered to about 2.8 GiB after containers exited |
| Node load generator | 768 MiB peak process RSS | Harness samples process RSS every 50 ms; a Docker stats snapshot showed 759–868 MiB container memory |
| Node API container | 1.03–1.06 GiB container memory; roughly 106% CPU in snapshots | Docker stats snapshots only; not a recorded peak or complete CPU time series |
| Redis REST proxy | about 96 MiB; roughly 97–140% CPU in snapshots | Docker stats snapshots only |
| PostgreSQL | 223–226 MiB; roughly 46–57% CPU in snapshots | Docker stats snapshots only |
| Redis server | about 6.9 MiB; roughly 4–5% CPU in snapshots | Docker stats snapshots only |
| PostgreSQL waiters | 2 peak | Instrumented pool with max size 50 |
| App accepted open sockets | 29,987 peak | Server instrumentation across the sweep; below the 50,000 client-generator sockets |

The CPU percentages are instantaneous Docker stats samples and can exceed 100% when a container uses more than one logical core. App/DB/Redis memory values above are sampled readings, not guaranteed maxima. A separate k6 attempt at 50,000 VUs grew to about 9.3 GiB and was stopped; it is not part of the successful Node-generator result.

At 50,000 offers, the generator opened up to 50,000 client sockets, but server instrumentation measured a peak of **29,987 simultaneously open accepted sockets**. The stage therefore proves 50,000 offered requests completed with HTTP 200 in this local profile; it does not prove 50,000 simultaneously accepted server sockets. The full-stage report records the per-request observations and cleanup evidence in [the sweep JSON](load_capacity_node_pool50_highsweep2_results.json) and [the generated stage report](load_capacity_node_pool50_highsweep2.md). The no-override 100/1,000/5,000 verification is in [its JSON](load_capacity_pool50_dynamic_default_results.json) and [report](load_capacity_pool50_dynamic_default.md).

## Pool and dependency measurements

The 66,100-request instrumented sweep (plus warmup/setup) recorded:

| Measurement | Result |
|---|---:|
| PostgreSQL pool checkout p95 | 0.015 ms |
| Peak PostgreSQL pool waiters | 2 |
| PostgreSQL client `SELECT` p95 | 25.35 ms |
| PostgreSQL client `INSERT` p95 | 28.10 ms |
| Redis REST `INCR` p95 | 54.84 ms |
| Redis REST `INCR` mean | 30.05 ms |
| Recommendation-cache Redis `GET` calls | 2 warmup reads |
| App-side peak open sockets | 29,987 |

These are client-side round trips, not PostgreSQL server execution times. Matching active recommendations to the 50-connection pool reduced the pool checkout p95 from 91.4 ms to 0.015 ms and peak waiters from 149 to 2 versus the earlier pool-50/active-200 run. In the 5,000 stage, p95 improved from 6.10 s to 5.73 s and throughput rose from 745 to 777 req/s in the separate k6 comparison; the no-override Node run measured 5.48 s and 735 req/s. The values vary by generator and run, so treat the small throughput change as directional.

After admission alignment, the Redis REST rate-limit `INCR` is the largest measured single dependency round trip. The L1 cache already removes repeat Redis result `GET`s, but each request still makes an atomic shared rate-limit call and persists its recommendation row. The next optimization candidate is a lower-overhead shared Redis path; changing to a local-only rate limiter would weaken cross-instance enforcement and is not a safe equivalent. SQL batching or asynchronous persistence would need to preserve recommendation attribution and failure recovery.

The 50,000 stage took 94.5 seconds overall and had an 87.3 second p95. This tail is dominated by work waiting behind the 50 active slots plus dependency work. Increasing queue length can improve the fraction eventually returning 200 while increasing memory use and response time; queueing is not added processing capacity.

## 100,000-client status

The 100,000-client stage was **not run**. A preceding k6 50,000-VU attempt consumed about 9.3 GiB in the local Docker environment and was stopped before completion. The lighter Node driver completed 50,000 offers at a measured peak of 768 MiB, but a 100,000-client multi-generator run would exceed the remaining local memory headroom when combined with the app and databases.

With the tested single-process settings, active capacity is 50 and the queue bound is 50,000, for at most 50,050 outstanding admitted recommendation requests at once. A flash crowd beyond that bound is expected to receive admission `503`s while the queue is full. Achieving at least 99% HTTP 200 for 100,000 genuinely outstanding clients would require a larger, separately provisioned load host and a deliberate capacity design (such as more service instances and a measured aggregate database/Redis budget); it is not established by this local experiment.

## Recovery and verification

- The isolated PostgreSQL load database was dropped after the run; no `recopilot_load_*` databases remained.
- PostgreSQL readiness passed after each complete sweep; the API health check passed after each stage.
- Regression suite: 27/27 Node tests passed after the pool-aligned default change.
- The 100/1,000/5,000 no-override pool-50 sweep passed all stages after the default change.
- Run evidence: [no-override sweep](load_capacity_pool50_dynamic_default_results.json), [50,000 sweep](load_capacity_node_pool50_highsweep2_results.json), [server dependency log](load_capacity_node_pool50_highsweep2_server.log), and [per-stage generated report](load_capacity_node_pool50_highsweep2.md).
