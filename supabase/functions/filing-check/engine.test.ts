// Tests for the filing checker rules engine – one or more per rule, with made-up people.
// Run here with:  node --experimental-strip-types engine.test.ts
import { readFileSync } from "node:fs";
import { runCheck, taxYearOptions, defaultTaxYear, routeForYear, validateAnswers, expandTicks, checkDates } from "./engine.ts";

const rules = JSON.parse(readFileSync(new URL("../../../rules/filing-check-rules.json", import.meta.url), "utf8"));
const TODAY = new Date("2026-12-03T12:00:00Z");
const Y = "2025-26";

// Someone who answers "No" to every main question.
const NO = {
  registered_for_sa: "no", hmrc_asked: "no", self_employed: "no", cis_subcontractor: "no", side_activity: ["none"],
  tips_outside_payroll: "no", rents_property: "no", room_in_main_home: "no", sold_shares: "no", crypto_disposals: "no",
  crypto_income: "no", sold_uk_property: "no", savings_or_dividends: "no", child_benefit_household: "no",
  general_partner: "no", foreign_income: "no", director: "no",
};
const check = (extra: Record<string, unknown>, year = Y, today = TODAY) => runCheck(rules, year, { ...NO, ...extra }, today);

let pass = 0, fail = 0;
function t(name: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      got ${JSON.stringify(got)}\n      want ${JSON.stringify(want)}`}`);
}
const has = (r: any, key: string) => r.reasons.some((x: any) => x.key === key);

// --- baseline ---
t("All No → no filing requirement indicated", check({}).result_type, "no_requirement_indicated");
t("All No → completeness 100", check({}).completeness, 100);
t("Nothing answered → more information needed", runCheck(rules, Y, {}, TODAY).result_type, "more_info_needed");

// --- S0 / S1 ---
t("S0 registered → HMRC asked (shown first)", check({ registered_for_sa: "yes" }).reasons[0].rule, "S0");
t("S0 registered → result", check({ registered_for_sa: "yes" }).result_type, "hmrc_asked_to_file");
t("S0 not sure → more info + check account", has(check({ registered_for_sa: "not_sure" }), "S0.check_account"), true);
t("S1 HMRC asked overrides a foreign-income review", check({ hmrc_asked: "yes", foreign_income: "yes" }).result_type, "hmrc_asked_to_file");
t("S1 penalty letter → letter explainer flag", check({ penalty_letter: "yes" }).flags.includes("link_letter_explainer"), true);

// --- S2 not sure is never No ---
t("S2 self-employed not sure → more info", check({ self_employed: "not_sure" }).result_type, "more_info_needed");
t("S2 takings not sure → more info", check({ self_employed: "yes", trading_takings: "not_sure" }).result_type, "more_info_needed");

// --- R1 / R2 ---
t("R1 takings £1,001 → return likely", check({ self_employed: "yes", trading_takings: 1001, wants_to_claim: "no" }).result_type, "return_likely");
t("R1 takings exactly £1,000 → no requirement", check({ self_employed: "yes", trading_takings: 1000, wants_to_claim: "no" }).result_type, "no_requirement_indicated");
t("R2 £800 but wants to claim a loss → may need action", check({ self_employed: "yes", trading_takings: 800, wants_to_claim: "yes" }).result_type, "may_need_action");

// --- R3 CIS ---
const cis = check({ cis_subcontractor: "yes", cis_gross_pay: 24000 });
t("R3 CIS £24,000 gross → return likely", cis.result_type, "return_likely");
t("R3 CIS → refund note flag", cis.flags.includes("cis_refund_note"), true);
t("R3 not sure if self-employed → review", check({ cis_subcontractor: "not_sure" }).result_type, "review_recommended");

// --- R4 side income ---
t("R4 Vinted reseller £2,500 → return likely", check({ side_activity: ["buy_to_resell"], side_takings: 2500 }).result_type, "return_likely");
t("R4 own unwanted items only → no requirement", check({ side_activity: ["own_unwanted_items"] }).result_type, "no_requirement_indicated");
t("R4 activity not sure → review", check({ side_activity: ["not_sure"] }).result_type, "review_recommended");
t("R4 gig work £600 → no requirement", check({ side_activity: ["gig_or_services"], side_takings: 600 }).result_type, "no_requirement_indicated");

// --- R5 tips ---
t("R5 tips outside payroll → may need action", check({ tips_outside_payroll: "yes" }).result_type, "may_need_action");

