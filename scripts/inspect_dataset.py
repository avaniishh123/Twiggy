"""Profile the dataset before trusting it: python -m scripts.inspect_dataset data/twiggy_genie_v1"""

import csv
import json
import sys
from collections import Counter
from pathlib import Path


def key(value) -> str:
    return json.dumps(value, ensure_ascii=False)


def profile(name: str, rows: list[dict]) -> None:
    print(f"\n=== {name}: {len(rows)} rows, {len({r['id'] for r in rows})} unique ids")
    for column in sorted({c for r in rows for c in r}):
        values = [r.get(column) for r in rows]
        types = dict(Counter(type(v).__name__ for v in values))
        empty = sum(v is None or v == "" for v in values)
        flat = [x for v in values for x in (v if isinstance(v, list) else [v])]
        counts = Counter(map(key, flat))
        numbers = [v for v in flat if isinstance(v, (int, float)) and not isinstance(v, bool)]
        if numbers and len(counts) > 12:
            shown = f"min {min(numbers)}, max {max(numbers)}"
        elif len(counts) <= 40:
            shown = ", ".join(f"{v} x{n}" for v, n in counts.most_common())
        else:
            shown = f"{len(counts)} distinct, e.g. " + ", ".join(list(counts)[:3])
        print(f"- {column}: {types}, empty {empty}\n    {shown}")


def main(folder: Path) -> None:
    data = {}
    for name in ("restaurants", "dishes"):
        data[name] = json.loads((folder / f"{name}.json").read_text("utf-8"))
        profile(name, data[name])
        with open(folder / f"{name}.csv", encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f))
        same = [r["id"] for r in rows] == [r["id"] for r in data[name]]
        print(f"  CSV: {len(rows)} rows, same ids in the same order: {same}")
    known = {r["id"] for r in data["restaurants"]}
    per = Counter(d["restaurant_id"] for d in data["dishes"])
    print("\nDishes that point at a missing restaurant:", sum(n for r, n in per.items() if r not in known))
    print("Dishes per restaurant:", dict(Counter(per.values())))
    print("Jain-friendly but not veg:",
          sum(d["jain_friendly"] and d["veg_type"] != "veg" for d in data["dishes"]))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
