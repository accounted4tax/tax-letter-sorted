// Filing checker – rules engine (fixed rules, no AI).
// Pure functions only: no database, no network. Used by index.ts and by engine.test.ts.
// Rules and figures come from the approved rule set (rules/filing-check-rules.json → checker_rule_sets).

export type Obj = Record<string, any>;
export type YNU = "yes" | "no" | "not_sure";
export type Amount = number | "not_sure";

export const RESULT_RANK: Record<string, number> = {
  hmrc_asked_to_file: 1, return_likely: 2, review_recommended: 3, may_need_action: 4,
  other_reporting_issue: 5, more_info_needed: 6, no_requirement_indicated: 7,
};

// ---------- the questions (ids, allowed answers, follow-ups) ----------
const YN = ["yes", "no", "not_sure"];
export const TICK_BOXES = ["registered", "hmrc_asked", "penalty_letter", "self_employed", "cis", "side_income", "tips", "rent", "room", "shares", "crypto", "property_sale", "interest", "dividends", "child_benefit", "partnership", "abroad", "director", "none"];

export const QUESTIONS: Record<string, { type: "choice" | "amount" | "multi" | "date"; options?: string[]; gate?: boolean; onlyIf?: [string, string[]] }> = {
  why:                      { type: "multi", options: TICK_BOXES },
  registration_date:        { type: "date" },
  start_date_given:         { type: "choice", options: ["same_day", "different", "dont_remember"] },
  start_date:               { type: "date" },
  registered_for_sa:        { type: "choice", options: YN, gate: true },
  hmrc_asked:               { type: "choice", options: YN, gate: true },
  penalty_letter:           { type: "choice", options: ["yes", "no"] },
  self_employed:            { type: "choice", options: YN, gate: true },
  trading_takings:          { type: "amount", onlyIf: ["self_employed", ["yes"]] },
  wants_to_claim:           { type: "choice", options: YN, onlyIf: ["self_employed", ["yes"]] },
  cis_subcontractor:        { type: "choice", options: YN, gate: true },
  cis_gross_pay:            { type: "amount", onlyIf: ["cis_subcontractor", ["yes"]] },
  side_activity:            { type: "multi", options: ["none", "own_unwanted_items", "buy_to_resell", "make_to_sell", "gig_or_services", "not_sure"], gate: true },
  side_takings:             { type: "amount" },
  tips_outside_payroll:     { type: "choice", options: YN, gate: true },
  rents_property:           { type: "choice", options: YN, gate: true },
  gross_rent:               { type: "amount", onlyIf: ["rents_property", ["yes"]] },
  room_in_main_home:        { type: "choice", options: YN, gate: true },
  room_furnished:           { type: "choice", options: YN, onlyIf: ["room_in_main_home", ["yes"]] },
  room_receipts:            { type: "amount", onlyIf: ["room_in_main_home", ["yes"]] },
  room_income_shared:       { type: "choice", options: YN, onlyIf: ["room_in_main_home", ["yes"]] },
  sold_shares:              { type: "choice", options: YN, gate: true },
  total_gains:              { type: "amount", onlyIf: ["sold_shares", ["yes"]] },
  total_proceeds:           { type: "amount", onlyIf: ["sold_shares", ["yes"]] },
  crypto_disposals:         { type: "choice", options: YN, gate: true },
  crypto_gain_known:        { type: "choice", options: YN, onlyIf: ["crypto_disposals", ["yes"]] },
  crypto_gain:              { type: "amount", onlyIf: ["crypto_gain_known", ["yes"]] },
  crypto_income:            { type: "choice", options: YN, gate: true },
  sold_uk_property:         { type: "choice", options: YN, gate: true },
  main_home_throughout:     { type: "choice", options: ["yes", "partly", "no", "not_sure"], onlyIf: ["sold_uk_property", ["yes"]] },
  gain_after_relief:        { type: "amount", onlyIf: ["main_home_throughout", ["partly", "no"]] },
  savings_or_dividends:     { type: "choice", options: YN, gate: true },
  savings_interest:         { type: "amount", onlyIf: ["savings_or_dividends", ["yes"]] },
  dividends:                { type: "amount", onlyIf: ["savings_or_dividends", ["yes"]] },
  savings_over_allowance:   { type: "choice", options: YN, onlyIf: ["savings_or_dividends", ["yes"]] },
  child_benefit_household:  { type: "choice", options: YN, gate: true },
  income_over_hicbc:        { type: "choice", options: YN, onlyIf: ["child_benefit_household", ["yes"]] },
  higher_earner:            { type: "choice", options: YN, onlyIf: ["child_benefit_household", ["yes"]] },
  has_paye_income:          { type: "choice", options: YN, onlyIf: ["child_benefit_household", ["yes"]] },
  general_partner:          { type: "choice", options: YN, gate: true },
  foreign_income:           { type: "choice", options: YN, gate: true },
  director:                 { type: "choice", options: YN, gate: true },
  director_dividends:       { type: "choice", options: YN, onlyIf: ["director", ["yes"]] },
  director_other_items:     { type: "choice", options: YN, onlyIf: ["director", ["yes"]] },
  filed_last_year:          { type: "choice", options: YN },
  already_files:            { type: "choice", options: YN },
  qualifying_income_last_return: { type: "amount", onlyIf: ["already_files", ["yes"]] },
};