// --- R6 / R7 property ---
t("R6 rent £9,000 → return likely", check({ rents_property: "yes", gross_rent: 9000 }).result_type, "return_likely");
t("R6 rent £900 → no requirement", check({ rents_property: "yes", gross_rent: 900 }).result_type, "no_requirement_indicated");
t("R7 lodger £7,000 furnished → no requirement", check({ room_in_main_home: "yes", room_furnished: "yes", room_receipts: 7000, room_income_shared: "no" }).result_type, "no_requirement_indicated");
t("R7 lodger £8,000 furnished → return likely", check({ room_in_main_home: "yes", room_furnished: "yes", room_receipts: 8000, room_income_shared: "no" }).result_type, "return_likely");
t("R7 shared £4,000 (limit £3,750) → return likely", check({ room_in_main_home: "yes", room_furnished: "yes", room_receipts: 4000, room_income_shared: "yes" }).result_type, "return_likely");
t("R7 unfurnished room £2,000 → R6 return likely", check({ room_in_main_home: "yes", room_furnished: "no", room_receipts: 2000 }).reasons[0].key, "R6.unfurnished_room");

// --- R8 / R9 gains ---
t("R8 share gains £3,500 → return likely", check({ sold_shares: "yes", total_gains: 3500, total_proceeds: 20000 }).result_type, "return_likely");
t("R8 gains £2,000, proceeds £60,000 → review", check({ sold_shares: "yes", total_gains: 2000, total_proceeds: 60000 }).result_type, "review_recommended");
t("R8 gains £2,000 + crypto £1,500 → return likely", check({ sold_shares: "yes", total_gains: 2000, total_proceeds: 10000, crypto_disposals: "yes", crypto_gain_known: "yes", crypto_gain: 1500 }).result_type, "return_likely");
t("R9 crypto gain unknown → review", check({ crypto_disposals: "yes", crypto_gain_known: "no" }).result_type, "review_recommended");
t("R9 crypto from staking → review", check({ crypto_income: "yes" }).result_type, "review_recommended");

// --- R10 UK property ---
const btl = check({ sold_uk_property: "yes", main_home_throughout: "no", gain_after_relief: 40000 });
t("R10 buy-to-let sold → return likely", btl.result_type, "return_likely");
t("R10 buy-to-let → 60-day flag", btl.flags.includes("cgt_uk_property_60_day"), true);
t("R10 main home throughout → contact HMRC (may need action)", has(check({ sold_uk_property: "yes", main_home_throughout: "yes" }), "R10.full_prr_contact_hmrc"), true);
t("R10 partly, gain £2,000 after relief → review", check({ sold_uk_property: "yes", main_home_throughout: "partly", gain_after_relief: 2000 }).result_type, "review_recommended");

// --- R11 savings / dividends ---
t("R11 interest £12,000 → return likely", check({ savings_or_dividends: "yes", savings_interest: 12000, dividends: 0, savings_over_allowance: "yes" }).result_type, "return_likely");
t("R11 interest £3,000 over allowance → may need action", check({ savings_or_dividends: "yes", savings_interest: 3000, dividends: 0, savings_over_allowance: "yes" }).result_type, "may_need_action");
t("R11 interest £400 within allowance → no requirement", check({ savings_or_dividends: "yes", savings_interest: 400, dividends: 0, savings_over_allowance: "no" }).result_type, "no_requirement_indicated");

// --- R12 HICBC ---
t("R12 employee over £60k, higher earner → may need action", check({ child_benefit_household: "yes", income_over_hicbc: "yes", higher_earner: "yes", has_paye_income: "yes" }).result_type, "may_need_action");
t("R12 no PAYE income → return likely", check({ child_benefit_household: "yes", income_over_hicbc: "yes", higher_earner: "yes", has_paye_income: "no" }).result_type, "return_likely");
t("R12 with rental income too → R12 becomes return likely", has(check({ child_benefit_household: "yes", income_over_hicbc: "yes", higher_earner: "yes", has_paye_income: "yes", rents_property: "yes", gross_rent: 5000 }), "R12.with_other_return"), true);

// --- R13–R15 ---
t("R13 general partner → return likely", check({ general_partner: "yes" }).result_type, "return_likely");
t("R14 foreign income → review", check({ foreign_income: "yes" }).result_type, "review_recommended");
t("R15 director with dividends → return likely", check({ director: "yes", director_dividends: "yes", director_other_items: "no" }).result_type, "return_likely");
t("R15 director, loan account only → review", check({ director: "yes", director_dividends: "no", director_other_items: "yes" }).result_type, "review_recommended");

