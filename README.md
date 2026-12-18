# Multi-site cohort monitoring dashboard

[Launch the interactive demo](https://zjacokes.github.io/cohort-dashboard-demo/)

I manage data collection and quality control for a multi-site clinical
research study at UVA. One of the recurring problems in that job is
that a change in how a site collects data can go unnoticed for months.
By the time someone begins an analysis, it may be too late to do
anything about it.

I built a dashboard for our research staff to monitor collection
progress, investigate missing assessments, and generate cohort
summaries independently. This repository contains a standalone
demonstration of that workflow using a synthetic cohort of 600
participants across six fictional research sites.

All processing takes place locally in the browser. The demo requires
no installation or backend server.

## Purpose?

I run data systems for a multi-site clinical study. Most of the value of a dashboard there comes from catching problems while it's fixable. The dashboard I built for work is tied to that study and its data, so this is a separate demo of the same kind of tool.

## Exploring the demo

The dashboard opens with a dataset containing several deliberately
introduced problems. For example, Calder switched tablets in March
2026, introducing a 110 ms increase in recorded reaction times.
Dunmore stopped returning a substantial proportion of its
questionnaires, and Fenwick consistently recorded higher head motion
during MRI acquisition.

Select any of the alerts to inspect the underlying records or site
comparisons. Switching to the clean dataset removes the planted
errors while retaining the same underlying cohort.

## Validation

I generated two versions of the same synthetic cohort, one clean
and one containing surreptitious data entry errors and site-level effects.
The automated tests compare the dashboard's findings against those
known errors and check the statistical calculations against SciPy.

| Sneaky problem | Found |
| --- | --- |
| One site's reaction times slow by 110 ms after new tablets in March 2026 | Yes, dated to March 2026 |
| One site's scans show more head movement throughout | Yes |
| One site stops returning many questionnaires | Yes |
| 3 duplicates, 8 values in the wrong unit, 3 impossible ages, 2 unknown codes, 4 visits before consent | All 20, with nothing else listed |

### False-positive rate

The dashboard evaluates multiple measures across six sites and
searches for potential changes over time. I wanted to know how
often this would flag a site in the absence of a systematic problem.

I permuted the measurement data within diagnostic groups 1,000
times, preserving the original enrollment structure and visit
dates. At least one site-level alert was raised in 5.5% of the
permuted datasets.

    node tests/false_alarms.js 1000

### Sensitivity

The detection thresholds favor specificity. In the sample dataset,
the dashboard identified a 110 ms reaction-time shift but missed
an 80 ms shift under otherwise similar conditions.

Other limits:

- Values that fail a check are treated as missing. The page never corrects them, because the source record has to decide.
- Site comparisons adjust for group, but not for age or sex.
- Confidence intervals treat participants as independent and don't adjust for site.

## Run it yourself

Open `docs/index.html`. There is nothing to install.

```bash
node --test                      # run the tests (Node 20 or later)
python scripts/make_data.py      # remake the synthetic data (needs numpy and pandas)
python tests/make_reference.py   # remake the reference statistics (needs scipy)
```

## Files

| File | What it holds |
| --- | --- |
| `docs/core.js` | File checks, statistics and site checks |
| `docs/app.js` | The page: charts, filters and downloads |
| `docs/data/` | The synthetic data and the data dictionary |
| `scripts/make_data.py` | The data generator, including the planted errors |
| `tests/` | Tests, with statistics compared against SciPy |

## License

MIT