const MAX_AMOUNT = 100_000_000;

// Keeps only known questions with allowed values. Returns the clean answers and any problems.
export function validateAnswers(raw: unknown): { answers: Obj; errors: string[] } {
  const answers: Obj = {};
  const errors: string[] = [];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { answers, errors: ["answers_not_object"] };
  for (const [k, v] of Object.entries(raw as Obj)) {
    const q = QUESTIONS[k];
    if (!q) { errors.push("unknown:" + k); continue; }
    if (q.type === "choice") {
      if (typeof v === "string" && q.options!.includes(v)) answers[k] = v; else errors.push("bad:" + k);
    } else if (q.type === "date") {
      if (typeof v === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v) && !isNaN(Date.parse(v + "T00:00:00Z"))) answers[k] = v; else errors.push("bad:" + k);
    } else if (q.type === "multi") {
      const arr = Array.isArray(v) ? v : [v];
      if (arr.length && arr.length <= q.options!.length && arr.every((x) => typeof x === "string" && q.options!.includes(x))) answers[k] = [...new Set(arr)];
      else errors.push("bad:" + k);
    } else {
      if (v === "not_sure") answers[k] = "not_sure";
      else if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_AMOUNT) answers[k] = Math.round(v * 100) / 100;
      else errors.push("bad:" + k);
    }
  }
  return { answers, errors };
}

// Tick-box start (rules v1.1): ticked boxes switch on their questions, unticked boxes count as "No".
const BOX_ANSWERS: Record<string, Obj> = {
  registered: { registered_for_sa: "yes" }, hmrc_asked: { hmrc_asked: "yes" }, penalty_letter: { penalty_letter: "yes" },
  self_employed: { self_employed: "yes" }, cis: { cis_subcontractor: "yes" }, tips: { tips_outside_payroll: "yes" },
  rent: { rents_property: "yes" }, room: { room_in_main_home: "yes" }, shares: { sold_shares: "yes" },
  property_sale: { sold_uk_property: "yes" }, child_benefit: { child_benefit_household: "yes", income_over_hicbc: "yes" },
  partnership: { general_partner: "yes" }, abroad: { foreign_income: "yes" }, director: { director: "yes" },
};
const GATE_DEFAULTS: Obj = {
  registered_for_sa: "no", hmrc_asked: "no", self_employed: "no", cis_subcontractor: "no", side_activity: ["none"],
  tips_outside_payroll: "no", rents_property: "no", room_in_main_home: "no", sold_shares: "no", crypto_disposals: "no",
  crypto_income: "no", sold_uk_property: "no", savings_or_dividends: "no", child_benefit_household: "no",
  general_partner: "no", foreign_income: "no", director: "no",
};