// --- S3 registration deadline ---
t("S3 2025-26 not registered, on 3 Dec 2026 → register now", has(check({ self_employed: "yes", trading_takings: 5000, wants_to_claim: "no" }), "S3.register_now"), true);
t("S3 2026-27 not registered → register by 5 Oct 2027", check({ self_employed: "yes", trading_takings: 5000, wants_to_claim: "no" }, "2026-27").reasons.find((r: any) => r.rule === "S3")?.params?.date, "2027-10-05");

// --- S4 MTD ---
t("S4 new starter → only 'MTD may apply later' wording", has(check({ self_employed: "yes", trading_takings: 5000, wants_to_claim: "no" }), "S4.new_starter_later"), true);
const filer = check({ registered_for_sa: "yes", already_files: "yes", qualifying_income_last_return: 35000 });
t("S4 existing filer £35k in 2025-26 → MTD offer", filer.flags.includes("mtd_offer"), true);
t("S4 existing filer £25k in 2025-26 → no MTD offer", check({ registered_for_sa: "yes", already_files: "yes", qualifying_income_last_return: 25000 }).flags.includes("mtd_offer"), false);
t("S4 existing filer £25k in 2026-27 → MTD offer (over £20k)", check({ registered_for_sa: "yes", already_files: "yes", qualifying_income_last_return: 25000 }, "2026-27").flags.includes("mtd_offer"), true);

// --- tax year dropdown ---
t("Default on 3 Dec 2026 → 2025-26", defaultTaxYear(TODAY), "2025-26");
t("Default on 20 Jan 2027 → 2025-26", defaultTaxYear(new Date("2027-01-20T12:00:00Z")), "2025-26");
t("Default on 1 Feb 2027 → 2026-27", defaultTaxYear(new Date("2027-02-01T12:00:00Z")), "2026-27");
t("Default on 1 Jul 2027 → 2026-27", defaultTaxYear(new Date("2027-07-01T12:00:00Z")), "2026-27");
const opts = taxYearOptions(TODAY, rules);
t("Dropdown on 3 Dec 2026 lists 2026-27 first", opts[0].tax_year, "2026-27");
t("Dropdown: 2024-25 is a missed return", opts.find((o: any) => o.tax_year === "2024-25").route, "missed_returns");
t("2027-28 (not approved) on 1 Jul 2027 → not reviewed yet", routeForYear("2027-28", new Date("2027-07-01T12:00:00Z"), rules), "not_reviewed_year");
t("2025-26 on 1 Feb 2027 → missed return", routeForYear("2025-26", new Date("2027-02-01T12:00:00Z"), rules), "missed_returns");
t("Future year refused", routeForYear("2030-31", TODAY, rules), null);
t("Year never reuses another year's rules", (() => { try { runCheck(rules, "2027-28", NO, TODAY); return "ran"; } catch (e) { return (e as Error).message; } })(), "year_not_approved");

// --- answer checks ---
t("Unknown question rejected", validateAnswers({ ni_number: "AB123456C" }).errors, ["unknown:ni_number"]);
t("Bad value rejected", validateAnswers({ self_employed: "maybe" }).errors, ["bad:self_employed"]);
t("Negative amount rejected", validateAnswers({ trading_takings: -5 }).errors, ["bad:trading_takings"]);

// ===== v1.1 tick-box start =====
const T4 = new Date("2026-12-04T12:00:00Z");
const tick = (why: string[], extra: Record<string, unknown> = {}, year = Y, today = T4) => {
  const v = validateAnswers({ why, ...extra });
  const x = expandTicks(v.answers);
  const errs = [...v.errors, ...x.errors, ...checkDates(x.answers, today)];
  if (errs.length) return { errors: errs } as any;
  return runCheck(rules, year, x.answers, today);
};
t("v1.1 rules file is version 1.1", rules.version, "1.1");
t("Tick: None of these → accountant review", tick(["none"]).result_type, "review_recommended");
t("Tick: None of these → S2.none_ticked reason", has(tick(["none"]), "S2.none_ticked"), true);
t("Tick: None + another box → error", tick(["none", "rent"]).errors, ["none_with_others"]);
t("Tick: nothing ticked → refused", tick([]).errors, ["bad:why"]);
t("Tick: only tips → may need action, unticked = No (no 'more info')", tick(["tips"]).result_type, "may_need_action");
t("Tick: self-employed £5,000 → return likely", tick(["self_employed"], { trading_takings: 5000, wants_to_claim: "no" }).result_type, "return_likely");
t("Tick: follow-up for an unticked box is ignored", tick(["tips"], { trading_takings: 50000 }).result_type, "may_need_action");
t("Tick: Vinted reseller £2,500 → return likely", tick(["side_income"], { side_activity: ["buy_to_resell"], side_takings: 2500 }).result_type, "return_likely");
t("Tick: interest only £12,000 → return likely (dividends set to 0)", tick(["interest"], { savings_interest: 12000, savings_over_allowance: "yes" }).result_type, "return_likely");
t("Tick: dividends only £400 within allowance → no requirement", tick(["dividends"], { dividends: 400, savings_over_allowance: "no" }).result_type, "no_requirement_indicated");
t("Tick: Child Benefit box, PAYE, higher earner → may need action", tick(["child_benefit"], { higher_earner: "yes", has_paye_income: "yes" }).result_type, "may_need_action");
t("Tick: crypto box, staking only → review", tick(["crypto"], { crypto_disposals: "no", crypto_income: "yes" }).result_type, "review_recommended");
t("Tick: penalty letter → letter explainer flag", tick(["penalty_letter"]).flags.includes("link_letter_explainer"), true);
t("Tick: director with dividends → return likely", tick(["director"], { director_dividends: "yes", director_other_items: "no" }).result_type, "return_likely");

