// Run:  node --test
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path");
const Core = require("../docs/core.js"), { falseAlarms } = require("./false_alarms.js");
const read = f => fs.readFileSync(path.join(__dirname, "../docs/data", f), "utf8");
const dict = Core.parseDictionary(read("dictionary.csv"));
const load = f => Core.validate(Core.parseCSV(read(f)), dict);
const fields = dict.filter(d => d.type === "number" && d.form !== "Enrollment").map(d => d.field);
const sites = dict.find(d => d.field === "site").codes;
const forms = [...new Set(dict.filter(d => fields.includes(d.field)).map(d => d.form))].map(n => ({ name: n, fields: dict.filter(d => d.form === n).map(d => d.field) }));
const ref = JSON.parse(fs.readFileSync(path.join(__dirname, "reference.json")));
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} is not ${b}`);

test("reads quoted cells, doubled quotes and Windows line endings", () => {
  const t = Core.parseCSV('a,b\r\n"x, y","say ""hi"""\r\n\r\n1,\r\n');
  assert.deepEqual(t.columns, ["a", "b"]);
  assert.deepEqual(t.records, [{ a: "x, y", b: 'say "hi"' }, { a: "1", b: "" }]);
});

test("text that a spreadsheet would run as a formula is written as text", () => {
  assert.equal(Core.toCSV(["a"], [["=1+1"], ["-5.2"], ["a,b"]]), "a\n'=1+1\n-5.2\n\"a,b\"\n");
});

test("rejects dates that do not exist", () => {
  assert.equal(Core.toDay("2026-02-30"), null);
  assert.equal(Core.toDay("1970-01-02"), 1);
});

test("statistics match SciPy", () => {
  const rows = load("cohort_clean.csv").rows;
  ref.welch.forEach(r => {
    const g = k => rows.filter(x => x.group === k && x[r.field] !== null).map(x => x[r.field]);
    const a = g("Case"), w = Core.welch(a, g("Comparison"));
    near(w.t, r.t); near(w.df, r.df); near(w.lo, r.lo); near(w.hi, r.hi);
    near(Core.mean(a), r.mean_a); near(Core.sd(a), r.sd_a); near(Core.quantile(a, 0.25), r.q1); near(Core.quantile(a, 0.5), r.median);
  });
  ref.t_cdf.forEach(([t, v, p]) => near(Core.tCDF(t, v), p));
  ref.t_ppf.forEach(([p, v, q]) => near(Core.tQuantile(p, v), q));
  ref.newcombe.forEach(([x1, n1, x2, n2, d, lo, hi]) => {
    const r = Core.propDiff(x1, n1, x2, n2);
    near(r.diff, d); near(r.lo, lo); near(r.hi, hi);
  });
});

test("finds every planted data error, and nothing else", () => {
  const n = Object.fromEntries(load("cohort_with_errors.csv").findings.map(f => [f.kind, f.items.length]));
  assert.deepEqual(n, { duplicate: 3, units: 8, range: 3, code: 2, order: 4 });
  assert.equal(load("cohort_with_errors.csv").rows.length, 600);
  assert.deepEqual(load("cohort_clean.csv").findings, []);
});

test("finds the three planted site problems, and no others", () => {
  const rows = load("cohort_with_errors.csv").rows;
  const flags = Core.siteChecks(rows, fields, sites).filter(c => c.flag).map(c => [c.flag, c.site, c.field]);
  assert.deepEqual(flags.sort(), [["drift", "Calder", "reaction_ms"], ["level", "Fenwick", "motion_mm"]]);
  const calder = Core.siteChecks(rows, ["reaction_ms"], sites).find(c => c.site === "Calder").drift;
  assert.ok(["2026-02", "2026-03", "2026-04"].includes(calder.month), calder.month);
  const gaps = Core.completenessFlags(Core.completeness(rows, forms, sites)).map(c => [c.site, c.form]);
  assert.deepEqual(gaps, [["Dunmore", "Questionnaire"]]);
});

test("raises no site flags on the clean cohort", () => {
  const rows = load("cohort_clean.csv").rows;
  assert.equal(Core.siteChecks(rows, fields, sites).filter(c => c.flag).length, 0);
  assert.equal(Core.completenessFlags(Core.completeness(rows, forms, sites)).length, 0);
});

test("a study with nothing wrong rarely raises a site flag", () => {
  const r = falseAlarms(100, 7);
  assert.ok(r.rate <= 0.12, `${r.rate} of shuffled studies raised a flag`);
});

test("a file with missing columns stops with a clear list", () => {
  const v = Core.validate(Core.parseCSV("participant_id,site\nA,Briar\n"), dict);
  assert.equal(v.ok, false);
  assert.match(v.findings[0].detail, /group, sex, age/);
});
