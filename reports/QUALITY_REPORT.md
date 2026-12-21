# Historical extract-only quality experiment (superseded for full-corpus results)

This report evaluates the earlier 198-row web extract and is retained for historical context only. It is not the full-data result. Use [`ML_REPORT.md`](ML_REPORT.md) for the complete official UCI archive evaluation and the consumed-test caveats.

## Result
No demonstrated improvement on the original next-basket test. Retain original production model. Context-aware ranking improves development-window NDCG but fails original test; character content and observed-anchor metadata achieve small positive exploratory context test scores.

## Data and protocol
Original real UCI web extract, 198 cleaned rows, 24 invoices, 17 users. Source: Chen, D. (2015), Online Retail, UCI Machine Learning Repository, https://doi.org/10.24432/C5BW33 (CC BY 4.0). Original data page https://archive.ics.uci.edu/dataset/352/online-retail ; extract mirror https://raw.githubusercontent.com/rkharwar-nv/dataset_analysis/main/samples/uci-online-retail-sample.csv . Source and mirror direct DNS resolution failed; no new data ingested. Input SHA-256: be5f05c5aa9006c1647c80689a7a4d1e636689390262da371d5e13fd958e7cd7

Original chronological split: 150/25/23 rows; 19/3/2 invoices. Fit validation on training; fit test on training+validation. Rank entire fitted catalog; unavailable target items count as misses; no negative sampling. Histories updated only after all orders at same timestamp. Original test already exposed by previous experiment, so reuse is exploratory, not a fresh confirmatory test.

Basket context is a separate simulated task: reveal one SKU from a multi-item invoice and predict other items; enumerate every possible anchor and average metrics within invoice, then across invoices. No intra-basket chronology available. Metadata context additionally assumes observed anchor description available at request time (even for previously unseen SKU); candidate catalog and vectorizers remain fitted on earlier data. Test has 22 correlated anchor queries across 2 invoices, not 22 independent orders.

Three development-only expanding-window folds (8->5, 13->4, 17->5 train/eval orders); weighted by number of eligible evaluation orders. They overlap the original validation period and are not independent external tests. All candidate methods use fixed heuristic weights, no tuning against test. Original baseline uses previously validation-selected parameters.

## Results

### next_basket
Validation-selected: original_hybrid
Validation/test orders: 3/2; test candidate recall 0.1364; oracle NDCG@10 0.3568.

| Method | Dev NDCG@10 | Validation NDCG@10 | Test NDCG@10 | Test Recall@10 | Test Hit@10 |
|---|---:|---:|---:|---:|---:|
| original_hybrid | 0.18728 | 0.31213 | 0.00000 | 0.00000 | 0.00000 |
| popularity | 0.13171 | 0.12249 | 0.00000 | 0.00000 | 0.00000 |
| unique_customer_pop | 0.02213 | 0.02208 | 0.00000 | 0.00000 | 0.00000 |
| recent_pop | 0.08705 | 0.00000 | 0.00000 | 0.00000 | 0.00000 |
| coldstart_blend | 0.08515 | 0.00000 | 0.00000 | 0.00000 | 0.00000 |
| char_content | 0.11442 | 0.12226 | 0.00000 | 0.00000 | 0.00000 |
| basket_cosine_shrunk | 0.15363 | 0.25997 | 0.00000 | 0.00000 | 0.00000 |
| user_knn | 0.16618 | 0.18755 | 0.00000 | 0.00000 | 0.00000 |
| adaptive_hybrid | 0.16594 | 0.31019 | 0.00000 | 0.00000 | 0.00000 |
| context_hybrid | 0.16917 | 0.31125 | 0.00000 | 0.00000 | 0.00000 |
| metadata_context | 0.16917 | 0.31125 | 0.00000 | 0.00000 | 0.00000 |

### basket_context
Validation-selected: context_hybrid
Validation/test orders: 2/2; test candidate recall 0.1302; oracle NDCG@10 0.3441.

| Method | Dev NDCG@10 | Validation NDCG@10 | Test NDCG@10 | Test Recall@10 | Test Hit@10 |
|---|---:|---:|---:|---:|---:|
| original_hybrid | 0.20610 | 0.44956 | 0.00000 | 0.00000 | 0.00000 |
| popularity | 0.15096 | 0.17328 | 0.00000 | 0.00000 | 0.00000 |
| unique_customer_pop | 0.02425 | 0.03106 | 0.00000 | 0.00000 | 0.00000 |
| recent_pop | 0.10093 | 0.00000 | 0.00000 | 0.00000 | 0.00000 |
| coldstart_blend | 0.09875 | 0.00000 | 0.00000 | 0.00000 | 0.00000 |
| char_content | 0.12543 | 0.17308 | 0.01007 | 0.01667 | 0.08333 |
| basket_cosine_shrunk | 0.17342 | 0.38995 | 0.00000 | 0.00000 | 0.00000 |
| user_knn | 0.18425 | 0.28069 | 0.00000 | 0.00000 | 0.00000 |
| adaptive_hybrid | 0.18722 | 0.46442 | 0.00000 | 0.00000 | 0.00000 |
| context_hybrid | 0.24138 | 0.46579 | 0.00000 | 0.00000 | 0.00000 |
| metadata_context | 0.22615 | 0.41493 | 0.00511 | 0.00417 | 0.06250 |

## Priorities
1. Import full real dataset and independent timestamped catalog snapshots; report candidate coverage and missing items. 2. Instrument product view, cart, search and purchases with consent; use context for anonymous users. 3. Compare contextual hybrid and character content on fresh future periods, separately by widget. 4. Compare implicit ALS, BPR/EASE and learning-to-rank on larger data; not tested here. 5. Test confidence-weighted blending and diversity via validation then online experiment; no CTR or revenue uplift can be inferred here.

## Reproduce
From package root: `pip install -r requirements.txt`; `python python_engine/quality_experiment.py`; `pytest -q tests/test_ml.py tests/test_quality.py`. Existing train.py and original data included. `--input` accepts source CSV/XLSX/ZIP. Dense matrices make this an exploratory implementation; full-scale runs need memory profiling or sparse top-K replacements. Existing runtime artifact is not changed.

11 Python tests passed. One test initially expected all three validation invoices to be multi-item; corrected to derive eligibility from data (two eligible). See quality_tests.txt.

Methodological references: Sarwar et al. (2001), Item-based collaborative filtering recommendation algorithms, https://archives.iw3c2.org/www10/cdrom/papers/519/index.html ; Cañamares et al. (2020), Offline evaluation options for recommender systems, https://doi.org/10.1007/s10791-020-09371-3 ; Ji et al., A Critical Study on Data Leakage in Recommender System Offline Evaluation, https://arxiv.org/abs/2010.11060 .