// S0 v1.1 – Eduard's worked examples (checked on 4 Dec 2026)
const ex1 = tick(["registered"], { registration_date: "2026-11-12", start_date_given: "same_day" });
t("S0 ex1: registered 12 Nov 2026 same day, checking 2025/26 → not covered", has(ex1, "S0.starts_later"), true);
t("S0 ex1: → no requirement indicated (other boxes decide)", ex1.result_type, "no_requirement_indicated");
t("S0 ex1: return needed from 2026/27", ex1.reasons.find((r: any) => r.key === "S0.starts_later").params.start_year, "2026/27");
const ex2 = tick(["registered"], { registration_date: "2026-11-01", start_date_given: "different", start_date: "2025-06-01" });
t("S0 ex2: backdated start 1 June 2025 → HMRC expects 2025/26", ex2.result_type, "hmrc_asked_to_file");
t("S0 ex2: years list", ex2.reasons.find((r: any) => r.key === "S0.years_list").params.years, "2025/26");
t("S0 ex2: checking 2026/27 → years 2025/26, 2026/27", tick(["registered"], { registration_date: "2026-11-01", start_date_given: "different", start_date: "2025-06-01" }, "2026-27").reasons.find((r: any) => r.key === "S0.years_list").params.years, "2025/26, 2026/27");
const ex3 = tick(["registered"], { registration_date: "2024-04-05", start_date_given: "different", start_date: "2024-04-10" });
t("S0 ex3: registered 5 Apr 2024, start 10 Apr 2024 → years 2024/25, 2025/26", ex3.reasons.find((r: any) => r.key === "S0.years_list").params.years, "2024/25, 2025/26");
t("S0 ex3: 2024/25 shown as missed", ex3.reasons.find((r: any) => r.key === "S0.missed").params.missed, "2024/25");
t("S0 ex3: check 2023/24 in business tax account", ex3.reasons.find((r: any) => r.key === "S0.check_reg_year").params.reg_year, "2023/24");
t("S0 ex4: start more than 30 days after registration → error", tick(["registered"], { registration_date: "2026-03-03", start_date_given: "different", start_date: "2026-05-10" }).errors, ["start_more_than_30_days_after_registration"]);
t("S0: start exactly 30 days after registration → allowed", tick(["registered"], { registration_date: "2026-03-03", start_date_given: "different", start_date: "2026-04-02" }).errors, undefined);
t("S0: registration date in the future → error", tick(["registered"], { registration_date: "2027-01-10", start_date_given: "same_day" }).errors, ["registration_in_future"]);
t("S0: registration date missing → error", tick(["registered"], { start_date_given: "same_day" }).errors, ["registration_date_missing"]);
const dr = tick(["registered"], { registration_date: "2025-09-01", start_date_given: "dont_remember" });
t("S0: don't remember → registration date used, HMRC expects 2025/26", dr.result_type, "hmrc_asked_to_file");
t("S0: don't remember → note to check", has(dr, "S0.dont_remember"), true);
t("S0: registered + MTD existing filer £35k → MTD offer", tick(["registered"], { registration_date: "2019-05-01", start_date_given: "same_day", already_files: "yes", qualifying_income_last_return: 35000 }).flags.includes("mtd_offer"), true);
t("S0: long-registered → missed years flag", tick(["registered"], { registration_date: "2019-05-01", start_date_given: "same_day" }).flags.includes("missed_returns"), true);
t("S0 shown first, before other reasons", tick(["registered", "foreign_income" as any].slice(0, 1).concat(["abroad"]), { registration_date: "2025-09-01", start_date_given: "same_day" }).reasons[0].rule, "S0");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
