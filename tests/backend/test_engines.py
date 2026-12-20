"""Unit tests for the pandas engines and the synthetic data generator (no web layer)."""
import pandas as pd
import pytest

from app.services import analytics, importer, quality, synthetic


def test_synthetic_counts_match_thesis():
    assert synthetic.TOTAL_ROWS == 55878
    for sector, meta in synthetic.SECTORS.items():
        assert len(synthetic.generate(sector)) == meta["rows"]


def test_synthetic_is_deterministic():
    a = synthetic.generate("education")
    b = synthetic.generate("education")
    pd.testing.assert_frame_equal(a, b)


@pytest.mark.parametrize("sector", list(synthetic.SECTORS))
def test_quality_detects_injected_defects(sector):
    df = synthetic.generate(sector)
    p = importer.parse_file(df.to_csv(index=False).encode(), f"{sector}.csv", max_mb=100)
    q = quality.analyze(p.raw, p.typed, p.dtypes, p.parse_failures)
    assert q["rows"] == len(df)
    assert q["duplicate_rows"] >= int(0.009 * len(df))
    assert q["missing_cells"] > 0
    assert q["outliers"] > 0
    assert 90 <= q["score"] <= 100


def test_type_inference_variants():
    csv = "n,d,c,b,t\n1,2025-01-01,x,yes,alpha one\n2,2025-01-02,y,no,beta two\n3,2025-01-03,x,yes,gamma three\n"
    p = importer.parse_file(csv.encode(), "t.csv")
    assert p.dtypes == {"n": "numeric", "d": "datetime", "c": "category", "b": "boolean", "t": "category"}


def test_arabic_numbers_and_cp1256():
    csv = "القيمة,الفئة\n١٢,أ\n٣٠,ب\n".encode("cp1256", errors="ignore")
    p = importer.parse_file(csv, "a.csv")
    assert list(p.typed.columns) == ["القيمة", "الفئة"]


def test_type_mismatch_counted_as_inconsistency():
    rows = "\n".join(f"{i}" for i in range(1, 60)) + "\nabc"
    p = importer.parse_file(("v\n" + rows).encode(), "m.csv")
    q = quality.analyze(p.raw, p.typed, p.dtypes, p.parse_failures)
    assert p.dtypes["v"] == "numeric"
    assert any(c["check"] == "type_mismatch" and c["count"] == 1 for c in q["consistency_checks"])


def test_period_helpers():
    df = pd.DataFrame({"d": pd.to_datetime(["2025-01-01", "2025-06-15", "2025-12-31"]), "v": [1, 2, 3]})
    s, e = analytics.period_bounds(df, "d", "quarter")
    assert (str(s.date()), str(e.date())) == ("2025-10-01", "2025-12-31")
    pf, pt = analytics.previous_range("2025-03-01", "2025-03-31")
    assert (str(pf.date()), str(pt.date())) == ("2025-01-29", "2025-02-28")


def test_kpi_status_directions():
    assert analytics.kpi_status(10, 12, 18, "lower_better") == "on_target"
    assert analytics.kpi_status(20, 12, 18, "lower_better") == "critical"
    assert analytics.kpi_status(4.1, 4.2, 4.0, "higher_better") == "below_target"
    assert analytics.kpi_status(None, 1, 1, "higher_better") == "no_data"
