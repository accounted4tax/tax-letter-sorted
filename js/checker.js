// "Do I need a tax return?" checker – page script.
// The questions are in the page HTML (so search engines can read them); this script shows one section at a time,
// sends the answers to the filing-check Edge Function (fixed rules, no AI) and shows the result.
// No answers or personal data go in the URL, in logs or in analytics.
(function () {
  var cfg = window.TLS_CONFIG;
  var BASE = document.documentElement.getAttribute("data-base") || "";
  var FN = cfg.functionsUrl + "/filing-check";
  var lang = "en", dict = null, english = null, rules = null, years = [], lastResult = null, step = "why";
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
    if (type === "date") { var dv = q.querySelector("input[type=date]").value; return dv || undefined; }
    if (type === "multi" || type === "why") {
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
  function ticked() { var v = []; document.querySelectorAll('input[name="why"]:checked').forEach(function (i) { v.push(i.value); }); return v; }
  function groupShown(g) { var t = ticked(); return g.getAttribute("data-box").split("|").some(function (b) { return t.indexOf(b) > -1; }); }
  function visible(q) {
    var g = q.closest(".fcgroup"); if (g && !groupShown(g)) return false;
    var cond = q.getAttribute("data-if"); if (!cond) return true;
    var parts = cond.split(":"), parent = document.querySelector('[data-q="' + parts[0] + '"]');
    if (!parent || !visible(parent)) return false;
    var a = answerOf(parent);
    // "<=name": show only when the amount entered is at or under that approved figure for the chosen year
    if (parts[1].charAt(0) === "<") {
      var y = selectedYear(), lim = y && rules ? rules.thresholds.trading_allowance[y.tax_year] : null;
      return typeof a === "number" && lim != null && a <= Number(lim);
    }
    var want = parts[1].split("|");
    if (Array.isArray(a)) return a.some(function (x) { return want.indexOf(x) > -1; });
    return want.indexOf(a) > -1;
  }
  function refresh() {
    document.querySelectorAll(".fcgroup").forEach(function (g) { g.hidden = !groupShown(g); });
    document.querySelectorAll("fieldset.q[data-if]").forEach(function (q) { q.hidden = !visible(q); });
  }

  // ---------- steps: tick boxes, then follow-up questions for the boxes ticked ----------
  function hasFollowUps() { return Array.prototype.some.call(document.querySelectorAll(".fcgroup"), groupShown); }
  function totalSteps() { return hasFollowUps() ? 2 : 1; }
  function labels() {
    var n = step === "why" ? 1 : 2, total = totalSteps();
    $("fc-progress").textContent = fill(t("fc.page.section"), { n: n, total: total });
    $("fc-next").textContent = n === total ? t("fc.page.submit") : t("fc.page.next");
  }
  function showStep(name) {
    step = name;
    $("fc-why").hidden = name !== "why"; $("fc-follow").hidden = name !== "follow";
    labels();
    $("fc-missing").hidden = true;
    $("fc-form").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function fail(msg) { var m = $("fc-missing"); m.textContent = msg; m.hidden = false; return false; }
  function stepComplete() {
    if (step === "why") {
      var box = document.querySelector('[data-q="why"]'), none = !ticked().length;
      box.classList.toggle("invalid", none);
      return none ? fail(t("fc.page.error_ticks")) : true;
    }
    var ok = true;
    document.querySelectorAll("#fc-follow fieldset.q").forEach(function (q) {
      if (!visible(q)) return;
      var missing = answerOf(q) === undefined;
      q.classList.toggle("invalid", missing);
      if (missing) ok = false;
    });
    if (!ok) return fail(t("fc.page.missing"));
    // registration dates: not in the future; start date at most 30 days after registration
    var reg = document.querySelector('input[name="registration_date"]'), st = document.querySelector('input[name="start_date"]');
    if (reg && visible(reg.closest("fieldset"))) {
      var r = Date.parse(reg.value + "T00:00:00Z");
      if (r > Date.now()) return fail(t("fc.page.error_reg_future"));
      if (st && visible(st.closest("fieldset")) && Date.parse(st.value + "T00:00:00Z") - r > 30 * 86400000) return fail(t("fc.page.error_dates"));
    }
    return true;
  }

  function collect() {
    var a = { why: ticked() };
    document.querySelectorAll("#fc-follow fieldset.q").forEach(function (q) {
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
      params[p] = (p === "date" || p === "from" || p === "start") ? fmtDate(v) : (typeof v === "number" && p !== "days" && p !== "count" ? money(v) : v);
    }
    if (!text && key.indexOf("S2.") === 0) text = fill(((dict.fc && dict.fc.reason && dict.fc.reason["S2.not_sure"]) || english.fc.reason["S2.not_sure"]), { topic: pick(dict, "topic") || pick(english, "topic") || key });
    return fill(text || key, params);
  }

  // Short answer on screen; the full explanation goes by email (or shows in full when opened from the private link).
  var VERDICT_CLASS = { yes_expected: "yes", yes_likely: "yes", no: "no", tell_hmrc: "warn", more_info: "warn" };
  function verdictCard(box, res) {
    var y = null; years.forEach(function (x) { if (x.tax_year === res.tax_year) y = x; });
    var yearText = y ? fill(t("fc.page.year_option"), { start: fmtDate(y.start), end: fmtDate(y.end) }) : res.tax_year;
    var due = res.result && res.result.deadlines ? fmtDate(res.result.deadlines.online_return_and_payment_due) : "";
    var v = res.summary.verdict, card = el("div", "fcverdict " + (VERDICT_CLASS[v] || "warn"));
    card.appendChild(el("h2", null, t("fc.verdict." + v + ".title")));
    card.appendChild(el("p", null, fill(t("fc.verdict." + v + ".line"), { year: yearText, due: due })));
    box.appendChild(card);
    return yearText;
  }
  function emailBox(box, res) {
    var form = el("form", "card stack fcemail"); form.noValidate = true;
    form.appendChild(el("h2", null, t("fc.email.heading")));
    form.appendChild(el("p", "small", t("fc.email.text")));
    if (res.summary.headings.length) {
      var cov = el("p", "small"); cov.appendChild(el("b", null, t("fc.verdict.covers") + " "));
      cov.appendChild(document.createTextNode(res.summary.headings.map(function (h) { return t("fc.heading." + h); }).join(" · ")));
      form.appendChild(cov);
    }
    var f = el("label", "field"); f.appendChild(el("span", null, t("fc.email.field")));
    var inp = el("input"); inp.type = "email"; inp.autocomplete = "email"; inp.required = true; f.appendChild(inp); form.appendChild(f);
    var mk = el("label", "check"), cb = el("input"); cb.type = "checkbox"; mk.appendChild(cb); mk.appendChild(el("span", null, t("fc.marketing_box"))); form.appendChild(mk);
    var go = el("button", "btn", t("fc.email.button")); go.type = "submit"; form.appendChild(go);
    var msg = el("p", "error"); msg.hidden = true; msg.setAttribute("role", "alert"); form.appendChild(msg);
    var small = el("p", "small"); small.appendChild(document.createTextNode(t("fc.email.small") + " "));
    var pl = el("a", null, t("fc.email.privacy")); pl.href = BASE + "privacy.html"; small.appendChild(pl); form.appendChild(small);
    form.addEventListener("submit", function (e) {
      e.preventDefault(); msg.hidden = true;
      var email = inp.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = t("fc.email.bad_email"); msg.hidden = false; return; }
      go.disabled = true;
      call({ action: "email", link: res.link, email: email, marketing: cb.checked })
        .then(function () { form.innerHTML = ""; form.appendChild(el("p", "success", fill(t("fc.email.sent"), { email: email }))); })
        .catch(function (err) {
          go.disabled = false;
          var m = String(err && err.message);
          msg.textContent = m === "limit" ? t("fc.email.limit") : m === "bad_email" ? t("fc.email.bad_email") : t("fc.page.error_server");
          msg.hidden = false;
        });
    });
    box.appendChild(form);
  }
  function fullExplanation(box, res) {
    var x = res.explanation; if (!x) return;
    function list(items) { var ul = el("ul", "list"); items.forEach(function (i) { ul.appendChild(el("li", null, i)); }); return ul; }
    if (x.why.length) { box.appendChild(el("h2", null, t("fc.email.why_heading"))); box.appendChild(list(x.why)); }
    if (x.explained.length) {
      box.appendChild(el("h2", null, t("fc.email.explained_heading")));
      x.explained.forEach(function (g) { box.appendChild(el("h3", "fch3", g.heading)); box.appendChild(list(g.items)); });
    }
    if (x.check.length) { box.appendChild(el("h2", null, t("fc.email.check_heading"))); box.appendChild(list(x.check)); }
    if (x.dates.length) { var d = el("div", "card stack"); d.appendChild(el("h2", null, t("fc.email.dates_heading"))); d.appendChild(list(x.dates)); box.appendChild(d); }
    box.appendChild(el("h2", null, t("fc.email.next_heading")));
    x.buttons.forEach(function (b, i) { var a = el("a", i === 0 ? "btn" : "btn secondary", b.text); a.href = b.href; box.appendChild(a); });
    if (x.sources.length) {
      box.appendChild(el("h2", null, t("fc.sources_heading")));
      var sl = el("ul", "list");
      x.sources.forEach(function (u) { var li = el("li"), a3 = el("a", null, u.replace("https://www.", "")); a3.href = u; a3.rel = "noopener"; a3.target = "_blank"; li.appendChild(a3); sl.appendChild(li); });
      box.appendChild(sl);
    }
  }

  function renderResult() {
    var res = lastResult; if (!res) return;
    var box = $("fc-result"); box.innerHTML = "";
    if (!res.result) {   // missed return or year not reviewed
      var y0 = null; years.forEach(function (x) { if (x.tax_year === res.tax_year) y0 = x; });
      var yt = y0 ? fill(t("fc.page.year_option"), { start: fmtDate(y0.start), end: fmtDate(y0.end) }) : res.tax_year;
      box.appendChild(el("p", "lead", fill(res.route === "missed_returns" ? t("fc.missed_returns") : t("fc.not_reviewed_year"), { year: yt })));
      var a = el("a", "btn", t("fc.page.contact_us")); a.href = BASE + "contact.html"; box.appendChild(a);
    } else {
      verdictCard(box, res);
      if (res.explanation) fullExplanation(box, res); else emailBox(box, res);
      box.appendChild(el("p", "small", fill(t("fc.disclaimer"), { version: res.result.rules_version, date: rules ? fmtDate(rules.date_checked) : "" })));
    }
    var again = el("button", "btn secondary", t("fc.page.check_again")); again.type = "button";
    again.addEventListener("click", function () { location.href = location.pathname; });
    box.appendChild(again);
    box.hidden = false;
  }

  function submit() {
    var y = selectedYear();
    $("fc-form").hidden = true; $("fc-wait").hidden = false;
    call({ action: "check", tax_year: y.tax_year, language: lang, entry_page: "main", answers: y.route === "checker" ? collect() : {} })
      .then(function (res) { lastResult = res; $("fc-wait").hidden = true; renderResult(); $("fc-result").scrollIntoView({ behavior: "smooth" }); })
      .catch(function (err) {
        $("fc-wait").hidden = true; $("fc-form").hidden = false;
        var m = String(err && err.message);
        fail(m === "answers" ? t("fc.page.missing") : t("fc.page.error_server"));
      });
  }

  // ---------- start ----------
  document.addEventListener("tls:language", function (e) {
    lang = e.detail.lang;
    var c = $("contact"); if (c) c.href = "mailto:" + cfg.contactEmail;
    (lang === "en" ? Promise.resolve(english) : getJSON("lang/" + lang + ".json")).then(function (d) {
      dict = d || english;
      if (years.length) fillYears();
      applyVars();
      if (!$("fc-form").hidden) showStep(step);
      renderResult();
    });
  });

  document.addEventListener("DOMContentLoaded", function () {
    Promise.all([getJSON("lang/en.json"), getJSON("rules/filing-check-rules.json"), call({ action: "years" })])
      .then(function (all) {
        english = all[0]; dict = dict || english; rules = all[1]; years = all[2].years || [];
        fillYears(); applyVars();
        var m = location.hash.match(/^#r=([0-9a-f]{40,80})$/);
        if (m) {
          $("fc-start").hidden = true; $("fc-wait").hidden = false;
          return call({ action: "get", link: m[1] }).then(function (res) { lastResult = res; $("fc-wait").hidden = true; renderResult(); });
        }
      })
      .catch(function () { showError(t("fc.page.error_unavailable") || "The checker isn't available right now. Please try again later."); $("fc-begin").disabled = true; });

    $("fc-year").addEventListener("change", applyVars);
    $("fc-begin").addEventListener("click", function () {
      var y = selectedYear(); if (!y) return;
      $("fc-error").hidden = true;
      if (y.route !== "checker") { $("fc-start").hidden = true; submit(); return; }
      $("fc-start").hidden = true; $("fc-form").hidden = false; refresh(); showStep("why");
    });
    $("fc-form").addEventListener("input", function (e) { if (e.target.type === "number") refresh(); });
    $("fc-form").addEventListener("change", function (e) {
      var tgt = e.target;
      // "None of these" clears the other choices, and the other choices clear "None of these"
      if (tgt.name === "why" && tgt.checked) {
        document.querySelectorAll('input[name="why"]').forEach(function (i) {
          if ((tgt.value === "none") !== (i.value === "none")) i.checked = false;
        });
      }
      if (/__ns$/.test(tgt.name) && tgt.checked) { var num = document.querySelector('input[name="' + tgt.name.replace("__ns", "") + '"]'); if (num) num.value = ""; }
      if (tgt.type === "number" && tgt.value !== "") { var ns = document.querySelector('input[name="' + tgt.name + '__ns"]'); if (ns) ns.checked = false; }
      refresh();
      if (step === "why") { labels(); if (ticked().length) { $("fc-missing").hidden = true; document.querySelector('[data-q="why"]').classList.remove("invalid"); } }
      var q = tgt.closest("fieldset.q"); if (q && answerOf(q) !== undefined) q.classList.remove("invalid");
    });
    $("fc-next").addEventListener("click", function () {
      if (!stepComplete()) return;
      if (step === "why" && hasFollowUps()) showStep("follow"); else submit();
    });
    $("fc-back").addEventListener("click", function () {
      if (step === "follow") showStep("why");
      else { $("fc-form").hidden = true; $("fc-start").hidden = false; }
    });
  });
})();
