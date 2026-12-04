// Filing checker – turns a result into (1) the short on-screen answer and (2) the full emailed explanation.
// Pure functions: no database, no network. Text comes from the language file (lang/<code>.json → fc.*).
// deno-lint-ignore-file no-explicit-any
type Obj = Record<string, any>;

// Order of the headings in "Your answers, explained" (same order as the tick boxes).
export const BOX_ORDER = ["registered", "hmrc_asked", "penalty_letter", "self_employed", "cis", "side_income", "tips", "rent", "room",
  "shares", "crypto", "property_sale", "savings", "child_benefit", "partnership", "abroad", "director", "mtd", "none"];

export function verdictOf(resultType: string): string {
  return ({
    hmrc_asked_to_file: "yes_expected", return_likely: "yes_likely", no_requirement_indicated: "no",
    may_need_action: "tell_hmrc", other_reporting_issue: "tell_hmrc", more_info_needed: "more_info", review_recommended: "more_info",
  } as Obj)[resultType] ?? "more_info";
}

// Which tick box (heading) a reason belongs to.
export function boxOf(r: Obj): string {
  const k: string = r.key;
  if (k.startsWith("S0.") || k.startsWith("S3.")) return "registered";
  if (k === "S1.asked") return "hmrc_asked";
  if (k === "S1.penalty_letter") return "penalty_letter";
  if (k.startsWith("S4.")) return "mtd";
  if (k === "S2.none_ticked") return "none";
  const s2: Obj = {
    "S2.trading_takings": "self_employed", "S2.self_employed": "self_employed", "S2.cis_gross_pay": "cis", "S2.side_takings": "side_income",
    "S2.tips": "tips", "S2.gross_rent": "rent", "S2.rents_property": "rent", "S2.room_details": "room", "S2.room_receipts": "room",
    "S2.room_in_main_home": "room", "S2.total_gains": "shares", "S2.total_proceeds": "shares", "S2.sold_shares": "shares",
    "S2.sold_uk_property": "property_sale", "S2.savings_amounts": "savings", "S2.savings_or_dividends": "savings",
    "S2.hicbc": "child_benefit", "S2.child_benefit": "child_benefit", "S2.general_partner": "partnership", "S2.director": "director",
    "S2.director_dividends": "director", "S2.hmrc_asked_unsure": "hmrc_asked",
  };
  if (s2[k]) return s2[k];
  if (k === "R6.unfurnished_room") return "room";
  const byRule: Obj = { R1: "self_employed", R2: "self_employed", R3: "cis", R4: "side_income", R5: "tips", R6: "rent", R7: "room",
    R8: "shares", R9: "crypto", R10: "property_sale", R11: "savings", R12: "child_benefit", R13: "partnership", R14: "abroad", R15: "director" };
  return byRule[r.rule] ?? "none";
}

const CHECK_RESULTS = ["more_info_needed", "review_recommended", "may_need_action", "other_reporting_issue"];
const FLAG_BOX: Obj = { cis_refund_note: "cis", cgt_uk_property_60_day: "property_sale" };

// Short answer for the screen: the verdict and the headings the email will cover (no details).
export function summaryOf(result: Obj) {
  const boxes = new Set<string>((result.reasons ?? []).map(boxOf));
  return { verdict: verdictOf(result.result_type), headings: BOX_ORDER.filter((b) => boxes.has(b)) };
}

