# Local HTTP performance report

Executed 2026-12-05T10:54:31.853Z. Dataset: full UCI dedicated demo store; 3658 catalog products (200 product contexts sampled) and 389567 historical purchase events. Node v24.14.0, win32, SQLite file, in-memory cache, loopback HTTP on port 3101. Cold recommendation samples use distinct product contexts; there are 100 uncached contexts per concurrency level. Warm/catalog/event/analytics levels run 100 requests each. Benchmark visitor and events were deleted; event count returned to baseline.

## Cold recommendation contexts

Every request missed the recommendation result cache. The shared event snapshot is process-cached after its first construction, so these results measure uncached recommendation contexts, not repeated full snapshot rebuilds.

| Concurrency | Requests | Cache hits | p50 ms | p95 ms | p99 ms | req/s | Errors |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 0 | 64.08 | 79.92 | 99.34 | 3.3 | 0 |
| 10 | 100 | 0 | 344.85 | 665.26 | 700.72 | 15.3 | 0 |
| 25 | 100 | 0 | 808.34 | 1535.74 | 1648.74 | 15.6 | 0 |
| 50 | 100 | 0 | 1654.73 | 3229.90 | 3359.69 | 14.8 | 0 |
| 100 | 100 | 0 | 3294.50 | 6169.17 | 6403.88 | 15.4 | 0 |

## Warm recommendation cache

| Concurrency | Requests | Success | p50 ms | p95 ms | p99 ms | req/s | Errors |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 100 | 14.08 | 23.41 | 26.25 | 65.7 | 0 |
| 10 | 100 | 100 | 79.77 | 142.68 | 158.83 | 69.8 | 0 |
| 25 | 100 | 100 | 175.53 | 333.44 | 358.98 | 74.0 | 0 |
| 50 | 100 | 100 | 363.27 | 668.62 | 730.60 | 70.5 | 0 |
| 100 | 100 | 100 | 761.32 | 1332.61 | 1385.04 | 71.0 | 0 |

## Catalog pagination

| Concurrency | Requests | Success | p50 ms | p95 ms | p99 ms | req/s | Errors |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 100 | 3.06 | 3.88 | 5.72 | 302.7 | 0 |
| 10 | 100 | 100 | 13.52 | 25.24 | 27.14 | 375.3 | 0 |
| 25 | 100 | 100 | 29.82 | 55.17 | 57.66 | 408.1 | 0 |
| 50 | 100 | 100 | 55.92 | 107.06 | 111.59 | 416.6 | 0 |
| 100 | 100 | 100 | 109.93 | 221.65 | 229.33 | 405.5 | 0 |

## Event ingestion

| Concurrency | Requests | Success | p50 ms | p95 ms | p99 ms | req/s | Errors |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 100 | 14.95 | 24.31 | 28.49 | 61.3 | 0 |
| 10 | 100 | 100 | 87.88 | 167.82 | 186.98 | 60.5 | 0 |
| 25 | 100 | 100 | 159.78 | 308.50 | 348.31 | 77.8 | 0 |
| 50 | 100 | 100 | 390.71 | 738.03 | 795.37 | 65.4 | 0 |
| 100 | 100 | 100 | 816.76 | 1485.61 | 1546.83 | 63.7 | 0 |

## Analytics query

| Concurrency | Requests | Success | p50 ms | p95 ms | p99 ms | req/s | Errors |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 100 | 100 | 4.20 | 6.02 | 7.17 | 225.6 | 0 |
| 10 | 100 | 100 | 19.61 | 34.95 | 37.34 | 273.3 | 0 |
| 25 | 100 | 100 | 44.73 | 83.93 | 87.50 | 278.6 | 0 |
| 50 | 100 | 100 | 99.83 | 181.49 | 192.35 | 255.6 | 0 |
| 100 | 100 | 100 | 181.60 | 340.36 | 354.72 | 270.9 | 0 |

The design's recommendation API target is p95 below 500 ms. These local loopback measurements use the declared SQLite and in-memory configuration; they do not verify PostgreSQL, Redis, Netlify, hosted capacity or a production SLA. See http_benchmark.json for raw results.
