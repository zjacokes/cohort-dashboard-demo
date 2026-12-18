"""Make the synthetic cohort that the demo loads.

Every row is drawn from a random number generator. Nothing here comes from, or is
fitted to, a real study. The script writes two versions of the same cohort:

  docs/data/cohort_clean.csv        the cohort as it should look
  docs/data/cohort_with_errors.csv  the same cohort with known problems planted in it

Because the problems are planted, the tests can check that the dashboard finds them.

Run:  python scripts/make_data.py
"""
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "data"
SEED = 20261217
N = 600
LAST_DAY = pd.Timestamp("2026-11-30")

# site name -> (share of enrolment, month the site opened, counted from January 2025)
SITES = {
    "Ashford": (0.24, 0),
    "Briar": (0.18, 0),
    "Calder": (0.20, 1),
    "Dunmore": (0.16, 2),
    "Elmside": (0.12, 4),
    "Fenwick": (0.10, 5),
}


def make_clean(rng: np.random.Generator) -> pd.DataFrame:
    names = list(SITES)
    site = rng.choice(names, size=N, p=[SITES[s][0] for s in names])
    opened = np.array([SITES[s][1] for s in site])
    start = pd.Timestamp("2025-01-06")
    first = np.array([(start + pd.DateOffset(months=int(m)) - start).days for m in opened])
    total = (LAST_DAY - start).days
    consent = start + pd.to_timedelta((first + rng.random(N) * (total - first)).astype(int), unit="D")

    case = rng.random(N) < 0.55
    female = rng.random(N) < 0.48
    age = np.round(rng.uniform(10, 18, N) - 0.05, 1)

    visit = consent + pd.to_timedelta(rng.integers(7, 46, N), unit="D")
    attended = np.asarray(visit <= LAST_DAY) & (rng.random(N) < 0.94)

    symptom = np.where(case, rng.normal(31, 9, N), rng.normal(12, 6, N))
    sleep = np.where(case, rng.normal(7.4, 1.0, N), rng.normal(7.9, 0.9, N))
    reaction = 520 - 14 * (age - 14) + 25 * case + rng.normal(0, 75, N)
    accuracy = rng.normal(88, 6, N) - 2 * case
    motion = np.exp(rng.normal(-1.6, 0.45, N)) + 0.03 * case

    df = pd.DataFrame({
        "participant_id": [f"SYN-{i:04d}" for i in range(1, N + 1)],
        "site": site,
        "group": np.where(case, "Case", "Comparison"),
        "sex": np.where(female, "Female", "Male"),
        "age": age,
        "consent_date": consent,
        "visit_date": pd.Series(visit).where(attended),
        "symptom_score": np.clip(np.round(symptom), 0, 60),
        "sleep_hours": np.clip(np.round(sleep, 1), 3, 13),
        "reaction_ms": np.clip(np.round(reaction), 200, 1200),
        "accuracy_pct": np.clip(np.round(accuracy, 1), 45, 100),
        "motion_mm": np.clip(np.round(motion, 2), 0.02, 2.5),
    }).sort_values("consent_date", kind="stable").reset_index(drop=True)
    df["participant_id"] = [f"SYN-{i:04d}" for i in range(1, N + 1)]

    measures = ["symptom_score", "sleep_hours", "reaction_ms", "accuracy_pct", "motion_mm"]
    df.loc[df["visit_date"].isna(), measures] = np.nan
    # Ordinary, scattered missingness: about the same at every site.
    df.loc[rng.random(N) < 0.05, "symptom_score"] = np.nan
    df.loc[rng.random(N) < 0.10, "sleep_hours"] = np.nan
    df.loc[rng.random(N) < 0.06, ["reaction_ms", "accuracy_pct"]] = np.nan
    df.loc[rng.random(N) < 0.13, "motion_mm"] = np.nan
    return df


def plant_errors(clean: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    df = clean.copy()

    def pick(mask, n):
        return rng.choice(df.index[mask], size=n, replace=False)

    # 1. Calder replaced its testing tablets in March 2026. Times read 110 ms slow after that.
    m = (df.site == "Calder") & (df.visit_date >= "2026-03-01") & df.reaction_ms.notna()
    df.loc[m, "reaction_ms"] += 110
    # 2. Fenwick's scans show more head movement than everyone else's, from the start.
    m = (df.site == "Fenwick") & df.motion_mm.notna()
    df.loc[m, "motion_mm"] = (df.loc[m, "motion_mm"] + 0.14).round(2)
    # 3. Dunmore has not been returning questionnaires.
    m = (df.site == "Dunmore") & df.symptom_score.notna()
    df.loc[pick(m, int(m.sum() * 0.35)), "symptom_score"] = np.nan
    # 4. Briar typed some reaction times in seconds.
    i = pick((df.site == "Briar") & df.reaction_ms.notna(), 8)
    df.loc[i, "reaction_ms"] = (df.loc[i, "reaction_ms"] / 1000).round(3)
    # 5. A few ages that cannot be right for a 10 to 17 study.
    df.loc[pick(df.visit_date.notna(), 3), "age"] = [1.4, 61.0, 3.5]
    # 6. Visits dated before consent.
    i = pick(df.visit_date.notna() & (df.site != "Calder"), 4)
    df.loc[i, "visit_date"] = df.loc[i, "consent_date"] - pd.to_timedelta(rng.integers(3, 30, 4), unit="D")
    # 7. A sex code the dictionary does not define.
    df.loc[pick(df.visit_date.notna(), 2), "sex"] = "9"
    # 8. Three participants exported twice.
    return pd.concat([df, df.loc[pick(df.visit_date.notna(), 3)]], ignore_index=True)


def write(df: pd.DataFrame, name: str) -> None:
    out = df.copy()
    for c in ("consent_date", "visit_date"):
        out[c] = out[c].dt.strftime("%Y-%m-%d")
    for c in ("symptom_score",):
        out[c] = out[c].map(lambda v: "" if pd.isna(v) else f"{v:.0f}")
    out["reaction_ms"] = out["reaction_ms"].map(lambda v: "" if pd.isna(v) else f"{v:g}")
    out.to_csv(OUT / name, index=False, lineterminator="\n")


def bundle() -> None:
    """Copy the CSVs into a script, so the page also opens straight from a folder."""
    import json

    files = {p.name: p.read_text() for p in sorted(OUT.glob("*.csv"))}
    (ROOT / "docs" / "sample-data.js").write_text(
        "// Made by scripts/make_data.py from docs/data. Do not edit by hand.\n"
        "var SAMPLE_FILES = " + json.dumps(files, indent=0) + ";\n"
    )


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    clean = make_clean(np.random.default_rng(SEED))
    write(clean, "cohort_clean.csv")
    write(plant_errors(clean, np.random.default_rng(SEED + 1)), "cohort_with_errors.csv")
    bundle()
    print(f"Wrote {len(clean)} synthetic participants to {OUT}")
