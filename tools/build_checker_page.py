import json, html, sys
root = sys.argv[1]
en = json.load(open(f"{root}/lang/en.json"))
fc = en["fc"]; Q = fc["q"]; P = fc["page"]
e = lambda s: html.escape(s, quote=True)

# (section, id, type, condition)  type: yn | yno (yes/no only) | amount | multi | home
LAYOUT = [
 (1,"registered_for_sa","yn",None),(1,"hmrc_asked","yn",None),(1,"penalty_letter","yno","hmrc_asked:yes"),
 (2,"self_employed","yn",None),(2,"trading_takings","amount","self_employed:yes"),(2,"wants_to_claim","yn","self_employed:yes"),
 (2,"cis_subcontractor","yn",None),(2,"cis_gross_pay","amount","cis_subcontractor:yes"),
 (2,"side_activity","multi",None),(2,"side_takings","amount","side_activity:buy_to_resell|make_to_sell|gig_or_services"),
 (2,"tips_outside_payroll","yn",None),
 (3,"rents_property","yn",None),(3,"gross_rent","amount","rents_property:yes"),
 (3,"room_in_main_home","yn",None),(3,"room_furnished","yn","room_in_main_home:yes"),(3,"room_receipts","amount","room_in_main_home:yes"),(3,"room_income_shared","yn","room_in_main_home:yes"),
 (4,"sold_shares","yn",None),(4,"total_gains","amount","sold_shares:yes"),(4,"total_proceeds","amount","sold_shares:yes"),
 (4,"crypto_disposals","yn",None),(4,"crypto_gain_known","yn","crypto_disposals:yes"),(4,"crypto_gain","amount","crypto_gain_known:yes"),
 (4,"crypto_income","yn",None),(4,"sold_uk_property","yn",None),(4,"main_home_throughout","home","sold_uk_property:yes"),(4,"gain_after_relief","amount","main_home_throughout:partly|no"),
 (5,"savings_or_dividends","yn",None),(5,"savings_interest","amount","savings_or_dividends:yes"),(5,"dividends","amount","savings_or_dividends:yes"),(5,"savings_over_allowance","yn","savings_or_dividends:yes"),
 (6,"child_benefit_household","yn",None),(6,"income_over_hicbc","yn","child_benefit_household:yes"),(6,"higher_earner","yn","child_benefit_household:yes"),(6,"has_paye_income","yn","child_benefit_household:yes"),
 (7,"general_partner","yn",None),(7,"foreign_income","yn",None),(7,"director","yn",None),(7,"director_dividends","yn","director:yes"),(7,"director_other_items","yn","director:yes"),
 (8,"already_files","yn","registered_for_sa:yes"),(8,"qualifying_income_last_return","amount","already_files:yes"),
]
VARS = {"wants_to_claim":"allowance", "income_over_hicbc":"threshold"}

def radio(qid, val, key):
    return f'<label class="opt"><input type="radio" name="{qid}" value="{val}"><span data-i18n="fc.page.{key}">{e(P[key])}</span></label>'

out = []
for sec in range(1, 9):
    out.append(f'<section class="stack fcsec" data-section="{sec}" hidden>')
    out.append(f'  <h2 data-i18n="fc.sections.{sec}">{e(fc["sections"][str(sec)])}</h2>')
    for s, qid, typ, cond in LAYOUT:
        if s != sec: continue
        q = Q[qid]
        var = VARS.get(qid)
        varattr = ""
        attrs = f' data-q="{qid}" data-type="{typ}"' + (f' data-if="{cond}"' if cond else "") + (" hidden" if cond else "")
        out.append(f'  <fieldset class="q"{attrs}>')
        out.append(f'    <legend data-i18n="fc.q.{qid}.q" data-var="{var or ""}">{e(q["q"].replace("{threshold}","60,000"))}</legend>')
        if q.get("help"):
            out.append(f'    <span class="hint" data-i18n="fc.q.{qid}.help"{varattr} data-var="{var or ""}">{e(q["help"].replace("{allowance}","1,000"))}</span>')
        if typ in ("yn", "yno", "home"):
            opts = ["yes","no"] + (["not_sure"] if typ=="yn" else []) if typ != "home" else ["yes","partly","no","not_sure"]
            out.append('    <div class="stack fcopts">' + "".join(radio(qid, v, v) for v in opts) + '</div>')
        elif typ == "multi":
            out.append('    <div class="stack fcopts">' + "".join(
                f'<label class="opt"><input type="checkbox" name="{qid}" value="{k}"><span data-i18n="fc.q.{qid}.options.{k}">{e(v)}</span></label>'
                for k, v in q["options"].items()) + '</div>')
        else:
            out.append(f'    <label class="field"><span class="sr" data-i18n="fc.q.{qid}.q">{e(q["q"])}</span>'
                       f'<span class="fcmoney">£<input type="number" inputmode="decimal" min="0" step="0.01" name="{qid}" autocomplete="off"></span></label>')
            out.append(f'    <label class="check"><input type="checkbox" name="{qid}__ns"><span data-i18n="fc.page.amount_not_sure">{e(P["amount_not_sure"])}</span></label>')
        out.append('  </fieldset>')
    out.append('</section>')
print("\n".join(out))
