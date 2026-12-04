// Tests for the explanation builder. Run: node --experimental-strip-types explain.test.ts
import { readFileSync, writeFileSync } from "node:fs";
import { runCheck, validateAnswers, expandTicks } from "./engine.ts";
import { buildExplanation, summaryOf, verdictOf } from "./explain.ts";
const rules = JSON.parse(readFileSync(new URL("../../../rules/filing-check-rules.json", import.meta.url), "utf8"));
const en = JSON.parse(readFileSync(new URL("../../../lang/en.json", import.meta.url), "utf8"));
const T = new Date("2026-12-04T12:00:00Z");
const go = (why: string[], extra: any = {}) => runCheck(rules, "2025-26", expandTicks(validateAnswers({ why, ...extra }).answers).answers, T);
const ex = (r: any) => buildExplanation({ result: r, rules, fc: en.fc, yearLabel: "6 April 2025 to 5 April 2026", site: "https://taxletters.accounted4tax.co.uk", link: "https://taxletters.accounted4tax.co.uk/do-i-need-a-tax-return/?r=TEST" });
let pass = 0, fail = 0;
const t = (n: string, got: any, want: any) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}${ok ? "" : `\n   got ${JSON.stringify(got)}\n   want ${JSON.stringify(want)}`}`); };

const reg = go(["registered", "side_income"], { registration_date: "2024-04-05", start_date_given: "different", start_date: "2024-04-10", already_files: "no", side_activity: ["buy_to_resell"], side_takings: 2500 });
const e1 = ex(reg);
t("Registered + Vinted → Yes, HMRC is expecting", e1.answer, "Yes – HMRC is expecting a tax return from you");
t("Because line for registration lists the years", e1.why[0], "Because you registered for Self Assessment with a start date of 10 April 2024, HMRC expects tax returns for 2024/25 and 2025/26.");
t("Because line for Vinted", e1.why[1], "Because you sold on Vinted, eBay or similar, or did gig work or other side work, and your takings were more than £1,000.");
t("Headings in tick-box order", e1.explained.map((g: any) => g.heading), ["Registration", "Online selling and side income", "Making Tax Digital"]);
t("Summary headings for the screen", summaryOf(reg).headings, ["registered", "side_income", "mtd"]);
t("Subject line", e1.subject, "Your tax return check for 6 April 2025 to 5 April 2026: Yes – HMRC is expecting a tax return from you");
t("No raw keys or {placeholders} left in the email", /\{[a-z_]+\}|S[0-9]\.|R[0-9]+\./.test(e1.text), false);
writeFileSync("/home/claude/work/email_registered.html", e1.html);

const se = ex(go(["self_employed"], { trading_takings: 5000 }));
t("Self-employed £5,000 → Yes, likely", se.answer, "Yes – you are likely to need a tax return");
t("…with register and first-return buttons", se.buttons.map((b: any) => b.text), ["Register me for Self Assessment – £19.99", "Do my first tax return – £119", "Accountant check – £39"]);

const no = ex(go(["side_income"], { side_activity: ["own_unwanted_items"] }));
t("Own unwanted items only → No", no.answer, "No – your answers don't show you need a tax return");
t("…no 'Why you need a tax return' section", no.why.length, 0);

const tips = ex(go(["tips"]));
t("Tips only → tell HMRC", tips.verdict, "tell_hmrc");
t("…tips text goes in Things to check", tips.check.length, 1);
const none = ex(go(["none"]));
t("None of these → We need more information", none.answer, "We need more information");
writeFileSync("/home/claude/work/email_none.html", none.html);

const prop = ex(go(["property_sale"], { main_home_throughout: "no", gain_after_relief: 40000 }));
t("Buy-to-let sale → 60-day note under Selling a UK property", prop.explained.find((g: any) => g.heading === "Selling a UK property").items.some((i: string) => i.startsWith("Separate deadline")), true);
t("verdictOf covers all 7 result types", ["hmrc_asked_to_file", "return_likely", "review_recommended", "may_need_action", "other_reporting_issue", "more_info_needed", "no_requirement_indicated"].map(verdictOf), ["yes_expected", "yes_likely", "more_info", "tell_hmrc", "tell_hmrc", "more_info", "no"]);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
