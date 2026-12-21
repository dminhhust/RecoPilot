# Local 3–8 API replica capacity test

**Run date:** 2026-12-06 (Asia/Saigon)  
**Result:** all six replica counts (3, 4, 5, 6, 7 and 8) started successfully and passed the tested workflows on this laptop.  
**Environment:** Windows laptop (20 logical CPUs, 16.1 GiB visible RAM), Docker 29.9.3 (11.68 GiB Docker memory), Node 22 API containers, PostgreSQL 16, Redis 7 and the local Redis REST proxy.

## Method

Each replica count used a fresh isolated PostgreSQL database and the same seeded recommendation workload. The HTTP load generator ran on the Docker network and distributed requests across the app containers. Each configuration ran:

- Concurrent recommendation bursts of 100, 1,000 and 5,000 requests.
- A 601-request cross-replica rate-limit check (expected: 600 HTTP 200 and one HTTP 429).
- A 20-second 100→500 requests/s ramp (6,000 requests).
- A 60-second 500 requests/s soak (30,000 requests).

The aggregate PostgreSQL pool and recommendation in-flight budgets stayed at 50 connections/requests, with each replica receiving an even integer split. The aggregate admission waiting budget stayed at 5,000. The per-replica pool splits were 17/17/16 (3), 13/13/12/12 (4), 10 each (5), 9/9/8/8/8/8 (6), 8/7/7/7/7/7/7 (7), and 7/7/6/6/6/6/6/6 (8). Each benchmark database was dropped after its run.

## Performance results

| API replicas | Pool slots per replica | p95 at 100 concurrent | p95 at 1,000 concurrent | p95 at 5,000 concurrent | Throughput at 5,000 | 5,000 HTTP 200 | 500 req/s soak, 60 sec |
|---:|---|---:|---:|---:|---:|---:|---|
| 3 | 17/17/16 | 369.62 ms | 1,320.18 ms | 4,064.49 ms | 1,070.69 req/s | 5,000/5,000 (100%) | 30,000/30,000; p95 7.35 ms; 499.95 req/s |
| 4 | 13/13/12/12 | 235.59 ms | 858.32 ms | 2,961.30 ms | 1,439.21 req/s | 5,000/5,000 (100%) | 30,000/30,000; p95 6.22 ms; 499.94 req/s |
| 5 | 10 each | 172.36 ms | 784.36 ms | 3,042.43 ms | 1,399.70 req/s | 5,000/5,000 (100%) | 30,000/30,000; p95 9.87 ms; 499.90 req/s |
| 6 | 9/9/8/8/8/8 | 187.91 ms | 787.22 ms | **2,760.60 ms** | **1,528.00 req/s** | 5,000/5,000 (100%) | 30,000/30,000; p95 8.91 ms; 499.94 req/s |
| 7 | 8/7/7/7/7/7/7 | 172.10 ms | 782.54 ms | 3,039.17 ms | 1,425.43 req/s | 5,000/5,000 (100%) | 30,000/30,000; p95 8.57 ms; 499.91 req/s |
| 8 | 7/7/6/6/6/6/6/6 | **158.34 ms** | **762.07 ms** | 2,844.25 ms | 1,491.75 req/s | 5,000/5,000 (100%) | 30,000/30,000; p95 8.87 ms; 499.94 req/s |

All six profiles also passed the ramp with 6,000/6,000 HTTP 200 and approximately 299.9 req/s average over the ramp. Every shared-rate-limit probe produced exactly 600 HTTP 200, one expected HTTP 429, and no client transport errors. No profile reported non-200 responses in the burst or soak other than the intentional 429 in that dedicated limit test.

## Sampled resource peaks

Docker container statistics were sampled about once per second. API memory is the highest sampled sum across that profile's API containers; service CPU and memory are sampled container maxima. CPU can exceed 100% because Docker reports usage across cores. These are sample peaks, not hard limits or synchronized instantaneous totals; brief peaks between samples may be missed.

| API replicas | API containers combined peak memory | Highest sampled API container CPU | Redis REST proxy peak CPU / memory | PostgreSQL peak CPU / memory |
|---:|---:|---:|---:|---:|
| 3 | 537 MiB | 131.90% | 236.84% / 93.95 MiB | 149.85% / 231 MiB |
| 4 | 567 MiB | 37.69% | 127.47% / 94.23 MiB | 51.83% / 233 MiB |
| 5 | 537 MiB | 129.98% | 283.58% / 94.57 MiB | 194.68% / 234 MiB |
| 6 | 628 MiB | 132.78% | 309.46% / 94.66 MiB | 214.06% / 233.8 MiB |
| 7 | 581 MiB | 42.80% | 163.56% / 95.04 MiB | 72.28% / 234.6 MiB |
| 8 | 664 MiB | 113.51% | 406.78% / 94.52 MiB | 218.41% / 235 MiB |

The per-container CPU sample maxima vary sharply between profiles and should not be read as precise comparative CPU efficiency. Sampling can miss the short high-load bursts. In contrast, the longer soak completed in each profile and resource samples consistently showed the Redis REST proxy as more CPU-active than the Redis server. The measured Redis server peak was at most about 22% CPU and 6.5 MiB RAM in this sweep.

The laptop had about 4.8 GiB free physical memory before the suite. Manual spot checks during active runs showed a low of about 1.7 GiB free; after all containers stopped it showed about 2.3 GiB free. These host-memory spot checks were not persisted as a time series. All eight API containers together peaked at about 664 MiB sampled memory. No load generator or API containers remained after the suite; only the local QA PostgreSQL and Redis services were left running, and the six temporary benchmark databases were absent.

## Evidence files

- Aggregated results: [`ordered_scalability_api_replicas_3_to_8_summary.json`](ordered_scalability_api_replicas_3_to_8_summary.json).
- Per-replica-count HTTP and dependency metrics: [`ordered_scalability_api_replicas_3.json`](ordered_scalability_api_replicas_3.json) through [`ordered_scalability_api_replicas_8.json`](ordered_scalability_api_replicas_8.json).
- Per-container sampled resource metrics: the matching `ordered_scalability_api_replicas_N_resources.json` files.
- Harness output: the matching `ordered_scalability_api_replicas_N_run.log` files.
- The run harness now supports 1–8 replicas: [`local_horizontal_api_test.mjs`](local_horizontal_api_test.mjs); the sequential 3–8 runner is [`run_replica_capacity_sweep.mjs`](run_replica_capacity_sweep.mjs).

## Summary interpretation

**3–8 API replicas are runnable on this laptop for the tested local configuration.** Every tested profile passed the 100/1,000/5,000 request bursts, cross-replica rate-limit check, 100→500 req/s ramp and 500 req/s one-minute soak without a client error. Six replicas gave the best 5,000-request burst result in this single sweep; eight was close, while seven regressed. Eight replicas gave the best p95 at 100 and 1,000 concurrent requests. Therefore, adding replicas past four to six did not produce a consistent latency or throughput gain under the fixed 50-connection pool budget.

The results show tested viability, not maximum sustainable capacity: the soak target was fixed at 500 req/s rather than increased until failure, and each burst profile was run once. The 5,000-request p95 remained 2.76–4.06 seconds, so replica count alone does not make large bursts low-latency. The high sampled Redis REST proxy and PostgreSQL CPU peaks, together with a fixed aggregate database pool, suggest shared service work and pool capacity constrain further gains. These profiles used local Docker containers; they do not establish Netlify function scaling or hosted service limits.