export function money(n: unknown) { return Number(n).toLocaleString("en-GB", { maximumFractionDigits: 0 }); }
export function fmtDate(iso: string, lang = "en") {
  return new Date(iso + "T12:00:00Z").toLocaleDateString(lang === "ro" ? "ro-RO" : "en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
function fill(text: string, vars: Obj) { return String(text ?? "").replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m)); }
function esc(s: string) { return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" } as Obj)[c]); }

// Builds the whole explanation as structured sections, then as HTML and plain text for the email.
export function buildExplanation(o: { result: Obj; rules: Obj; fc: Obj; lang?: string; yearLabel: string; site: string; link: string }) {
  const { result: r, rules, fc, site, link } = o;
  const lang = o.lang ?? "en";
  const ty = r.tax_year as string;
  const th = rules.thresholds ?? {};
  const base: Obj = {
    allowance: money(th.trading_allowance?.[ty]), threshold: money(th.hicbc_threshold?.[ty]),
    trigger: money(th.savings_or_dividends_return_trigger?.[ty]), limit: money(th.cgt_proceeds_reporting_limit?.[ty]),
    days: th.uk_property_cgt_report_days?.[ty], year: o.yearLabel,
  };
  const params = (x: Obj) => {
    const p: Obj = { ...base };
    for (const [k, v] of Object.entries(x.params ?? {})) {
      p[k] = (k === "date" || k === "from" || k === "start") ? fmtDate(String(v), lang) : (typeof v === "number" && k !== "days" && k !== "count" ? money(v) : v);
    }
    return p;
  };
  const reasonText = (x: Obj) => {
    let t = fc.reason?.[x.key];
    if (!t && String(x.key).startsWith("S2.")) t = fill(fc.reason?.["S2.not_sure"], { topic: fc.topic?.[x.key] ?? x.key });
    return fill(t ?? x.key, params(x));
  };
  const reasons: Obj[] = r.reasons ?? [];
  const verdict = verdictOf(r.result_type);
  const due = r.deadlines?.online_return_and_payment_due ? fmtDate(r.deadlines.online_return_and_payment_due, lang) : "";

  // 1. Why you need a tax return (only for a Yes)
  const why: string[] = [];
  if (verdict === "yes_expected" || verdict === "yes_likely") {
    const years = reasons.find((x) => x.key === "S0.years_list")?.params?.years;
    for (const x of reasons) {
      if (x.result !== "return_likely" && x.result !== "hmrc_asked_to_file") continue;
      const tmpl = fc.because?.[x.key];
      const yrs = String(years ?? params(x).start_year ?? "").replace(/, ([^,]*)$/, " and $1");
      if (tmpl) why.push(fill(tmpl, { ...params(x), years: yrs }));
    }
  }
  // 2. Your answers, explained (by heading)  3. Things to check
  const groups: Obj = {}; const check: string[] = [];
  for (const x of reasons) {
    const text = reasonText(x);
    if (CHECK_RESULTS.includes(x.result)) { check.push(text); continue; }
    (groups[boxOf(x)] ??= []).push(text);
  }
  for (const f of r.flags ?? []) if (FLAG_BOX[f] && fc.flag?.[f]) (groups[FLAG_BOX[f]] ??= []).push(fc.flag[f]);
  const explained = BOX_ORDER.filter((b) => groups[b]?.length).map((b) => ({ heading: fc.heading?.[b] ?? b, items: [...new Set(groups[b] as string[])] }));

  // 4. Key dates
  const dates: string[] = [];
  if (r.deadlines) {
    if ((r.rules_applied ?? []).includes("S3")) dates.push(fill(fc.deadlines.register_by, { date: fmtDate(r.deadlines.register_by, lang) }));
    dates.push(fill(fc.deadlines.paper_return_due, { date: fmtDate(r.deadlines.paper_return_due, lang) }));
    dates.push(fill(fc.deadlines.online_return_and_payment_due, { date: due }));
  }
  // 5. What to do next (buttons shown only when relevant)
  const e = fc.email;
  const buttons: Obj[] = [];
  const isYes = verdict === "yes_expected" || verdict === "yes_likely";
  if ((r.rules_applied ?? []).includes("S3")) buttons.push({ text: e.btn_register, href: `${site}/contact.html?about=sa_registration` });
  if ((r.flags ?? []).includes("missed_returns")) buttons.push({ text: e.btn_missed, href: `${site}/contact.html?about=missed_returns` });
  if (isYes && !(r.flags ?? []).includes("missed_returns")) buttons.push({ text: e.btn_first_return, href: `${site}/contact.html?about=first_return` });
  buttons.push({ text: e.btn_review, href: `${site}/contact.html?about=filing_check_review` });
  if ((r.flags ?? []).includes("link_letter_explainer") || !isYes) buttons.push({ text: e.btn_letter, href: `${site}/upload.html` });
  // 6. Sources
  const srcs: string[] = [];
  for (const rule of rules.rules ?? []) if ((r.rules_applied ?? []).includes(rule.id)) for (const u of rule.source ?? []) if (!srcs.includes(u)) srcs.push(u);

  const v = fc.verdict[verdict];
  const answer = v.title;
  const answerLine = fill(v.line, { year: o.yearLabel, due });
  const subject = fill(e.subject, { year: o.yearLabel, answer });
  const disclaimer = fill(fc.disclaimer, { version: r.rules_version, date: fmtDate(rules.date_checked, lang) });
  const completeness = fill(fc.completeness, { n: r.completeness });
  const colour = isYes ? "#0E6E6B" : verdict === "no" ? "#1E7B3A" : "#B26A00";

  // ---------- HTML (email-safe: tables and inline styles) ----------
  const h2 = (t: string) => `<h2 style="margin:22px 0 8px;font-size:17px;color:#14213D">${esc(t)}</h2>`;
  const ul = (items: string[]) => `<ul style="margin:0;padding-left:20px">${items.map((i) => `<li style="margin:0 0 8px">${esc(i)}</li>`).join("")}</ul>`;
  const btn = (b: Obj, primary: boolean) => `<a href="${esc(b.href)}" style="display:block;margin:0 0 10px;padding:13px 16px;border-radius:8px;text-align:center;font-weight:bold;text-decoration:none;${primary ? "background:#0E6E6B;color:#ffffff" : "background:#ffffff;color:#14213D;border:2px solid #14213D"}">${esc(b.text)}</a>`;
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#F5F6F8;font-family:Arial,Helvetica,sans-serif;color:#14213D">
<div style="max-width:600px;margin:0 auto;padding:20px 14px">
<div style="background:#14213D;color:#ffffff;padding:16px 20px;border-radius:12px 12px 0 0"><div style="font-size:20px;font-weight:bold">Tax Letter Sorted</div><div style="font-size:12px;color:#C9D2E3">by Accounted4Tax</div></div>
<div style="background:#ffffff;padding:22px 20px;border-radius:0 0 12px 12px;font-size:15px;line-height:1.55">
<p style="margin:0 0 14px">${esc(fill(e.hello, { year: o.yearLabel }))}</p>
<div style="border-left:6px solid ${colour};background:#F5F6F8;border-radius:8px;padding:14px 16px"><div style="font-size:19px;font-weight:bold;color:${colour}">${esc(answer)}</div><div style="margin-top:4px">${esc(answerLine)}</div></div>
${why.length ? h2(e.why_heading) + ul(why) : ""}
${explained.length ? h2(e.explained_heading) + explained.map((g) => `<h3 style="margin:14px 0 6px;font-size:15px;color:#0A4F4D">${esc(g.heading)}</h3>${ul(g.items)}`).join("") : ""}
${check.length ? h2(e.check_heading) + ul(check) : ""}
${dates.length ? h2(fill(fc.deadlines.heading, { year: o.yearLabel })) + ul(dates) : ""}
<p style="font-size:13px;color:#4A5568">${esc(completeness)}</p>
${h2(e.next_heading)}${buttons.map((b, i) => btn(b, i === 0)).join("")}
<p style="margin:16px 0 0"><a href="${esc(link)}" style="color:#0E6E6B">${esc(e.view_again)}</a></p>
${srcs.length ? h2(e.sources_heading) + `<ul style="margin:0;padding-left:20px;font-size:13px">${srcs.map((u) => `<li><a href="${esc(u)}" style="color:#0E6E6B">${esc(u.replace("https://www.", ""))}</a></li>`).join("")}</ul>` : ""}
<p style="margin:18px 0 0;font-size:12px;color:#4A5568">${esc(disclaimer)}</p>
</div>
<p style="font-size:12px;color:#4A5568;text-align:center;margin:14px 0 0">${esc(e.footer)}<br>${esc(e.unsubscribe)}</p>
</div></body></html>`;

  const text = [fill(e.hello, { year: o.yearLabel }), `${answer}\n${answerLine}`,
    why.length ? `${e.why_heading}\n- ${why.join("\n- ")}` : "",
    ...explained.map((g) => `${g.heading}\n- ${g.items.join("\n- ")}`),
    check.length ? `${e.check_heading}\n- ${check.join("\n- ")}` : "",
    dates.length ? `${fill(fc.deadlines.heading, { year: o.yearLabel })}\n- ${dates.join("\n- ")}` : "",
    completeness, `${e.next_heading}\n${buttons.map((b) => `- ${b.text}: ${b.href}`).join("\n")}`,
    `${e.view_again}: ${link}`, srcs.length ? `${e.sources_heading}\n${srcs.join("\n")}` : "", disclaimer, e.footer].filter(Boolean).join("\n\n");

  return { verdict, answer, answerLine, subject, why, explained, check, dates, buttons, sources: srcs, html, text };
}
