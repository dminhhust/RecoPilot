# Exploratory data analysis — full UCI corpus

Source: Chen (2015), UCI Online Retail; archive SHA-256 `f5385cbb54bbebf7196389109c6b0621faab0c304e3702548165e71c84aede8b`.

## Dataset and cleaning

| Measure | Value |
|---|---:|
| Raw records | 541,909 |
| Invalid records removed | 145,572 |
| Duplicate rows removed | 5,187 |
| Ambiguous-order rows removed | 1,583 |
| Clean purchase lines | 389,567 |
| Customers (pseudonymous) | 4,332 |
| Products | 3,658 |
| Orders | 18,372 |
| Observation | 2010-12-01 08:26:00 to 2011-12-09 12:50:00 (373.18 days) |
| Raw missing CustomerID / Description | 135,080 / 1,454 |

![Cleaning and interaction structure](full-data-verification/eda_overview.png)

## Purchase behavior and sparsity

The cleaned customer–item matrix has 265,413 unique pairs and 98.33% sparsity. 65.28% of customers have repeat orders; 23.26% of customer–item pairs repeat. Median customer order count is 2 (75th percentile 5; maximum 205). Median per-item purchase-line count is 48 (75th percentile 134; maximum 2015). Median basket size is 15 lines; maximum 540.

## Chronological evaluation partitions

| Partition | Rows | Customers | Products | Orders | Date range | Sparsity |
|---|---:|---:|---:|---:|---|---:|
| Train | 272,698 | 3,699 | 3,535 | 13,511 | 2010-12-01 08:26:00 – 2011-10-07 15:18:00 | 98.51% |
| Validation | 58,415 | 1,610 | 2,700 | 2,360 | 2011-10-07 15:23:00 – 2011-11-11 12:18:00 | 98.78% |
| Test | 58,454 | 1,553 | 2,632 | 2,501 | 2011-11-11 12:20:00 – 2011-12-09 12:50:00 | 98.76% |

The reserved evaluation candidate audit had 2,501 orders, 2,210 warm orders, 291 cold orders, candidate recall 0.9918, and an oracle NDCG@10 ceiling of 0.9927. Ten orders had zero eligible candidates. The warm/cold split is defined relative to training history; it is not an interaction-volume segment.

The source contains purchases only. It does not support honest view/cart/search context evaluation, current inventory replay, or recommendation attribution. Historical missing IDs and product descriptions are handled by the pipeline; no missing behavior is synthesized. See [data provenance](../data/DATA_SOURCES.md).
