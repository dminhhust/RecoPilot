# Quality pipeline v2: full-data run

## Policy

The pipeline separates data/methodology readiness from recommendation quality. Data gates cover source size/coverage, period, orders, users, warm orders and shared interactions. Recommendation scores are measurements, not completion gates. Model selection uses rolling chronological development folds and fixed baselines; the final chronological period is reserved and scored once. A distinct candidate must beat the development baseline before it can be recorded. Offline candidates are not automatically deployed.

The arbitrary `NDCG@10 > 0.8` gate was removed from data, development and final-test control flow.

## Data and methodology

- UCI Online Retail official archive; SHA-256 `f5385cbb54bbebf7196389109c6b0621faab0c304e3702548165e71c84aede8b`.
- Raw/clean rows: 541,909 / 389,567. Cleaned dataset: 4,332 customers, 3,658 products, 18,372 orders across 373.18 days.
- Chronological 70/15/15 target with timestamp and invoice integrity. Exact boundaries and cleaning counters are in `reports/full-data-verification/f5385cbb54bbebf7/report.json`.
- Candidates include random, popularity, content, collaborative, basket, repeat, user-KNN and hybrid variants. The full eligible catalog is scored; absent targets count as misses. Same-timestamp orders do not update each other's history.
- Catalog availability is proxied by historical purchases, not an independent as-of inventory snapshot. UCI contains purchases only, so view/cart/search contextual quality is not measurable.

## Executed outcome

Status `FRESH_TEST_COMPLETED_BASELINE_RETAINED`; `quality_threshold: null`. Validation selected `repeat`; the development baseline was also `repeat` (NDCG@10 0.245084). It tied the baseline, so no candidate was registered and the active `uci-v1` artifact was unchanged.

The single reserved test covered 2,501 orders and 1,553 customers from 2011-11-11 12:20 through 2011-12-09 12:50. Repeat NDCG@10 was 0.257594 with 0.0 delta vs the same baseline; paired user-cluster 95% CI for delta was [0, 0]. Candidate recall was 0.9918, oracle NDCG@10 0.9927, with 10 zero-candidate orders. Runtime parity between Python research ranking and the online service remains unverified.

The six-baseline diagnostic in `test_baseline_diagnostic.json` re-evaluates fixed models on this already-consumed holdout. It did not select a model or update an artifact and is not fresh confirmation. Do not reset the ledger or present it as independent evidence.

See [ML_REPORT.md](../reports/ML_REPORT.md), `loop_report.json`, hashed snapshot `report.json` and `test_ledger.json` for metrics and provenance.
