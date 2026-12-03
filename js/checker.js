// "Do I need a tax return?" checker – page script.
// The questions are in the page HTML (so search engines can read them); this script shows one section at a time,
// sends the answers to the filing-check Edge Function (fixed rules, no AI) and shows the result.
// No answers or personal data go in the URL, in logs or in analytics.
(function () {
  var cfg = window.TLS_CONFIG;
  var BASE = document.documentElement.getAttribute("data-base") || "";
  var FN = cfg.functionsUrl + "/filing-check";
  var lang = "en", dict = null, english = null, rules = null, years = [], lastResult = null, current = 1;
  var $ = function (id) { return document.getElementById(id); };

  // ---------- helpers ----------
  function lookup(d, key) { return key.split(".").reduce(function (o, k) { return o && o[k]; }, d); }
  function t(key) { var v = dict && lookup(dict, key); if (v == null && english) v = lookup(english, key); return v == null ? "" : v; }
  function fill(text, vars) { return String(text).replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }); }
  function money(n) { return Number(n).toLocaleString("en-GB", { maximumFractionDigits: 0 }); }
  function fmtDate(iso) {
    if (!iso) return "";
    var d = new Date(iso + "T12:00:00Z");
    return d.toLocaleDateString(lang === "ro" ? "ro-RO" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function call(body) {
    return fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || "server"); return j; }); });
  }
  function showError(msg) { var e = $("fc-error"); e.textContent = msg; e.hidden = false; }
  function getJSON(path) { return fetch(BASE + path, { cache: "no-cache" }).then(function (r) { return r.json(); }); }

  function yearVars(ty) {
    var th = (rules && rules.thresholds) || {}, v = {};
    function n(name) { return th[name] && th[name][ty] != null ? money(th[name][ty]) : null; }
    v.allowance = n("trading_allowance"); v.threshold = n("hicbc_threshold"); v.trigger = n("savings_or_dividends_return_trigger");
    v.limit = n("cgt_proceeds_reporting_limit"); v.days = th.uk_property_cgt_report_days ? th.uk_property_cgt_report_days[ty] : null;
    return v;
  }
  function yearLabel(y) { return fill(t("fc.page.year_option"), { start: fmtDate(y.start), end: fmtDate(y.end) }) + (y.route === "missed_returns" ? t("fc.page.year_missed_suffix") : ""); }
  function selectedYear() { var v = $("fc-year").value; for (var i = 0; i < years.length; i++) if (years[i].tax_year === v) return years[i]; return null; }

  // Figures in question text come from the approved rules for the chosen year.
  function applyVars() {
    var y = selectedYear(), vars = y ? yearVars(y.tax_year) : {};
    vars.date = rules ? fmtDate(rules.date_checked) : "";
    document.querySelectorAll("[data-var]").forEach(function (node) {
      var name = node.getAttribute("data-var"); if (!name) return;
      var key = node.getAttribute("data-i18n");
      if (vars[name] != null) node.textContent = fill(t(key), vars);
    });
  }

  function fillYears() {
    var sel = $("fc-year"), keep = sel.value;
    sel.innerHTML = "";
    years.forEach(function (y) {
      var o = el("option", null, yearLabel(y)); o.value = y.tax_year;
      if (keep ? keep === y.tax_year : y.is_default) o.selected = true;
      sel.appendChild(o);
    });
  }

  // ---------- show / hide follow-up questions ----------
  function answerOf(q) {
    var name = q.getAttribute("data-q"), type = q.getAttribute("data-type");
    if (type === "multi") {
      var vals = []; q.querySelectorAll('input[type=checkbox]:checked').forEach(function (i) { vals.push(i.value); });
      return vals.length ? vals : undefined;
    }
    if (type === "amount") {
      if (q.querySelector('input[name="' + name + '__ns"]').checked) return "not_sure";
      var raw = q.querySelector('input[type=number]').value.trim();
      if (raw === "") return undefined;
      var n = Number(raw); return isFinite(n) && n >= 0 ? n : undefined;
    }
    var c = q.querySelector("input:checked"); return c ? c.value : undefined;
  }
  function visible(q) {
    var cond = q.getAttribute("data-if"); if (!cond) return true;
    var parts = cond.split(":"), parent = document.querySelector('[data-q="' + parts[0] + '"]');
    if (!parent || !visible(parent)) return false;
    var a = answerOf(parent), want = parts[1].split("|");
    if (Array.isArray(a)) return a.some(function (x) { return want.indexOf(x) > -1; });
    return want.indexOf(a) > -1;
  }
  function refresh() {
    document.querySelectorAll("fieldset.q[data-if]").forEach(function (q) { q.hidden = !visible(q); });
  }

  // ---------- sections ----------
  function sections() {
    return Array.prototype.filter.call(document.querySelectorAll(".fcsec"), function (s) {
      return Array.prototype.some.call(s.querySelectorAll("fieldset.q"), visible);
    });
  }
  function showSection(n) {
    var list = sections();
    current = Math.max(1, Math.min(n, list.length));
    document.querySelectorAll(".fcsec").forEach(function (s) { s.hidden = true; });
    list[current - 1].hidden = false;
    $("fc-progress").textContent = fill(t("fc.page.section"), { n: current, total: list.length });
    $("fc-next").textContent = current === list.length ? t("fc.page.submit") : t("fc.page.next");
    $("fc-missing").hidden = true;
    list[current - 1].querySelector("h2").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function sectionComplete() {
    var sec = sections()[current - 1], ok = true;
    sec.querySelectorAll("fieldset.q").forEach(function (q) {
      if (!visible(q)) return;
      var missing = answerOf(q) === undefined;
      q.classList.toggle("invalid", missing);
      if (missing) ok = false;
    });
    return ok;
  }

  function collect() {
    var a = {};
    document.querySelectorAll("fieldset.q").forEach(function (q) {
      if (!visible(q)) return;
      var v = answerOf(q); if (v !== undefined) a[q.getAttribute("data-q")] = v;
    });
    return a;
  }

  // ---------- result ----------
  function reasonText(r, vars) {
    // reason keys contain a dot (e.g. "R1.over_allowance"), so look them up directly, not by splitting on dots
    var key = r.key, pick = function (d, group) { return d && d.fc && d.fc[group] ? d.fc[group][key] : null; };
    var text = pick(dict, "reason") || pick(english, "reason");
    var params = {}; for (var k in vars) params[k] = vars[k];
    for (var p in r.params || {}) {
      var v = r.params[p];
      params[p] = (p === "date" || p === "from") ? fmtDate(v) : (typeof v === "number" && p !== "days" && p !== "count" ? money(v) : v);
    }
    if (!text && key.indexOf("S2.") === 0) text = fill(((dict.fc && dict.fc.reason && dict.fc.reason["S2.not_sure"]) || english.fc.reason["S2.not_sure"]), { topic: pick(dict, "topic") || pick(english, "topic") || key });
    return fill(text || key, params);
  }

  function renderResult() {
    var res = lastResult; if (!res) return;
    var box = $("fc-result"); box.innerHTML = "";
    var y = null; years.forEach(function (x) { if (x.tax_year === res.tax_year) y = x; });
    var yearText = y ? fill(t("fc.page.year_option"), { start: fmtDate(y.start), end: fmtDate(y.end) }) : res.tax_year;

    if (!res.result) {   // missed return or year not reviewed
      var msg = res.route === "missed_returns" ? t("fc.missed_returns") : t("fc.not_reviewed_year");
      box.appendChild(el("p", "lead", fill(msg, { year: yearText })));
      var a = el("a", "btn", t("fc.page.contact_us")); a.href = BASE + "contact.html"; box.appendChild(a);
    } else {
      var r = res.result, vars = res.tax_year ? yearVars(res.tax_year) : {};
      var head = t("fc.result." + r.result_type + ".title"), body = t("fc.result." + r.result_type + ".text");
      box.appendChild(el("h2", null, head));
      box.appendChild(el("p", "lead", fill(body, { year: yearText })));

      var ul = el("ul", "list");
      r.reasons.forEach(function (x) { ul.appendChild(el("li", null, reasonText(x, vars))); });
      (r.flags || []).forEach(function (f) {
        if (f === "link_letter_explainer") {
          var li = el("li"), a2 = el("a", null, t("fc.penalty_letter_link")); a2.href = BASE + "upload.html"; li.appendChild(a2); ul.appendChild(li);
        } else if (t("fc.flag." + f)) ul.appendChild(el("li", null, t("fc.flag." + f)));
      });
      box.appendChild(ul);

      if (r.deadlines) {
        var d = el("div", "card stack");
        d.appendChild(el("h2", null, fill(t("fc.deadlines.heading"), { year: yearText })));
        ["register_by", "paper_return_due", "online_return_and_payment_due"].forEach(function (k) {
          if (k === "register_by" && !(r.rules_applied || []).some(function (x) { return x === "S3"; })) return;
          d.appendChild(el("p", null, fill(t("fc.deadlines." + k), { date: fmtDate(r.deadlines[k]) })));
        });
        box.appendChild(d);
      }

      box.appendChild(el("p", "small", fill(t("fc.completeness"), { n: r.completeness })));

      // GOV.UK sources for the rules that applied
      var srcs = [], seen = {};
      (rules.rules || []).forEach(function (rule) {
        if ((r.rules_applied || []).indexOf(rule.id) < 0) return;
        (rule.source || []).forEach(function (u) { if (!seen[u]) { seen[u] = 1; srcs.push(u); } });
      });
      if (srcs.length) {
        box.appendChild(el("h2", null, t("fc.sources_heading")));
        var sl = el("ul", "list");
        srcs.forEach(function (u) { var li = el("li"), a3 = el("a", null, u.replace("https://www.", "")); a3.href = u; a3.rel = "noopener"; a3.target = "_blank"; li.appendChild(a3); sl.appendChild(li); });
        box.appendChild(sl);
      }
      box.appendChild(el("p", "small", fill(t("fc.disclaimer"), { version: r.rules_version, date: fmtDate(rules.date_checked) })));
    }
    var again = el("button", "btn secondary", t("fc.page.check_again")); again.type = "button";
    again.addEventListener("click", function () { location.reload(); });
    box.appendChild(again);
    box.hidden = false;
  }

  function submit() {
    var y = selectedYear();
    $("fc-form").hidden = true; $("fc-wait").hidden = false;
    call({ action: "check", tax_year: y.tax_year, language: lang, entry_page: "main", answers: y.route === "checker" ? collect() : {} })
      .then(function (res) { lastResult = res; $("fc-wait").hidden = true; renderResult(); $("fc-result").scrollIntoView({ behavior: "smooth" }); })
      .catch(function () { $("fc-wait").hidden = true; $("fc-form").hidden = false; showError(t("fc.page.error_server")); });
  }

  // ---------- start ----------
  document.addEventListener("tls:language", function (e) {
    lang = e.detail.lang;
    var c = $("contact"); if (c) c.href = "mailto:" + cfg.contactEmail;
    (lang === "en" ? Promise.resolve(english) : getJSON("lang/" + lang + ".json")).then(function (d) {
      dict = d || english;
      if (years.length) fillYears();
      applyVars();
      if (!$("fc-form").hidden) showSection(current);
      renderResult();
    });
  });

  document.addEventListener("DOMContentLoaded", function () {
    Promise.all([getJSON("lang/en.json"), getJSON("rules/filing-check-rules.json"), call({ action: "years" })])
      .then(function (all) {
        english = all[0]; dict = dict || english; rules = all[1]; years = all[2].years || [];
        fillYears(); applyVars();
      })
      .catch(function () { showError(t("fc.page.error_unavailable") || "The checker isn't available right now. Please try again later."); $("fc-begin").disabled = true; });

    $("fc-year").addEventListener("change", applyVars);
    $("fc-begin").addEventListener("click", function () {
      var y = selectedYear(); if (!y) return;
      $("fc-error").hidden = true;
      if (y.route !== "checker") { $("fc-start").hidden = true; submit(); return; }
      $("fc-start").hidden = true; $("fc-form").hidden = false; refresh(); showSection(1);
    });
    $("fc-form").addEventListener("change", function (e) {
      var tgt = e.target;
      // "None of these" clears the other choices, and the other choices clear "None of these"
      if (tgt.name === "side_activity" && tgt.checked) {
        document.querySelectorAll('input[name="side_activity"]').forEach(function (i) {
          if ((tgt.value === "none") !== (i.value === "none")) i.checked = false;
        });
      }
      if (/__ns$/.test(tgt.name) && tgt.checked) { var num = document.querySelector('input[name="' + tgt.name.replace("__ns", "") + '"]'); if (num) num.value = ""; }
      if (tgt.type === "number" && tgt.value !== "") { var ns = document.querySelector('input[name="' + tgt.name + '__ns"]'); if (ns) ns.checked = false; }
      refresh();
      var q = tgt.closest("fieldset.q"); if (q && answerOf(q) !== undefined) q.classList.remove("invalid");
    });
    $("fc-next").addEventListener("click", function () {
      if (!sectionComplete()) { var m = $("fc-missing"); m.textContent = t("fc.page.missing"); m.hidden = false; return; }
      if (current < sections().length) showSection(current + 1); else submit();
    });
    $("fc-back").addEventListener("click", function () {
      if (current > 1) showSection(current - 1);
      else { $("fc-form").hidden = true; $("fc-start").hidden = false; }
    });
  });
})();
