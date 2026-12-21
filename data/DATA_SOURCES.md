# Data sources and transformations

## Authoritative source

Chen, D. (2015). *Online Retail* [Dataset]. UCI Machine Learning Repository, dataset 352. [Dataset page](https://archive.ics.uci.edu/dataset/352/online-retail), [DOI 10.24432/C5BW33](https://doi.org/10.24432/C5BW33). The source is a UK online retailer's transaction history from 2010-12-01 through 2011-12-09. UCI reports 541,909 instances. The archive member is `Online Retail.xlsx`.

- Official archive URL: `https://archive.ics.uci.edu/static/public/352/online+retail.zip`
- Local raw copy: `data/raw/online_retail.zip`
- SHA-256: `f5385cbb54bbebf7196389109c6b0621faab0c304e3702548165e71c84aede8b`
- Archive size: 23,715,478 bytes; ZIP integrity check passed.
- Acquired/reconciled: 2026-12-05 (Asia/Saigon). The archived file timestamp and pipeline run timestamp disagree, so no exact time is asserted.
- License: Creative Commons Attribution 4.0 International. See [DATA_LICENSES.md](DATA_LICENSES.md) and [provenance.json](provenance.json).

## Cleaning and evaluation inputs

The reproducible v2 cleaning report records 541,909 raw rows, 145,572 invalid rows, 5,187 duplicate rows, 1,583 rows excluded from ambiguous orders, and 389,567 retained purchase-line records. Raw missing values included 135,080 `CustomerID` and 1,454 `Description` values. The cleaned data contains 4,332 pseudonymous customers, 3,658 products and 18,372 invoices over 373.18 days.

Cleaning removes cancellations/returns, non-product codes, invalid or non-positive price/quantity, missing customer IDs, exact duplicate rows, and orders that cross the chronological split boundary. These counts and the split definitions are in [the full-data pipeline report](../reports/full-data-verification/f5385cbb54bbebf7/report.json). Raw data is preserved; the pipeline creates clean evaluation snapshots separately.

## Demonstration seed

`data/processed/full_uci_seed.json` was generated from the official archive by `python_engine/prepare_seed.py`. A dedicated, idempotently seeded database is `data/full_uci_demo.sqlite` (store ID `uci-demo-store`), with 3,658 products, 389,567 historical purchase events and 4,332 profiles. The second seed run returned the same counts.

Each cleaned source line is represented as a historical purchase event with quantity and source unit price metadata. Profiles have consent disabled. The source has no product views, carts, searches, recommendation impressions or recommendation-attributed orders. Those interactions are not invented. `stock=100`, category `Uncategorized`, and the last observed cleaned price per product are demo defaults, not historical facts. No source product images are provided. The bundled smaller `data/processed/seed.json` remains a distinct sample fixture and is not the full-corpus seed.

The earlier manually transcribed `data/raw/uci_web_extract.txt` remains preserved for historical reproducibility; it is superseded for full-corpus analysis. Optional REES46/Kaggle behavior data was not acquired or used.
