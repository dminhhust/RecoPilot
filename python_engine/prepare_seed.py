"""Build an idempotent, pseudonymous SQLite demo seed from cleaned UCI purchases."""
import argparse
import hashlib
import json
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "python_engine"))
from train import read_data
from pipeline_v2 import clean_v2

PROCESSED = ROOT / "data" / "processed"


def load_interactions(path: Path):
    if path.suffix.lower() == ".csv":
        preview = pd.read_csv(path, nrows=1)
        if {"time", "item", "invoice", "user", "name", "price", "quantity"} <= set(preview.columns):
            frame = pd.read_csv(path, dtype={"item": str, "invoice": str, "user": str})
            frame["time"] = pd.to_datetime(frame["time"], errors="raise", format="mixed")
            return frame, None
    raw = read_data(path)
    frame, cleaning = clean_v2(raw)
    return frame, cleaning


def write_seed(frame: pd.DataFrame, output: Path):
    frame = frame.sort_values(["time", "invoice", "item"]).reset_index(drop=True)
    products = frame.drop_duplicates("item", keep="last")[["item", "name", "price"]]
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8", newline="") as stream:
        stream.write('{"products":')
        json.dump(products.to_dict("records"), stream, ensure_ascii=False, separators=(",", ":"))
        stream.write(',"events":[')
        for index, row in enumerate(frame.itertuples(index=False)):
            event = {
                "time": row.time.strftime("%Y-%m-%dT%H:%M:%S"),
                "item": str(row.item),
                "invoice": str(row.invoice),
                "user": str(row.user),
                "name": str(row.name),
                "price": float(row.price),
                "quantity": int(row.quantity),
                "id": hashlib.sha256(f"uci:{index}:{row.invoice}:{row.item}".encode()).hexdigest(),
            }
            if index:
                stream.write(",")
            json.dump(event, stream, ensure_ascii=False, separators=(",", ":"))
        stream.write("]}")
    return len(products), len(frame)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, help="Raw ZIP/XLSX/CSV or cleaned interactions CSV")
    parser.add_argument("--output", type=Path, help="Seed JSON path; defaults to a dataset-specific file")
    args = parser.parse_args()
    source = args.input or (PROCESSED / "interactions.csv")
    output = args.output or (
        PROCESSED / "seed.json" if args.input is None else PROCESSED / f"{source.stem}_seed.json"
    )
    frame, cleaning = load_interactions(source)
    products, events = write_seed(frame, output)
    result = {
        "source": str(source),
        "output": str(output),
        "raw_rows": cleaning["raw_rows"] if cleaning else None,
        "clean_rows": events,
        "products": products,
        "pseudonymous_customers": int(frame.user.nunique()),
        "orders": int(frame.invoice.nunique()),
        "timestamps_are_timezone_naive_source_values": True,
    }
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
