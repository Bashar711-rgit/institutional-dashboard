"""Write the documented synthetic test datasets (seed=42, 55,878 rows) to CSV files.

Usage:  python scripts/generate_synthetic_data.py [output_dir]
The same generator is used by the backend to seed the demo organisations.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from app.services import synthetic  # noqa: E402

out = Path(sys.argv[1] if len(sys.argv) > 1 else "database/seed")
out.mkdir(parents=True, exist_ok=True)
total = 0
for sector, df in synthetic.generate_all().items():
    path = out / f"synthetic_{sector}.csv"
    df.to_csv(path, index=False, encoding="utf-8")
    total += len(df)
    print(f"{path}: {len(df):,} rows")
print(f"TOTAL: {total:,} rows (expected {synthetic.TOTAL_ROWS:,})")