export function expandTicks(a: Obj): { answers: Obj; errors: string[] } {
  if (!Array.isArray(a.why)) return { answers: a, errors: [] };
  const why: string[] = a.why, errors: string[] = [];
  if (!why.length) errors.push("no_box_ticked");
  if (why.includes("none") && why.length > 1) errors.push("none_with_others");
  const out: Obj = { ...GATE_DEFAULTS };
  for (const box of why) Object.assign(out, BOX_ANSWERS[box] ?? {});
  // follow-up answers only count for boxes that are ticked
  const keep = (keys: string[], box: string) => { if (why.includes(box)) keys.forEach((k) => { if (a[k] !== undefined) out[k] = a[k]; }); };
  keep(["registration_date", "start_date_given", "start_date", "already_files", "qualifying_income_last_return"], "registered");
  keep(["trading_takings", "wants_to_claim"], "self_employed");
  keep(["cis_gross_pay"], "cis");
  keep(["side_activity", "side_takings"], "side_income");
  keep(["gross_rent"], "rent");
  keep(["room_furnished", "room_receipts", "room_income_shared"], "room");
  keep(["total_gains", "total_proceeds"], "shares");
  keep(["crypto_disposals", "crypto_gain_known", "crypto_gain", "crypto_income"], "crypto");
  keep(["main_home_throughout", "gain_after_relief"], "property_sale");
  keep(["higher_earner", "has_paye_income"], "child_benefit");
  keep(["director_dividends", "director_other_items"], "director");
  if (why.includes("side_income") && (!Array.isArray(a.side_activity) || a.side_activity.includes("none"))) out.side_activity = a.side_activity ?? [];
  if (why.includes("interest") || why.includes("dividends")) {
    out.savings_or_dividends = "yes";
    out.savings_interest = why.includes("interest") ? a.savings_interest : 0;
    out.dividends = why.includes("dividends") ? a.dividends : 0;
    if (a.savings_over_allowance !== undefined) out.savings_over_allowance = a.savings_over_allowance;
  }
  out.why = why;
  return { answers: out, errors };
}

const DAY = 86400000;
// Registration checks: start date at most 30 days after registration; registration not in the future.
export function checkDates(a: Obj, today: Date): string[] {
  if (a.registered_for_sa !== "yes" || !Array.isArray(a.why)) return [];
  const errs: string[] = [];
  if (!a.registration_date) return ["registration_date_missing"];
  const reg = Date.parse(a.registration_date + "T00:00:00Z");
  if (reg > today.getTime()) errs.push("registration_in_future");
  if (!a.start_date_given) errs.push("start_date_given_missing");
  if (a.start_date_given === "different") {
    if (!a.start_date) errs.push("start_date_missing");
    else if (Date.parse(a.start_date + "T00:00:00Z") - reg > 30 * DAY) errs.push("start_more_than_30_days_after_registration");
  }
  return errs;
}

// ---------- tax years ----------
export function taxYearLabel(start: number) { return `${start}-${String((start + 1) % 100).padStart(2, "0")}`; }
export function taxYearShow(start: number) { return `${start}/${String((start + 1) % 100).padStart(2, "0")}`; }
function startOf(ty: string) { return Number(ty.slice(0, 4)); }

// Tax year that contains the date (6 April to 5 April).
function currentTaxYearStart(d: Date) {
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, day = d.getUTCDate();
  return (m > 4 || (m === 4 && day >= 6)) ? y : y - 1;
}

// Default: in January, the year being filed now (deadline 31 January); from 1 February, the tax year ending in April of this calendar year.
export function defaultTaxYear(today: Date) {
  const y = today.getUTCFullYear();
  return today.getUTCMonth() === 0 ? taxYearLabel(y - 2) : taxYearLabel(y - 1);
}

// Online filing deadline for a tax year: 31 January after it ends.
function onlineDeadline(ty: string) { return new Date(Date.UTC(startOf(ty) + 2, 0, 31, 23, 59, 59)); }

export function taxYearOptions(today: Date, ruleSet: Obj | null, missedYears = 4) {
  const cur = currentTaxYearStart(today);
  const approved = ruleSet?.tax_years_approved ?? {};
  const out: Obj[] = [];
  const def = defaultTaxYear(today);
  for (let s = cur; s >= cur - 1 - missedYears; s--) {
    const ty = taxYearLabel(s);
    const missed = onlineDeadline(ty) < today;
    const route = missed ? "missed_returns" : (approved[ty] ? "checker" : "not_reviewed_year");
    out.push({ tax_year: ty, start: `${s}-04-06`, end: `${s + 1}-04-05`, route, is_default: ty === def });
  }
  return out;
}

