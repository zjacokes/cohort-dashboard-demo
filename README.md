# Multi-site cohort monitor

A working demo of a research data dashboard. It reads a study's data file, finds problems, compares sites, tracks missing data and summarizes the groups.

**[Try it in your browser](https://zjacokes.github.io/cohort-dashboard-demo/)**

All data are synthetic. The sample is a made-up study of 600 people at six clinics. Every row comes from a random number generator in [`scripts/make_data.py`](scripts/make_data.py), and nothing is copied from, or fitted to, a real study.

## Why I built it

I run data systems for a multi-site clinical study. Most of the value of a dashboard there comes from catching a problem while a site can still fix it. The dashboard I built for work is tied to that study and its data, so this is a separate demo of the same kind of tool.

## What it does

- **Checks the file** against a data dictionary: missing columns, duplicate participants, impossible values, unknown codes, unreadable dates, visits before consent, and values that look like the wrong unit.
- **Compares sites** on every measure, and looks for the month when a site's results shifted.
- **Tracks missing data** by site and form, counting only people who have had their visit.
- **Explores the cohort** with filters for site, group, sex and age.
- **Summarizes cases and comparisons** with 95% confidence intervals, and exports the tables.

Everything runs in the browser. There is no server, and a file you open isn't uploaded.

## Can you trust the checks?

I planted known errors in the sample so that the tests can confirm the page finds them.

| Planted problem | Found |
| --- | --- |
| One site's reaction times slow by 110 ms after new tablets in March 2026 | Yes, dated to March 2026 |
| One site's scans show more head movement throughout | Yes |
| One site stops returning many questionnaires | Yes |
| 3 duplicates, 8 values in the wrong unit, 3 impossible ages, 2 unknown codes, 4 visits before consent | All 20, with nothing else listed |

**False alarms.** I shuffled the clean sample 1,000 times so that any difference between sites was chance. 5.5% of those studies raised at least one site flag. Run `node tests/false_alarms.js 1000` to repeat it.

**What it can miss.** The limits are strict because the page runs dozens of checks at once. With about 50 visits before and after a change, a shift has to be about one standard deviation to be flagged reliably. An 80 ms tablet shift went unflagged when I tried it.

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
