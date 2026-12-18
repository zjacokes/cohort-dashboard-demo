/* The page: draws what core.js computes. Text from a file is only ever added as text, never as HTML. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const DICT = Core.parseDictionary(SAMPLE_FILES["dictionary.csv"]);
  const MEASURES = DICT.filter(d => d.type === "number" && d.form !== "Enrollment");
  const SITES = DICT.find(d => d.field === "site").codes;
  const FORMS = [...new Set(MEASURES.map(d => d.form))].map(n => ({ name: n, fields: DICT.filter(d => d.form === n).map(d => d.field) }));
  const GROUPS = [["Case", "var(--case)"], ["Comparison", "var(--comp)"]];
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const S = { rows: [], findings: [], checks: [], gaps: [], issues: [], table: null };

  /* ---------- Small helpers ---------- */
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === "class") n.className = v; else if (k === "on") Object.entries(v).forEach(([e, f]) => n.addEventListener(e, f)); else n.setAttribute(k, v); });
    kids.flat().forEach(k => { if (k !== null && k !== undefined) n.append(k); });
    return n;
  }
  function sv(tag, attrs, text) {
    const n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v));
    if (text !== undefined) n.textContent = text;
    return n;
  }
  const digits = d => ({ motion_mm: 2, reaction_ms: 0 }[d.field] ?? 1);
  const num = (x, k) => x.toFixed(k).replace(/^-(0(\.0+)?)$/, "$1").replace("-", "−");
  const withUnit = (t, d) => d.unit === "%" ? t + "%" : t + " " + d.unit;
  const monthName = m => MONTHS[+m.slice(5) - 1] + " " + m.slice(0, 4);
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);
  const field = f => DICT.find(d => d.field === f);

  function download(name, text) {
    const a = el("a", { href: URL.createObjectURL(new Blob([text], { type: "text/csv" })), download: name });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  function tip(node, strong, rest) {
    const t = $("tip");
    const show = (x, y) => {
      t.replaceChildren(el("strong", {}, strong), ...rest.map(r => el("div", {}, r)));
      t.hidden = false;
      const b = t.getBoundingClientRect();
      t.style.left = Math.max(6, Math.min(innerWidth - b.width - 6, x + 12)) + "px";
      t.style.top = (y - b.height - 10 < 6 ? y + 16 : y - b.height - 10) + "px";
    };
    node.addEventListener("pointermove", e => show(e.clientX, e.clientY));
    node.addEventListener("pointerleave", () => { t.hidden = true; });
    node.addEventListener("focus", () => { const b = node.getBoundingClientRect(); show(b.left + b.width / 2, b.top); });
    node.addEventListener("blur", () => { t.hidden = true; });
  }
  function ticks(lo, hi, want) {
    const raw = (hi - lo) / want, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(m => m * p).find(s => s >= raw);
    const out = [];
    for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6));
    return out;
  }

  /* ---------- Loading ---------- */
  function load(text, label) {
    const v = Core.validate(Core.parseCSV(text), DICT);
    $("results").hidden = !v.ok;
    if (!v.ok) { $("read").textContent = label + " can’t be used. " + v.findings[0].title + ": " + v.findings[0].detail + "."; return; }
    S.rows = v.rows; S.findings = v.findings;
    S.checks = Core.siteChecks(S.rows, MEASURES.map(d => d.field), SITES);
    S.gaps = Core.completenessFlags(Core.completeness(S.rows, FORMS, SITES));
    $("read").textContent = `Read ${plural(v.rowsRead, "row", "rows")} from ${label}. ${plural(v.rows.length, "participant", "participants")}, ${v.rows.filter(r => r._attended).length} with a completed visit.`;
    buildIssues();
    const first = S.checks.find(c => c.flag);
    $("site-measure").value = first ? first.field : "reaction_ms";
    drawIssues(); drawSites(); drawExplore();
  }

  /* ---------- What needs attention ---------- */
  function buildIssues() {
    const out = [];
    S.checks.filter(c => c.flag).forEach(c => {
      const d = field(c.field), k = digits(d), name = d.label.toLowerCase();
      if (c.flag === "drift") out.push({
        type: "site", what: `${c.site}: ${name} shifted in ${monthName(c.drift.month)}`,
        more: `From ${num(c.drift.before, k)} to ${withUnit(num(c.drift.after, k), d)} on average. Ask whether equipment, staff or instructions changed that month.`,
        measure: c.field, items: []
      });
      else out.push({
        type: "site", what: `${c.site}: ${name} is ${c.level.diff > 0 ? "higher" : "lower"} than at other sites`,
        more: `By ${withUnit(num(Math.abs(c.level.diff), k), d)} on average, across the whole study. Ask how the site collects it.`,
        measure: c.field, items: []
      });
    });
    S.gaps.forEach(g => out.push({
      type: "site", what: `${g.site}: ${g.form.toLowerCase()} data missing for ${Math.round((1 - g.rate) * 100)}% of visits`,
      more: `Other sites are missing ${Math.round((1 - g.others) * 100)}%.`, gap: true,
      items: g.missing.map(id => ({ id, label: g.form, value: "missing" }))
    }));
    S.findings.forEach(f => out.push({ type: "data", what: `${f.title} (${f.items.length})`, more: f.detail, items: f.items }));
    S.issues = out;
  }
  function drawIssues() {
    const detail = $("detail"); detail.hidden = true; $("issues").after(detail);
    $("dl-findings").hidden = !S.issues.length;
    $("issues").replaceChildren(...(S.issues.length ? S.issues.map(i => el("li", { class: i.type },
      el("span", { class: "kind" }, i.type === "site" ? "Site" : "Data entry"),
      el("span", { class: "what" }, i.what, el("span", { class: "more" }, i.more)),
      i.measure
        ? el("button", { type: "button", on: { click: () => { $("site-measure").value = i.measure; drawSites(); $("sites").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); } } }, "Show chart")
        : el("button", { type: "button", "aria-expanded": "false", on: { click: e => showItems(i, e.currentTarget) } }, `Show ${plural(i.items.length, "record", "records")}`)
    )) : [el("li", { class: "none" }, "Nothing was flagged. Every row passed the file checks and no site stands out.")]));
  }
  function showItems(i, button) {
    const d = $("detail"), li = button.closest("li"), open = !d.hidden && d.parentNode === li;
    document.querySelectorAll("#issues [aria-expanded]").forEach(b => b.setAttribute("aria-expanded", "false"));
    d.hidden = open;
    if (open) return;
    li.append(d); button.setAttribute("aria-expanded", "true");
    d.replaceChildren(el("table", {},
      el("thead", {}, el("tr", {}, ["Participant", "Field", "Value in file"].map(t => el("th", { scope: "col" }, t)))),
      el("tbody", {}, i.items.slice(0, 50).map(x => el("tr", {}, el("td", {}, x.id), el("td", {}, x.label || field(x.field)?.label || x.field), el("td", {}, x.value))))));
    if (i.items.length > 50) d.append(el("p", {}, `And ${i.items.length - 50} more in the download.`));
  }
  $("dl-findings").addEventListener("click", () => {
    const rows = [];
    S.issues.forEach(i => i.items.length ? i.items.forEach(x => rows.push([i.type, i.what, x.id, x.field || x.label, x.value, i.more])) : rows.push([i.type, i.what, "", i.measure, "", i.more]));
    download("findings.csv", Core.toCSV(["type", "issue", "participant_id", "field", "value_in_file", "note"], rows));
  });

  /* ---------- Site by site ---------- */
  function drawSites() {
    const d = field($("site-measure").value), k = digits(d);
    const pts = Core.residuals(S.rows, d.field).filter(p => p.day !== null);
    $("site-note").textContent = `${d.label}${d.unit ? " (" + d.unit + ")" : ""}. Each dot is one visit, adjusted for group. Dark lines are averages.`;
    if (!pts.length) { $("panels").replaceChildren(el("p", {}, "No usable values for this measure.")); return; }
    const vals = pts.map(p => p.value), lo = Core.quantile(vals, 0.005), hi = Core.quantile(vals, 0.995), pad = (hi - lo) * 0.06;
    const y0 = lo - pad, y1 = hi + pad, days = pts.map(p => p.day), x0 = Math.min(...days), x1 = Math.max(...days) + 1;
    const W = 310, H = 176, L = 36, B = 20, X = t => L + (t - x0) / (x1 - x0) * (W - L - 4), Y = v => 6 + (y1 - Math.min(y1, Math.max(y0, v))) / (y1 - y0) * (H - B - 6);
    $("panels").replaceChildren(...SITES.map(s => {
      const mine = pts.filter(p => p.site === s), c = S.checks.find(x => x.field === d.field && x.site === s), flag = c && c.flag;
      const g = sv("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
      let line;
      if (flag === "drift") line = `Shifted in ${monthName(c.drift.month)}: ${num(c.drift.before, k)} to ${withUnit(num(c.drift.after, k), d)}`;
      else if (flag === "level") line = `${c.level.diff > 0 ? "Higher" : "Lower"} than other sites by ${withUnit(num(Math.abs(c.level.diff), k), d)}`;
      else if (!c) line = "Too few visits to check";
      else line = `No flag. Average ${withUnit(num(Core.mean(mine.map(p => p.value)), k), d)}`;
      g.setAttribute("aria-label", `${s}, ${d.label}, ${mine.length} visits. ${line}.`);
      ticks(y0, y1, 4).forEach(v => { g.append(sv("line", { class: "grid", x1: L, x2: W - 4, y1: Y(v), y2: Y(v) }), sv("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end" }, String(v))); });
      [2025, 2026, 2027].forEach(yr => { const t = Core.toDay(yr + "-01-01"); if (t > x0 && t < x1) g.append(sv("line", { class: "grid", x1: X(t), x2: X(t), y1: 6, y2: H - B })); });
      const ys = [...new Set(days.map(t => new Date(t * 864e5).getUTCFullYear()))].sort();
      ys.forEach(yr => { const a = Math.max(x0, Core.toDay(yr + "-01-01")), b = Math.min(x1, Core.toDay(yr + 1 + "-01-01")); if (b - a > (x1 - x0) * 0.12) g.append(sv("text", { x: (X(a) + X(b)) / 2, y: H - 4, "text-anchor": "middle" }, String(yr))); });
      mine.forEach(p => g.append(sv("circle", { cx: X(p.day), cy: Y(p.value), r: 2.6, fill: "var(--dot)", "fill-opacity": 0.75 })));
      const seg = (a, b, v, col) => g.append(sv("line", { x1: X(a), x2: X(b), y1: Y(v), y2: Y(v), stroke: col, "stroke-width": 2.5, "stroke-linecap": "round" }));
      if (flag === "drift") {
        const cut = Core.toDay(c.drift.month + "-01");
        seg(Math.min(...mine.map(p => p.day)), cut, c.drift.before, "var(--ink)"); seg(cut, x1, c.drift.after, "var(--alert)");
      } else if (mine.length) seg(Math.min(...mine.map(p => p.day)), x1, Core.mean(mine.map(p => p.value)), flag ? "var(--alert)" : "var(--ink)");
      // Nearest dot to the pointer
      const hit = sv("rect", { x: L, y: 0, width: W - L, height: H - B, fill: "transparent" }), ring = sv("circle", { r: 5, fill: "none", stroke: "var(--ink)", "stroke-width": 1.5, visibility: "hidden" });
      g.append(ring, hit);
      hit.addEventListener("pointermove", e => {
        const b = g.getBoundingClientRect(), mx = (e.clientX - b.left) * W / b.width, my = (e.clientY - b.top) * H / b.height;
        let best = null, bd = 900;
        mine.forEach(p => { const q = (X(p.day) - mx) ** 2 + (Y(p.value) - my) ** 2; if (q < bd) { bd = q; best = p; } });
        ring.setAttribute("visibility", best ? "visible" : "hidden");
        if (!best) { $("tip").hidden = true; return; }
        ring.setAttribute("cx", X(best.day)); ring.setAttribute("cy", Y(best.value));
        const t = $("tip");
        t.replaceChildren(el("strong", {}, withUnit(num(best.value, k), d)), el("div", {}, new Date(best.day * 864e5).toISOString().slice(0, 10)));
        t.hidden = false; t.style.left = Math.min(innerWidth - 150, e.clientX + 12) + "px"; t.style.top = e.clientY - 56 + "px";
      });
      hit.addEventListener("pointerleave", () => { $("tip").hidden = true; ring.setAttribute("visibility", "hidden"); });
      return el("div", { class: "panel" + (flag ? " flag" : "") }, el("h3", {}, (flag ? "⚠ " : "") + s), el("p", {}, line), g);
    }));
  }

  /* ---------- Explore ---------- */
  function filtered() {
    const s = $("f-site").value, g = $("f-group").value, x = $("f-sex").value, lo = +$("f-min").value || 10, hi = +$("f-max").value || 18;
    const allAges = lo <= 10 && hi >= 18;
    return S.rows.filter(r => (!s || r.site === s) && (!g || r.group === g) && (!x || r.sex === x) && (allAges || (r.age !== null && r.age >= lo && r.age <= hi)));
  }
  function drawExplore() {
    const rows = filtered();
    $("match").replaceChildren(el("strong", {}, plural(rows.length, "participant", "participants")), rows.length === S.rows.length ? " in view." : ` of ${S.rows.length} in view.`);
    $("who").hidden = true;
    drawEnroll(rows); drawDist(rows); drawComplete(rows); drawTable(rows);
  }
  // Draw at the width on screen, so that chart text stays the same size on a phone.
  const wide = box => Math.max(280, Math.min(520, Math.round(box.clientWidth) || 480));
  const empty = box => box.replaceChildren(el("p", { class: "small" }, "No one matches these filters."));

  function drawEnroll(rows) {
    const box = $("enroll"), have = rows.filter(r => r.consent_date !== null);
    if (!have.length) return empty(box);
    const first = Core.monthOf(Math.min(...S.rows.filter(r => r.consent_date !== null).map(r => r.consent_date)));
    const last = Core.monthOf(Math.max(...S.rows.filter(r => r.consent_date !== null).map(r => r.consent_date)));
    const months = []; for (let y = +first.slice(0, 4), m = +first.slice(5); ; m === 12 ? (y++, m = 1) : m++) { const k = y + "-" + String(m).padStart(2, "0"); months.push(k); if (k >= last) break; }
    let run = 0; const pts = months.map(m => { const add = have.filter(r => Core.monthOf(r.consent_date) === m).length; run += add; return { m, add, total: run }; });
    const W = wide(box), H = 250, L = 36, R = 44, B = 24, T = 10, top = ticks(0, run, 4).slice(-1)[0] < run ? run * 1.05 : run;
    const X = i => L + (months.length < 2 ? 0 : i / (months.length - 1)) * (W - L - R), Y = v => T + (1 - v / top) * (H - T - B);
    const g = sv("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Total enrolled by month, reaching ${run} in ${monthName(last)}.` });
    ticks(0, top, 4).forEach(v => g.append(sv("line", { class: "grid", x1: L, x2: W - R, y1: Y(v), y2: Y(v) }), sv("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end" }, String(v))));
    months.forEach((m, i) => { if (m.endsWith("-01") || m.endsWith("-07")) g.append(sv("text", { x: X(i), y: H - 6, "text-anchor": i ? "middle" : "start" }, MONTHS[+m.slice(5) - 1] + (W < 400 ? " ’" + m.slice(2, 4) : " " + m.slice(0, 4)))); });
    g.append(sv("path", { d: pts.map((p, i) => (i ? "L" : "M") + X(i) + " " + Y(p.total)).join(""), fill: "none", stroke: "var(--green)", "stroke-width": 2, "stroke-linejoin": "round" }));
    g.append(sv("circle", { cx: X(pts.length - 1), cy: Y(run), r: 4, fill: "var(--green)" }), sv("text", { class: "lab", x: X(pts.length - 1) + 9, y: Y(run) + 4 }, String(run)));
    const cross = sv("line", { class: "axis", y1: T, y2: H - B, visibility: "hidden" }), hit = sv("rect", { x: L, y: 0, width: W - L, height: H, fill: "transparent" });
    g.append(cross, hit);
    hit.addEventListener("pointermove", e => {
      const b = g.getBoundingClientRect(), i = Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - b.left) * W / b.width - L) / (W - L - R) * (pts.length - 1)))), p = pts[i], t = $("tip");
      cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible");
      t.replaceChildren(el("strong", {}, p.total + " enrolled"), el("div", {}, `${monthName(p.m)}, ${p.add} new`)); t.hidden = false;
      t.style.left = Math.min(innerWidth - 170, e.clientX + 12) + "px"; t.style.top = e.clientY - 60 + "px";
    });
    hit.addEventListener("pointerleave", () => { $("tip").hidden = true; cross.setAttribute("visibility", "hidden"); });
    box.replaceChildren(g);
  }

  function drawDist(rows) {
    const box = $("dist"), d = field($("dist-measure").value), k = digits(d);
    const all = S.rows.filter(r => r[d.field] !== null).map(r => r[d.field]), have = rows.filter(r => r[d.field] !== null && r.group);
    if (!have.length) return empty(box);
    const tk = ticks(Math.min(...all), Math.max(...all), 14), step = tk[1] - tk[0], lo = Math.floor(Math.min(...all) / step) * step, n = Math.floor((Math.max(...all) - lo) / step) + 1;
    const shown = GROUPS.filter(([g]) => have.some(r => r.group === g));
    const bins = shown.map(([g]) => { const a = Array(n).fill(0), m = have.filter(r => r.group === g); m.forEach(r => a[Math.min(n - 1, Math.floor((r[d.field] - lo) / step + 1e-9))]++); return { g, a, m: m.map(r => r[d.field]) }; });
    const max = Math.max(...bins.map(b => Math.max(...b.a))), W = wide(box), rowH = shown.length === 1 ? 210 : 105, L = 36, H = rowH * shown.length + 40;
    const bw = (W - L) / n, g = sv("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${d.label} by group. ` + bins.map(b => `${b.g}: average ${num(Core.mean(b.m), k)}, ${b.m.length} people`).join(". ") + "." });
    bins.forEach((b, j) => {
      const base = (j + 1) * rowH + 8 * j, h = rowH - 24, col = GROUPS.find(x => x[0] === b.g)[1];
      g.append(sv("text", { class: "lab", x: L, y: base - h - 8 }, b.g), sv("text", { x: W, y: base - h - 8, "text-anchor": "end" }, `${b.m.length} people, average ${withUnit(num(Core.mean(b.m), k), d)}`));
      g.append(sv("line", { class: "axis", x1: L, x2: W, y1: base, y2: base }), sv("text", { x: L - 6, y: base - h + 4, "text-anchor": "end" }, String(max)), sv("text", { x: L - 6, y: base + 3, "text-anchor": "end" }, "0"));
      b.a.forEach((c, i) => {
        const x = L + i * bw, y = base - c / max * h;
        if (c) g.append(sv("rect", { x: x + 1, y, width: Math.max(1, bw - 2), height: base - y, rx: Math.min(2, (base - y) / 2), fill: col }));
        const hit = sv("rect", { x, y: base - h, width: bw, height: h, fill: "transparent" });
        tip(hit, plural(c, "person", "people"), [`${b.g}, ${withUnit(`${+(lo + i * step).toFixed(3)} to ${+(lo + (i + 1) * step).toFixed(3)}`, d)}`]); g.append(hit);
      });
    });
    for (let i = 0; i < n; i += Math.ceil(n / 6)) g.append(sv("text", { x: L + i * bw, y: H - 12, "text-anchor": "middle" }, String(+(lo + i * step).toFixed(3))));
    box.replaceChildren(g);
  }

  function drawComplete(rows) {
    const sites = $("f-site").value ? [$("f-site").value] : SITES, t = Core.completeness(rows, FORMS, sites);
    const flagged = S.gaps.map(g => g.site + "|" + g.form);
    const shade = p => { const u = Math.max(0, Math.min(1, (p - 0.5) / 0.5)), mix = (a, b) => Math.round(a + (b - a) * u); return `rgb(${mix(250, 122)},${mix(252, 184)},${mix(251, 150)})`; };
    $("complete").replaceChildren(el("table", {},
      el("thead", {}, el("tr", {}, el("th", { scope: "col" }, "Form"), sites.map(s => el("th", { scope: "col" }, s)))),
      el("tbody", {}, t.map(r => el("tr", {}, el("th", { scope: "row" }, r.form), r.cells.map(c => {
        if (!c.n) return el("td", {}, "No visits");
        const p = c.done / c.n, col = shade(p), f = flagged.includes(c.site + "|" + r.form);
        const b = el("button", { type: "button", style: `background:${col}`, "aria-label": `${r.form} at ${c.site}: ${c.done} of ${c.n} visits complete. Show who is missing.`, on: { click: () => showWho(r.form, c) } }, (f ? "⚠ " : "") + Math.round(p * 100) + "%");
        tip(b, `${c.done} of ${c.n} visits`, [`${r.form}, ${c.site}`]);
        return el("td", {}, b);
      }))))));
  }
  function showWho(form, c) {
    const w = $("who");
    w.replaceChildren(el("h3", {}, `${form} at ${c.site}: ${c.missing.length ? c.missing.length + " missing" : "nothing missing"}`), el("p", {}, c.missing.join(", ")));
    w.hidden = false; w.focus();
  }

  function drawTable(rows) {
    const a = rows.filter(r => r.group === "Case"), b = rows.filter(r => r.group === "Comparison"), out = [];
    const none = "–", pct = (x, n) => n ? `${x} (${Math.round(x / n * 100)}%)` : none;
    out.push(["Enrolled", String(a.length), String(b.length), ""]);
    const sa = a.filter(r => r.sex), sb = b.filter(r => r.sex), fa = sa.filter(r => r.sex === "Female").length, fb = sb.filter(r => r.sex === "Female").length;
    const pd = $("f-sex").value ? null : Core.propDiff(fa, sa.length, fb, sb.length);
    out.push(["Female", pct(fa, sa.length), pct(fb, sb.length), pd ? `${num(pd.diff * 100, 0)} points (${num(pd.lo * 100, 0)} to ${num(pd.hi * 100, 0)})` : none]);
    [field("age"), ...MEASURES].forEach(d => {
      const k = digits(d), xa = a.map(r => r[d.field]).filter(v => v !== null), xb = b.map(r => r[d.field]).filter(v => v !== null);
      const cell = x => x.length > 1 ? `${num(Core.mean(x), k)} (${num(Core.sd(x), k)}), n = ${x.length}` : none, w = Core.welch(xa, xb);
      out.push([`${d.label} (${d.unit})`, cell(xa), cell(xb), w ? `${num(w.diff, k)} (${num(w.lo, k)} to ${num(w.hi, k)})` : none]);
    });
    S.table = out;
    $("table1").replaceChildren(el("table", {},
      el("thead", {}, el("tr", {}, ["", "Cases", "Comparisons", "Difference (95% CI)"].map(h => h ? el("th", { scope: "col" }, h) : el("td", {})))),
      el("tbody", {}, out.map(r => el("tr", {}, el("th", { scope: "row" }, r[0]), r.slice(1).map(c => el("td", {}, c)))))));
  }
  $("dl-table").addEventListener("click", () => download("cases_and_comparisons.csv", Core.toCSV(["variable", "cases", "comparisons", "difference_95_ci"], S.table.map(r => r.map(c => c.replace(/−/g, "-").replace("–", ""))))));

  /* ---------- Controls ---------- */
  const options = (sel, list, all) => $(sel).append(...(all ? [el("option", { value: "" }, all)] : []), ...list.map(([v, t]) => el("option", { value: v }, t)));
  options("site-measure", MEASURES.map(d => [d.field, d.label])); options("dist-measure", MEASURES.map(d => [d.field, d.label]));
  options("f-site", SITES.map(s => [s, s]), "All"); options("f-group", GROUPS.map(([g]) => [g, g]), "All"); options("f-sex", field("sex").codes.map(s => [s, s]), "All");
  $("site-measure").addEventListener("change", drawSites);
  $("dist-measure").addEventListener("change", () => drawDist(filtered()));
  let last = innerWidth, timer;
  addEventListener("resize", () => { if (innerWidth === last) return; last = innerWidth; clearTimeout(timer); timer = setTimeout(() => { if (!$("results").hidden) { const r = filtered(); drawEnroll(r); drawDist(r); } }, 150); });
  $("filters").addEventListener("input", drawExplore);
  $("filters").addEventListener("reset", () => setTimeout(drawExplore));
  $("filters").addEventListener("submit", e => e.preventDefault());
  document.querySelectorAll("[name=source]").forEach(r => r.addEventListener("change", () => {
    $("own").hidden = r.value !== "own";
    if (r.value !== "own") load(SAMPLE_FILES[r.value], r.value); else { $("read").textContent = ""; $("results").hidden = true; }
  }));
  $("file").addEventListener("change", async e => { const f = e.target.files[0]; if (f) load(await f.text(), f.name); });
  document.querySelector("[name=source][value='cohort_with_errors.csv']").checked = true;
  load(SAMPLE_FILES["cohort_with_errors.csv"], "cohort_with_errors.csv");
})();