export function routeForYear(ty: string, today: Date, ruleSet: Obj | null) {
  if (!/^[0-9]{4}-[0-9]{2}$/.test(ty) || taxYearLabel(startOf(ty)) !== ty) return null;
  if (startOf(ty) > currentTaxYearStart(today)) return null; // future year
  if (onlineDeadline(ty) < today) return "missed_returns";
  return ruleSet?.tax_years_approved?.[ty] ? "checker" : "not_reviewed_year";
}

// ---------- the check ----------
type Hit = { rule: string; result: string; reason: string; params?: Obj; flags?: string[] };

const isNum = (v: unknown): v is number => typeof v === "number";

export function runCheck(ruleSet: Obj, taxYear: string, answers: Obj, today: Date) {
  const T = ruleSet.thresholds;
  const th = (name: string) => Number(T[name][taxYear]);
  const yr = ruleSet.tax_years_approved[taxYear];
  if (!yr) throw new Error("year_not_approved");
  const approvedIds = new Set((ruleSet.rules as Obj[]).filter((r) => r.status === "approved" && (r.tax_years ?? []).includes(taxYear)).map((r) => r.id));
  const hits: Hit[] = [];
  const add = (h: Hit) => { if (approvedIds.has(h.rule)) hits.push(h); };
  const a = answers;
  const unsure = (k: string) => a[k] === "not_sure";
  const yes = (k: string) => a[k] === "yes";

  // S0 / S1 – shown first
  const tyStart = startOf(taxYear);
  if (yes("registered_for_sa") && a.registration_date) {
    // v1.1: HMRC expects a return from the tax year of the start date given to HMRC, and every year after.
    const startIso = a.start_date_given === "different" && a.start_date ? a.start_date : a.registration_date;
    const startTy = currentTaxYearStart(new Date(startIso + "T12:00:00Z"));
    const regTy = currentTaxYearStart(new Date(a.registration_date + "T12:00:00Z"));
    if (startTy <= tyStart) {
      add({ rule: "S0", result: "hmrc_asked_to_file", reason: "S0.covers", params: { start: startIso, start_year: taxYearShow(startTy), year: taxYearShow(tyStart) } });
      const list: string[] = [], missed: string[] = [];
      for (let s = startTy; s <= tyStart; s++) { list.push(taxYearShow(s)); if (onlineDeadline(taxYearLabel(s)) < today) missed.push(taxYearShow(s)); }
      add({ rule: "S0", result: "adds_note", reason: "S0.years_list", params: { years: list.join(", ") } });
      if (missed.length) add({ rule: "S0", result: "adds_note", reason: "S0.missed", params: { missed: missed.join(", ") }, flags: ["missed_returns"] });
    } else {
      add({ rule: "S0", result: "adds_note", reason: "S0.starts_later", params: { start: startIso, start_year: taxYearShow(startTy), year: taxYearShow(tyStart) } });
    }
    if (regTy < startTy) add({ rule: "S0", result: "adds_note", reason: "S0.check_reg_year", params: { reg_year: taxYearShow(regTy) } });
    if (a.start_date_given === "dont_remember") add({ rule: "S0", result: "adds_note", reason: "S0.dont_remember" });
  } else if (yes("registered_for_sa")) add({ rule: "S0", result: "hmrc_asked_to_file", reason: "S0.registered" });
  else if (unsure("registered_for_sa")) add({ rule: "S0", result: "more_info_needed", reason: "S0.check_account" });
  if (Array.isArray(a.why) && a.why.includes("none")) add({ rule: "S2", result: "review_recommended", reason: "S2.none_ticked" });
  if (yes("hmrc_asked")) add({ rule: "S1", result: "hmrc_asked_to_file", reason: "S1.asked" });
  else if (unsure("hmrc_asked")) add({ rule: "S2", result: "more_info_needed", reason: "S2.hmrc_asked_unsure" });
  if (a.penalty_letter === "yes") add({ rule: "S1", result: "hmrc_asked_to_file", reason: "S1.penalty_letter", flags: ["link_letter_explainer"] });

  const allowance = th("trading_allowance");

  // R1 / R2 sole trader
  if (yes("self_employed")) {
    const t = a.trading_takings;
    if (isNum(t) && t > allowance) add({ rule: "R1", result: "return_likely", reason: "R1.over_allowance", params: { allowance } });
    else if (t === "not_sure" || t === undefined) add({ rule: "S2", result: "more_info_needed", reason: "S2.trading_takings" });
    else if (yes("wants_to_claim") || unsure("wants_to_claim")) add({ rule: "R2", result: "may_need_action", reason: "R2.option_to_register", params: { allowance } });
  } else if (unsure("self_employed")) add({ rule: "S2", result: "more_info_needed", reason: "S2.self_employed" });

  // R3 CIS
  if (yes("cis_subcontractor")) {
    const g = a.cis_gross_pay;
    if (isNum(g) && g > allowance) add({ rule: "R3", result: "return_likely", reason: "R3.cis_over_allowance", params: { allowance }, flags: ["cis_refund_note"] });
    else if (g === "not_sure" || g === undefined) add({ rule: "S2", result: "more_info_needed", reason: "S2.cis_gross_pay" });
  } else if (unsure("cis_subcontractor")) add({ rule: "R3", result: "review_recommended", reason: "R3.status_unclear" });

  // R4 side income
  const side: string[] = Array.isArray(a.side_activity) ? a.side_activity : [];
  const trading = side.filter((s) => ["buy_to_resell", "make_to_sell", "gig_or_services"].includes(s));
  if (side.includes("not_sure")) add({ rule: "R4", result: "review_recommended", reason: "R4.activity_unclear" });
  if (trading.length) {
    const st = a.side_takings;
    if (isNum(st) && st > allowance) add({ rule: "R4", result: "return_likely", reason: "R4.over_allowance", params: { allowance } });
    else if (st === "not_sure" || st === undefined) add({ rule: "S2", result: "more_info_needed", reason: "S2.side_takings" });
  }
  if (side.includes("own_unwanted_items") && !trading.length) hits.push({ rule: "R4", result: "no_requirement_indicated", reason: "R4.own_items_not_trading" });

  // R5 tips
  if (yes("tips_outside_payroll")) add({ rule: "R5", result: "may_need_action", reason: "R5.tips" });
  else if (unsure("tips_outside_payroll")) add({ rule: "S2", result: "more_info_needed", reason: "S2.tips" });

  // R6 rent
  if (yes("rents_property")) {
    const r = a.gross_rent;
    if (isNum(r) && r > th("property_allowance")) add({ rule: "R6", result: "return_likely", reason: "R6.over_allowance", params: { allowance: th("property_allowance") } });
    else if (r === "not_sure" || r === undefined) add({ rule: "S2", result: "more_info_needed", reason: "S2.gross_rent" });
  } else if (unsure("rents_property")) add({ rule: "S2", result: "more_info_needed", reason: "S2.rents_property" });

  // R7 rent a room
  if (yes("room_in_main_home")) {
    if (a.room_furnished === "no") {
      const r = a.room_receipts;
      if (isNum(r) && r > th("property_allowance")) add({ rule: "R6", result: "return_likely", reason: "R6.unfurnished_room", params: { allowance: th("property_allowance") } });
      else if (r === "not_sure" || r === undefined) add({ rule: "S2", result: "more_info_needed", reason: "S2.room_receipts" });
    } else {
      const limit = yes("room_income_shared") ? Number(T.rent_a_room_limit.shared_limit) : th("rent_a_room_limit");
      const r = a.room_receipts;
      if (unsure("room_furnished") || unsure("room_income_shared")) add({ rule: "S2", result: "more_info_needed", reason: "S2.room_details" });
      if (isNum(r) && r > limit) add({ rule: "R7", result: "return_likely", reason: "R7.over_limit", params: { limit } });
      else if (r === "not_sure" || r === undefined) add({ rule: "S2", result: "more_info_needed", reason: "S2.room_receipts" });
    }
  } else if (unsure("room_in_main_home")) add({ rule: "S2", result: "more_info_needed", reason: "S2.room_in_main_home" });

  // R8 + R9 gains (shares, funds, crypto)
  const aea = th("cgt_annual_exempt_amount");
  let gains = 0, gainsUnknown = false;
  if (yes("sold_shares")) {
    if (isNum(a.total_gains)) gains += a.total_gains; else gainsUnknown = true;
  } else if (unsure("sold_shares")) add({ rule: "S2", result: "more_info_needed", reason: "S2.sold_shares" });
  if (yes("crypto_disposals")) {
    if (yes("crypto_gain_known") && isNum(a.crypto_gain)) gains += a.crypto_gain;
    else add({ rule: "R9", result: "review_recommended", reason: "R9.gain_unknown" });
  } else if (unsure("crypto_disposals")) add({ rule: "R9", result: "review_recommended", reason: "R9.unsure" });
  if (yes("crypto_income") || unsure("crypto_income")) add({ rule: "R9", result: "review_recommended", reason: "R9.crypto_income" });
  if (gains > aea) add({ rule: yes("sold_shares") ? "R8" : "R9", result: "return_likely", reason: "R8.gains_over_allowance", params: { allowance: aea } });
  else if (yes("sold_shares")) {
    if (gainsUnknown) add({ rule: "S2", result: "more_info_needed", reason: "S2.total_gains" });
    const p = a.total_proceeds;
    if (isNum(p) && p > th("cgt_proceeds_reporting_limit")) add({ rule: "R8", result: "review_recommended", reason: "R8.proceeds_over_limit", params: { limit: th("cgt_proceeds_reporting_limit") } });
    else if (p === "not_sure" || p === undefined) add({ rule: "S2", result: "more_info_needed", reason: "S2.total_proceeds" });
  }

  // R10 UK property sold
  if (yes("sold_uk_property")) {
    const m = a.main_home_throughout;
    if (m === "yes") add({ rule: "R10", result: "may_need_action", reason: "R10.full_prr_contact_hmrc" });
    else if (m === "partly" || m === "no") {
      const g = a.gain_after_relief;
      if (isNum(g) && g <= aea) add({ rule: "R10", result: "review_recommended", reason: "R10.gain_under_allowance", params: { allowance: aea } });
      else add({ rule: "R10", result: "return_likely", reason: "R10.not_main_home", params: { days: th("uk_property_cgt_report_days") }, flags: ["cgt_uk_property_60_day"] });
    } else add({ rule: "R10", result: "review_recommended", reason: "R10.main_home_unsure" });
  } else if (unsure("sold_uk_property")) add({ rule: "S2", result: "more_info_needed", reason: "S2.sold_uk_property" });

  // R11 savings and dividends
  if (yes("savings_or_dividends")) {
    const trig = th("savings_or_dividends_return_trigger");
    const si = a.savings_interest, dv = a.dividends;
    if ((isNum(si) && si > trig) || (isNum(dv) && dv > trig)) add({ rule: "R11", result: "return_likely", reason: "R11.over_trigger", params: { trigger: trig } });
    else if (si === "not_sure" || dv === "not_sure" || si === undefined || dv === undefined) add({ rule: "S2", result: "more_info_needed", reason: "S2.savings_amounts" });
    else if (yes("savings_over_allowance") || unsure("savings_over_allowance")) add({ rule: "R11", result: "may_need_action", reason: "R11.above_allowance", params: { trigger: trig } });
  } else if (unsure("savings_or_dividends")) add({ rule: "S2", result: "more_info_needed", reason: "S2.savings_or_dividends" });

  // R12 HICBC (decided after the others, because it depends on them)
  let r12: Hit | null = null;
  if (yes("child_benefit_household")) {
    if (unsure("income_over_hicbc") || unsure("higher_earner")) add({ rule: "S2", result: "more_info_needed", reason: "S2.hicbc", params: { threshold: th("hicbc_threshold") } });
    else if (yes("income_over_hicbc") && yes("higher_earner")) {
      r12 = a.has_paye_income === "no"
        ? { rule: "R12", result: "return_likely", reason: "R12.no_paye", params: { threshold: th("hicbc_threshold") } }
        : { rule: "R12", result: "may_need_action", reason: "R12.paye_or_sa", params: { threshold: th("hicbc_threshold") } };
    }
  } else if (unsure("child_benefit_household")) add({ rule: "S2", result: "more_info_needed", reason: "S2.child_benefit" });

  // R13 partnership
  if (yes("general_partner")) add({ rule: "R13", result: "return_likely", reason: "R13.partner" });
  else if (unsure("general_partner")) add({ rule: "S2", result: "more_info_needed", reason: "S2.general_partner" });

  // R14 foreign income
  if (yes("foreign_income") || unsure("foreign_income")) add({ rule: "R14", result: "review_recommended", reason: "R14.foreign_income" });

  // R15 director
  if (yes("director")) {
    if (yes("director_dividends")) add({ rule: "R15", result: "return_likely", reason: "R15.dividends" });
    else if (unsure("director_dividends")) add({ rule: "S2", result: "more_info_needed", reason: "S2.director_dividends" });
    if (yes("director_other_items") || unsure("director_other_items")) add({ rule: "R15", result: "review_recommended", reason: "R15.other_items" });
  } else if (unsure("director")) add({ rule: "S2", result: "more_info_needed", reason: "S2.director" });

  if (r12) {
    if (r12.result === "may_need_action" && hits.some((h) => h.result === "return_likely" || h.result === "hmrc_asked_to_file")) r12 = { ...r12, result: "return_likely", reason: "R12.with_other_return" };
    add(r12);
  }

  // Unanswered main questions → more information needed (never treated as "No")
  const missing = Object.entries(QUESTIONS).filter(([, q]) => q.gate).map(([k]) => k).filter((k) => a[k] === undefined);
  if (missing.length) hits.push({ rule: "S2", result: "more_info_needed", reason: "S2.unanswered", params: { count: missing.length } });

  // Main result: lowest rank wins
  let result = "no_requirement_indicated";
  for (const h of hits) if (RESULT_RANK[h.result] < RESULT_RANK[result]) result = h.result;

  const flags = new Set<string>();
  hits.forEach((h) => (h.flags ?? []).forEach((f) => flags.add(f)));

  // S3 registration deadline
  const extra: Hit[] = [];
  const needsReturn = result === "return_likely" || hits.some((h) => h.result === "return_likely");
  if (needsReturn && a.registered_for_sa === "no" && approvedIds.has("S3")) {
    const regBy = new Date(yr.register_by + "T23:59:59Z");
    extra.push({ rule: "S3", result: "adds_deadline", reason: regBy < today ? "S3.register_now" : "S3.register_by", params: { date: yr.register_by } });
  }

  // S4 Making Tax Digital
  if (approvedIds.has("S4")) {
    const mtd = T.mtd_qualifying_income[taxYear];
    const q = a.qualifying_income_last_return;
    if (yes("already_files") && isNum(q) && mtd && q > Number(mtd.over)) {
      extra.push({ rule: "S4", result: "adds_mtd_wording", reason: "S4.mtd_applies", params: { over: mtd.over, from: mtd.mtd_from } });
      flags.add("mtd_offer");
    } else if (needsReturn && a.already_files !== "yes" && (hits.some((h) => ["R1", "R3", "R4", "R6", "R7"].includes(h.rule) && h.result === "return_likely"))) {
      extra.push({ rule: "S4", result: "adds_mtd_wording", reason: "S4.new_starter_later" });
    }
  }

  // Completeness: share of the questions that apply that have a definite answer (never "chance of being right")
  let applicable = 0, definite = 0;
  for (const [k, q] of Object.entries(QUESTIONS)) {
    if (k === "side_takings") { if (!trading.length) continue; }
    else if (q.onlyIf) { const [p, vals] = q.onlyIf; if (!vals.includes(a[p])) continue; }
    else if (!q.gate) continue;
    applicable++;
    const v = a[k];
    if (v !== undefined && v !== "not_sure" && !(Array.isArray(v) && v.includes("not_sure"))) definite++;
  }
  const completeness = applicable ? Math.round((definite / applicable) * 100) : 0;

  const all = [...hits, ...extra];
  const firstRules = ["S0", "S1"];
  all.sort((x, y) => (firstRules.includes(y.rule) ? 1 : 0) - (firstRules.includes(x.rule) ? 1 : 0) || (RESULT_RANK[x.result] ?? 9) - (RESULT_RANK[y.result] ?? 9));

  return {
    result_type: result,
    rules_applied: [...new Set(all.map((h) => h.rule))],
    flags: [...flags],
    reasons: all.map((h) => ({ rule: h.rule, key: h.reason, result: h.result, params: h.params ?? {} })),
    completeness,
    rules_version: String(ruleSet.version),
    tax_year: taxYear,
    tax_year_label: yr.label,
    deadlines: { register_by: yr.register_by, paper_return_due: yr.paper_return_due, online_return_and_payment_due: yr.online_return_and_payment_due },
  };
}
