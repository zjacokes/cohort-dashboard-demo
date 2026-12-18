/* Data checks and statistics for the cohort monitor.
 *
 * No page code in this file: every function takes plain values and returns plain
 * values, so tests/core.test.js can run it in Node against reference results.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /* ---------- Reading files ---------- */

  // CSV with quoted fields, doubled quotes and either kind of line ending.
  function parseCSV(text) {
    const rows = [];
    let row = [], cell = "", quoted = false;
    const s = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") {
        if (c === "\r" && s[i + 1] === "\n") i++;
        row.push(cell); rows.push(row); row = []; cell = "";
      } else cell += c;
    }
    if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
    const body = rows.filter(r => r.some(v => v.trim() !== ""));
    if (!body.length) return { columns: [], records: [] };
    const columns = body[0].map(v => v.trim());
    const records = body.slice(1).map(r => {
      const o = {};
      columns.forEach((c, j) => { o[c] = (r[j] === undefined ? "" : r[j]).trim(); });
      return o;
    });
    return { columns, records };
  }

  function parseDictionary(text) {
    return parseCSV(text).records.map(d => ({
      field: d.field, label: d.label, form: d.form, type: d.type, unit: d.unit,
      min: d.min === "" ? null : Number(d.min),
      max: d.max === "" ? null : Number(d.max),
      codes: d.codes ? d.codes.split("|") : [],
      required: d.required === "yes"
    }));
  }

  // Cells that start with = + - @ can run as formulas in a spreadsheet, so mark them as text,
  // except plain negative numbers and this page's own "-0.1 (-0.4 to 0.3)" intervals.
  function toCSV(header, rows) {
    const q = v => {
      let t = v === null || v === undefined ? "" : String(v);
      if (/^[=+\-@]/.test(t) && !/^-[\d.]+( points)?( \(-?[\d.]+ to -?[\d.]+\))?$/.test(t)) t = "'" + t;
      return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    return [header, ...rows].map(r => r.map(q).join(",")).join("\n") + "\n";
  }

  function toDay(text) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (!m) return null;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
    return new Date(t).toISOString().slice(0, 10) === text ? t / 86400000 : null;
  }

  /* ---------- Checking files ---------- */

  // Returns typed rows plus a list of findings. A value that fails a check is set to
  // missing and listed. It is never corrected, because the source record has to decide.
  function validate(table, dict) {
    const findings = [];
    const missingCols = dict.filter(d => d.required && !table.columns.includes(d.field));
    if (missingCols.length) {
      return {
        ok: false, rows: [], findings: [{
          kind: "columns", level: "stop", title: "The file is missing columns this page needs",
          detail: missingCols.map(d => d.field).join(", "), items: []
        }]
      };
    }
    const add = (kind, title, action, items) => {
      if (items.length) findings.push({ kind, level: "fix", title, detail: action, items });
    };
    const idField = dict.find(d => d.type === "id").field;

    const seen = new Set(), dup = [], noId = [], kept = [];
    table.records.forEach((r, i) => {
      const id = r[idField];
      if (!id) noId.push({ id: "(row " + (i + 2) + ")", field: idField, value: "blank" });
      else if (seen.has(id)) dup.push({ id, field: idField, value: "repeated in row " + (i + 2) });
      else { seen.add(id); kept.push(r); }
    });

    const bad = { number: [], range: [], code: [], date: [] };
    const rows = kept.map(r => {
      const o = { _raw: r };
      dict.forEach(d => {
        const v = r[d.field];
        const item = { id: r[idField], field: d.field, label: d.label, value: v };
        o[d.field] = null;
        if (v === "") return;
        if (d.type === "number") {
          const x = Number(v);
          if (!Number.isFinite(x)) bad.number.push(item);
          else if ((d.min !== null && x < d.min) || (d.max !== null && x > d.max)) bad.range.push(item);
          else o[d.field] = x;
        } else if (d.type === "category") {
          if (d.codes.includes(v)) o[d.field] = v; else bad.code.push(item);
        } else if (d.type === "date") {
          const t = toDay(v);
          if (t === null) bad.date.push(item); else o[d.field] = t;
        } else o[d.field] = v;
      });
      return o;
    });

    // Out-of-range values that would fit if multiplied by 1000 look like a unit mix-up.
    const units = [], range = [];
    bad.range.forEach(it => {
      const d = dict.find(x => x.field === it.field), y = Number(it.value) * 1000;
      (Number(it.value) < d.min && y >= d.min && y <= d.max && d.unit === "ms" ? units : range).push(it);
    });

    // A visit cannot come before consent. Which date is wrong is unknown, so the visit date is dropped.
    const order = [];
    rows.forEach(o => {
      if (o.visit_date !== null && o.consent_date !== null && o.visit_date < o.consent_date) {
        order.push({ id: o[idField], field: "visit_date", label: "Visit date", value: o._raw.visit_date + ", consent " + o._raw.consent_date });
        o.visit_date = null;
        o._hadVisit = true;
      }
    });

    add("duplicate", "Participants appear more than once", "First row kept, later rows left out.", dup);
    add("noid", "Rows have no participant ID", "Rows left out.", noId);
    add("units", "Reaction times look like seconds, not milliseconds", "Treated as missing until the site confirms.", units);
    add("range", "Values fall outside the allowed range", "Treated as missing.", range);
    add("code", "Codes are not in the data dictionary", "Treated as missing.", bad.code);
    add("number", "Text appears where a number belongs", "Treated as missing.", bad.number);
    add("date", "Dates cannot be read", "Treated as missing. Expected YYYY-MM-DD.", bad.date);
    add("order", "Visits are dated before consent", "Visit date treated as missing.", order);

    rows.forEach(o => { o._attended = o.visit_date !== null || !!o._hadVisit; });
    return { ok: true, rows, findings, rowsRead: table.records.length };
  }

  /* ---------- Statistics ---------- */

  const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  function variance(a) { const m = mean(a); return a.reduce((s, x) => s + (x - m) * (x - m), 0) / (a.length - 1); }
  const sd = a => Math.sqrt(variance(a));
  function quantile(a, p) {
    const s = [...a].sort((x, y) => x - y), h = (s.length - 1) * p, i = Math.floor(h);
    return s[i] + (h - i) * ((s[i + 1] === undefined ? s[i] : s[i + 1]) - s[i]);
  }

  function logGamma(x) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
    let t = x + 5.5, s = 1.000000000190015;
    t -= (x + 0.5) * Math.log(t);
    for (let j = 0; j < 6; j++) s += c[j] / (x + 1 + j);
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  // Regularized incomplete beta function, by continued fraction.
  function incBeta(a, b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    if (x > (a + 1) / (a + b + 2)) return 1 - incBeta(b, a, 1 - x);
    const tiny = 1e-300;
    let c = 1, d = 1 - (a + b) * x / (a + 1);
    d = 1 / (Math.abs(d) < tiny ? tiny : d);
    let h = d;
    for (let m = 1; m <= 300; m++) {
      let n = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
      d = 1 + n * d; d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + n / c; if (Math.abs(c) < tiny) c = tiny;
      h *= d * c;
      n = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
      d = 1 + n * d; d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + n / c; if (Math.abs(c) < tiny) c = tiny;
      h *= d * c;
      if (Math.abs(d * c - 1) < 1e-14) break;
    }
    return front * h / a;
  }
  function tCDF(t, df) {
    const p = incBeta(df / 2, 0.5, df / (df + t * t)) / 2;
    return t > 0 ? 1 - p : p;
  }
  function tQuantile(p, df) {
    let lo = 0, hi = 1000;
    for (let i = 0; i < 200; i++) { const m = (lo + hi) / 2; if (tCDF(m, df) < p) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }

  // Difference in means (a minus b) with Welch's 95% interval.
  function welch(a, b) {
    if (a.length < 2 || b.length < 2) return null;
    const va = variance(a) / a.length, vb = variance(b) / b.length, se = Math.sqrt(va + vb);
    const diff = mean(a) - mean(b);
    if (!(se > 0)) return null;
    const df = (va + vb) ** 2 / (va * va / (a.length - 1) + vb * vb / (b.length - 1));
    const half = tQuantile(0.975, df) * se;
    return { diff, se, df, t: diff / se, lo: diff - half, hi: diff + half };
  }

  // Difference in proportions with Newcombe's 95% interval (hybrid score, method 10).
  function propDiff(x1, n1, x2, n2) {
    if (!n1 || !n2) return null;
    const z = 1.959963984540054;
    const w = (x, n) => {
      const p = x / n, d = 1 + z * z / n, m = p + z * z / (2 * n), r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
      return [p, (m - r) / d, (m + r) / d];
    };
    const [p1, l1, u1] = w(x1, n1), [p2, l2, u2] = w(x2, n2), diff = p1 - p2;
    return {
      diff,
      lo: diff - Math.sqrt((p1 - l1) ** 2 + (u2 - p2) ** 2),
      hi: diff + Math.sqrt((u1 - p1) ** 2 + (p2 - l2) ** 2)
    };
  }

  /* ---------- Site checks ---------- */

  const monthOf = day => new Date(day * 86400000).toISOString().slice(0, 7);

  // Values with the case/comparison difference removed, so that a site that enrols
  // more cases does not look unusual for that reason alone.
  function residuals(rows, field) {
    const use = rows.filter(r => r[field] !== null && r.site && r.group);
    const g = {};
    use.forEach(r => { (g[r.group] = g[r.group] || []).push(r[field]); });
    const centre = {};
    Object.keys(g).forEach(k => { centre[k] = mean(g[k]); });
    const all = use.length ? mean(use.map(r => r[field])) : 0;
    return use.map(r => ({ site: r.site, day: r.visit_date, value: r[field] - centre[r.group] + all }));
  }

  // Each site and measure gets two checks: is the site different from the others, and did
  // it change partway through? The limits are strict because the page runs many checks at
  // once. tests/false_alarms.js measures how often a clean study still raises a flag.
  const LIMITS = { level: 3.5, drift: 4.5, minSide: 12, minShift: 0.3, missing: 3.5, missingGap: 0.1 };

  function bestSplit(points, minSide) {
    const p = points.filter(d => d.day !== null).sort((a, b) => a.day - b.day);
    const months = [...new Set(p.map(d => monthOf(d.day)))];
    let best = null;
    months.slice(1).forEach(m => {
      const a = p.filter(d => monthOf(d.day) < m).map(d => d.value);
      const b = p.filter(d => monthOf(d.day) >= m).map(d => d.value);
      if (a.length < minSide || b.length < minSide) return;
      const w = welch(b, a);
      if (w && (!best || Math.abs(w.t) > Math.abs(best.t))) best = { ...w, month: m, before: mean(a), after: mean(b), nBefore: a.length, nAfter: b.length };
    });
    return best;
  }

  function siteChecks(rows, fields, sites, limits) {
    const L = limits || LIMITS, out = [];
    fields.forEach(f => {
      const pts = residuals(rows, f);
      if (pts.length < 2 * L.minSide) return;
      const scale = sd(pts.map(p => p.value));
      sites.forEach(s => {
        const mine = pts.filter(p => p.site === s), rest = pts.filter(p => p.site !== s);
        if (mine.length < L.minSide || rest.length < L.minSide) return;
        const drift = bestSplit(mine, L.minSide);
        const level = welch(mine.map(p => p.value), rest.map(p => p.value));
        const isDrift = !!drift && Math.abs(drift.t) >= L.drift && Math.abs(drift.diff) / scale >= L.minShift;
        const isLevel = !!level && Math.abs(level.t) >= L.level && Math.abs(level.diff) / scale >= L.minShift;
        out.push({ field: f, site: s, n: mine.length, drift, level, flag: isDrift ? "drift" : isLevel ? "level" : null });
      });
    });
    return out;
  }

  /* ---------- Completeness ---------- */

  // Only participants who have had their visit are counted, so a visit that has not
  // happened yet is not reported as missing data.
  function completeness(rows, forms, sites) {
    const seen = rows.filter(r => r._attended && r.site);
    const full = (r, form) => form.fields.every(f => r[f] !== null);
    return forms.map(form => ({
      form: form.name,
      cells: sites.map(s => {
        const mine = seen.filter(r => r.site === s), gap = mine.filter(r => !full(r, form));
        return { site: s, n: mine.length, done: mine.length - gap.length, missing: gap.map(r => r.participant_id) };
      })
    }));
  }

  function completenessFlags(table, limits) {
    const L = limits || LIMITS, out = [];
    table.forEach(row => row.cells.forEach(c => {
      const rest = row.cells.filter(o => o !== c);
      const n2 = rest.reduce((s, o) => s + o.n, 0), x2 = rest.reduce((s, o) => s + o.done, 0);
      if (c.n < L.minSide || n2 < L.minSide) return;
      const p1 = c.done / c.n, p2 = x2 / n2, p = (c.done + x2) / (c.n + n2);
      const se = Math.sqrt(p * (1 - p) * (1 / c.n + 1 / n2));
      if (se > 0 && (p1 - p2) / se <= -L.missing && p2 - p1 >= L.missingGap) out.push({ form: row.form, site: c.site, rate: p1, others: p2, n: c.n, missing: c.missing });
    }));
    return out;
  }

  return {
    parseCSV, parseDictionary, toCSV, toDay, validate, mean, sd, quantile, tCDF, tQuantile, welch, propDiff,
    residuals, bestSplit, siteChecks, completeness, completenessFlags, monthOf, LIMITS
  };
});
