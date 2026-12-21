# Offline recommendation evaluation — full UCI corpus

Source archive SHA-256: `f5385cbb54bbebf7196389109c6b0621faab0c304e3702548165e71c84aede8b`. Split and full metrics: `reports/full-data-verification/f5385cbb54bbebf7/report.json`.

## Method

The pipeline cleans UCI purchase lines, uses full-catalog chronological ranking, keeps complete timestamp/order boundaries, fits selection on development folds, and selects the `repeat` baseline on validation. No score threshold blocked the reserved evaluation. This is next-basket purchase prediction; it does not measure live CTR or context-aware view/cart/search quality. Catalog availability is approximated from known historical purchases, not a separately observed inventory snapshot.

## Development selection

| Candidate | Development NDCG@10 |
|---|---:|
| repeat | 0.2451 |
| adaptive_repeat_3 | 0.2436 |
| adaptive_repeat_7 | 0.2427 |
| hybrid_repeat_90 | 0.2416 |
| repeat_recent | 0.2405 |
| hybrid_repeat_80 | 0.2402 |
| hybrid_recent_70 | 0.2390 |
| hybrid_repeat_recent | 0.2390 |

Selected `repeat`; development baseline `repeat`; development-fit 24.03s, development evaluation 173.42s. No distinct candidate beat baseline; no artifact was registered/promoted and active `uci-v1` remained unchanged.

## Reserved test metrics

The single reserved period was 2011-11-11 12:20 through 2011-12-09 12:50: 58,454 cleaned lines, 2,501 orders and 1,553 customers. The selected repeat model ties the repeat baseline (NDCG@10 0.257594; delta 0.0). User-cluster bootstrap 95% CI for the candidate-baseline delta was [0, 0], with 1,553 clusters. This test period is consumed.

![Fixed baseline comparison on consumed holdout](full-data-verification/baseline_ndcg10.png)

### Descriptive fixed-model comparison on the consumed holdout

This six-model comparison was produced after the selected model was evaluated. The comparison used fixed predeclared implementations and was not used for selection, parameter tuning or promotion. It is descriptive extension of the consumed test, not fresh confirmation.

| Model | P@5 | R@5 | NDCG@5 | P@10 | R@10 | NDCG@10 | Hit@10 | MRR@10 | P@20 | R@20 | NDCG@20 | Coverage@10 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| random | 0.0064 | 0.0013 | 0.0064 | 0.0066 | 0.0032 | 0.0068 | 0.0640 | 0.0185 | 0.0064 | 0.0067 | 0.0105 | 0.9994 |
| popularity | 0.0827 | 0.0278 | 0.0824 | 0.0613 | 0.0376 | 0.0711 | 0.4090 | 0.1692 | 0.0563 | 0.0624 | 0.1006 | 0.0028 |
| content | 0.0790 | 0.0270 | 0.0829 | 0.0723 | 0.0484 | 0.0819 | 0.3599 | 0.1588 | 0.0634 | 0.0800 | 0.1137 | 0.4223 |
| collaborative | 0.1031 | 0.0354 | 0.1098 | 0.0911 | 0.0608 | 0.1060 | 0.4430 | 0.2098 | 0.0780 | 0.1005 | 0.1443 | 0.1477 |
| hybrid balanced | 0.1581 | 0.0610 | 0.1684 | 0.1404 | 0.1040 | 0.1655 | 0.5546 | 0.2881 | 0.1168 | 0.1649 | 0.2213 | 0.2611 |
| repeat | 0.2289 | 0.1132 | 0.2630 | 0.1984 | 0.1726 | 0.2576 | 0.7133 | 0.4222 | 0.1639 | 0.2502 | 0.3336 | 0.4259 |

### Repeat-baseline segments (retrospective diagnostic)

| Segment | Orders | NDCG@10 |
|---|---:|---:|
| Warm users (seen in training) | 2,210 | 0.2766 |
| Cold users (no training history) | 291 | 0.1136 |
| Orders containing a repeat item | 2,056 | 0.3052 |
| Orders containing a novel item | 2,113 | 0.2275 |
| Orders with known items | 2,491 | 0.2586 |
| Orders with new items | 264 | 0.2454 |

Repeat-item recall was 0.5249; novel-item recall was 0.0081. Segments may overlap because a basket can contain both repeat and new products.

## Quality and performance

Candidate recall: 0.9918; oracle NDCG@10: 0.9927; zero-candidate orders: 10. Selected repeat metrics across all cutoffs are in the table. Research scoring latency was p50 0.502 ms / p95 0.646 ms / p99 0.857 ms over 2,501 test queries. This is offline Python ranking time, not HTTP latency. Final fitting took 9.84s. The active artifact `python_engine/artifacts/uci-v1.json` is the existing sample artifact; no full-corpus candidate artifact was registered.

## Limits

UCI contains purchases only, so online events, consented behavior, live recommendation attribution, and context-aware quality cannot be inferred. The catalog and historical purchase data do not provide time-varying inventory. Offline/online score parity is unverified. The post-consumption baseline diagnostic must not be reported as a new independent confirmation.
