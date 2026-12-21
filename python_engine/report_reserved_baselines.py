"""Report fixed baselines on an already-consumed holdout; never selects or registers a model.

This is a descriptive extension of the one-time reserved test in pipeline_v2. Its
output is not fresh confirmation and must not be used for model selection.
"""
import argparse
import json
from pathlib import Path

import pandas as pd

from pipeline_v2 import MODELS, audit, candidate_catalog, checksum, clean_v2, evaluate_v2, fit_v2
from train import read_data, split

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=ROOT / "data/raw/online_retail.zip")
    parser.add_argument(
        "--output",
        type=Path,
        default=ROOT / "reports/full-data-verification/test_baseline_diagnostic.json",
    )
    args = parser.parse_args()

    raw = read_data(args.input)
    cleaned, cleaning = clean_v2(raw)
    train, validation, test = split(cleaned)
    development = pd.concat([train, validation])
    catalog = candidate_catalog(development)
    model = fit_v2(development, catalog)
    fixed = {
        "random": None,
        "popularity": MODELS["popularity"],
        "content": MODELS["content"],
        "collaborative": MODELS["collaborative"],
        "hybrid_balanced": MODELS["hybrid_balanced"],
        "repeat": MODELS["repeat"],
    }
    metrics, elapsed = evaluate_v2(model, test, fixed)
    for result in metrics.values():
        result.pop("user_scores", None)
    coverage = audit(development, test, catalog)
    report = {
        "classification": "descriptive extension of an already-consumed reserved holdout",
        "fresh_confirmation": False,
        "used_for_model_selection": False,
        "registered_or_promoted_artifact": False,
        "source_sha256": checksum(args.input),
        "cleaning": cleaning,
        "test_period": {
            "start": str(test.time.min()),
            "end": str(test.time.max()),
            "rows": len(test),
            "orders": int(test.invoice.nunique()),
            "users": int(test.user.nunique()),
        },
        "fit_period_end": str(development.time.max()),
        "catalog_mode": "historical purchase proxy; no independent as-of catalog snapshot",
        "candidate_audit": coverage,
        "evaluation_seconds": elapsed,
        "metrics": metrics,
        "limitations": [
            "The test period was already scored once for the selected model and its development baseline.",
            "These fixed, predeclared models are reported descriptively; no parameters or model choices were changed from these results.",
            "This dataset contains purchases only, so context-aware view/cart/search performance is unavailable.",
            "Model/runtime score parity was not evaluated.",
        ],
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf-8")
    print(json.dumps({
        "output": str(args.output),
        "fresh_confirmation": report["fresh_confirmation"],
        "test_period": report["test_period"],
        "selected_metrics": {
            name: {
                key: result[key]
                for key in ("precision@5", "recall@5", "ndcg@5", "precision@10", "recall@10", "ndcg@10", "hit@10", "mrr@10", "precision@20", "recall@20", "ndcg@20", "catalog_coverage@10")
            }
            for name, result in metrics.items()
        },
    }, indent=2))


if __name__ == "__main__":
    main()
