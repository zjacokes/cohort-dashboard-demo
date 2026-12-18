"""Reference answers for tests/core.test.js, from SciPy and statsmodels-style formulas.

Run:  python tests/make_reference.py   (needs numpy, pandas, scipy)
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd
from scipy import stats

HERE = Path(__file__).resolve().parent
df = pd.read_csv(HERE.parent / "docs" / "data" / "cohort_clean.csv")
out = {"welch": [], "t_cdf": [], "t_ppf": [], "newcombe": []}

for f in ["symptom_score", "sleep_hours", "reaction_ms", "accuracy_pct", "motion_mm"]:
    a, b = (df.loc[df.group == g, f].dropna() for g in ("Case", "Comparison"))
    r = stats.ttest_ind(a, b, equal_var=False)
    ci = r.confidence_interval(0.95)
    out["welch"].append(dict(field=f, t=r.statistic, df=r.df, lo=ci.low, hi=ci.high,
                             mean_a=a.mean(), sd_a=a.std(), q1=a.quantile(.25), median=a.median()))
for t, v in [(-3.2, 4), (0.4, 11.5), (2.1, 60), (5, 250.3)]:
    out["t_cdf"].append([t, v, stats.t.cdf(t, v)])
for p, v in [(0.975, 3), (0.975, 48.7), (0.9, 400)]:
    out["t_ppf"].append([p, v, stats.t.ppf(p, v)])


def wilson(x, n):
    ci = stats.binomtest(x, n).proportion_ci(0.95, method="wilson")
    return x / n, ci.low, ci.high


for x1, n1, x2, n2 in [(56, 70, 48, 80), (9, 10, 3, 10), (0, 25, 4, 30), (160, 330, 131, 270)]:
    p1, l1, u1 = wilson(x1, n1)
    p2, l2, u2 = wilson(x2, n2)
    d = p1 - p2
    out["newcombe"].append([x1, n1, x2, n2, d, d - np.hypot(p1 - l1, u2 - p2), d + np.hypot(u1 - p1, p2 - l2)])

(HERE / "reference.json").write_text(json.dumps(out, indent=1) + "\n")
