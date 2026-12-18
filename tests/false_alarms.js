// How often does a study with nothing wrong still raise a site alarm?
//
// Starts from the clean synthetic cohort and shuffles which participant's results go with
// which site and visit date, within case and comparison. After that, any difference between
// sites or over time is chance. Counts how many shuffled studies raise at least one flag.
//
// Run:  node tests/false_alarms.js [number of shuffles]
const fs = require("fs"), path = require("path"), Core = require("../docs/core.js");
const read = f => fs.readFileSync(path.join(__dirname, "../docs/data", f), "utf8");

function rng(seed) { // mulberry32
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

function falseAlarms(runs, seed, limits) {
  const dict = Core.parseDictionary(read("dictionary.csv"));
  const rows = Core.validate(Core.parseCSV(read("cohort_clean.csv")), dict).rows.filter(r => r._attended);
  const fields = dict.filter(d => d.type === "number" && d.form !== "Enrollment").map(d => d.field);
  const sites = dict.find(d => d.field === "site").codes, rand = rng(seed);
  const count = { any: 0, level: 0, drift: 0, missing: 0 }, maxDrift = [];
  const forms = [...new Set(dict.filter(d => fields.includes(d.field)).map(d => d.form))].map(n => ({ name: n, fields: dict.filter(d => d.form === n).map(d => d.field) }));
  for (let k = 0; k < runs; k++) {
    const out = [];
    ["Case", "Comparison"].forEach(g => {
      const mine = rows.filter(r => r.group === g), order = mine.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      mine.forEach((r, i) => { const o = { ...r }; fields.forEach(f => { o[f] = mine[order[i]][f]; }); out.push(o); });
    });
    const c = Core.siteChecks(out, fields, sites, limits);
    const d = c.some(x => x.flag === "drift"), l = c.some(x => x.flag === "level");
    const m = Core.completenessFlags(Core.completeness(out, forms, sites), limits).length > 0;
    count.drift += d; count.level += l; count.missing += m; count.any += d || l || m;
    maxDrift.push(Math.max(...c.map(x => x.drift ? Math.abs(x.drift.t) : 0)));
  }
  return { runs, rate: count.any / runs, drift: count.drift / runs, level: count.level / runs, missing: count.missing / runs, drift95: Core.quantile(maxDrift, 0.95), drift975: Core.quantile(maxDrift, 0.975) };
}
module.exports = { falseAlarms };
if (require.main === module) console.log(falseAlarms(Number(process.argv[2]) || 400, 1));
