# Builds the question part of /do-i-need-a-tax-return/index.html from the approved wording in lang/en.json
# (so the questions are in the page HTML for search engines, and match the language file exactly).
# Rules v1.1 layout: tick boxes first, then follow-up questions only for the boxes ticked.
# Usage: python3 tools/build_checker_page.py .   (rewrites the block between the BUILD markers)
import json, html, sys, re

root = sys.argv[1]
en = json.load(open(f"{root}/lang/en.json"))
fc = en["fc"]; Q = fc["q"]; P = fc["page"]; W = fc["why"]
e = lambda s: html.escape(s, quote=True)
STATIC = {"{allowance}": "1,000", "{threshold}": "60,000"}   # shown before the script fills in the year's approved figures
def st(s):
    for k, v in STATIC.items(): s = s.replace(k, v)
    return s

BOXES = ["registered", "hmrc_asked", "penalty_letter", "self_employed", "cis", "side_income", "tips", "rent", "room",
         "shares", "crypto", "property_sale", "interest", "dividends", "child_benefit", "partnership", "abroad", "director", "none"]

# follow-up groups: box(es) → [(question id, type, condition inside the group)]
GROUPS = [
 ("registered", [("registration_date", "date", None), ("start_date_given", "radio3", None), ("start_date", "date", "start_date_given:different"),
                 ("already_files", "yn", None), ("qualifying_income_last_return", "amount", "already_files:yes")]),
 ("self_employed", [("trading_takings", "amount", None), ("wants_to_claim", "yn", "trading_takings:<=allowance")]),
 ("cis", [("cis_gross_pay", "amount", None)]),
 ("side_income", [("side_activity", "multi", None), ("side_takings", "amount", "side_activity:buy_to_resell|make_to_sell|gig_or_services")]),
 ("rent", [("gross_rent", "amount", None)]),
 ("room", [("room_furnished", "yn", None), ("room_receipts", "amount", None), ("room_income_shared", "yn", None)]),
 ("shares", [("total_gains", "amount", None), ("total_proceeds", "amount", None)]),
 ("crypto", [("crypto_disposals", "yn", None), ("crypto_gain_known", "yn", "crypto_disposals:yes"), ("crypto_gain", "amount", "crypto_gain_known:yes"), ("crypto_income", "yn", None)]),
 ("property_sale", [("main_home_throughout", "home", None), ("gain_after_relief", "amount", "main_home_throughout:partly|no")]),
 ("interest", [("savings_interest", "amount", None)]),
 ("dividends", [("dividends", "amount", None)]),
 ("interest|dividends", [("savings_over_allowance", "yn", None)]),
 ("child_benefit", [("higher_earner", "yn", None), ("has_paye_income", "yn", None)]),
 ("director", [("director_dividends", "yn", None), ("director_other_items", "yn", None)]),
]
VARS = {"wants_to_claim": "allowance"}

def radio(qid, val, label_key, label):
    return f'<label class="opt"><input type="radio" name="{qid}" value="{val}"><span data-i18n="{label_key}">{e(label)}</span></label>'

def question(qid, typ, cond):
    q = Q[qid]; var = VARS.get(qid, "")
    attrs = f' data-q="{qid}" data-type="{typ}"' + (f' data-if="{cond}"' if cond else "") + (" hidden" if cond else "")
    o = [f'  <fieldset class="q"{attrs}>', f'    <legend data-i18n="fc.q.{qid}.q">{e(st(q["q"]))}</legend>']
    if q.get("help"):
        o.append(f'    <span class="hint" data-i18n="fc.q.{qid}.help" data-var="{var}">{e(st(q["help"]))}</span>')
    if typ == "yn":
        o.append('    <div class="stack fcopts">' + "".join(radio(qid, v, f"fc.page.{v}", P[v]) for v in ["yes", "no", "not_sure"]) + "</div>")
    elif typ == "home":
        o.append('    <div class="stack fcopts">' + "".join(radio(qid, v, f"fc.page.{v}", P[v]) for v in ["yes", "partly", "no", "not_sure"]) + "</div>")
    elif typ == "radio3":
        o.append('    <div class="stack fcopts">' + "".join(radio(qid, k, f"fc.q.{qid}.options.{k}", v) for k, v in q["options"].items()) + "</div>")
    elif typ == "multi":
        o.append('    <div class="stack fcopts">' + "".join(
            f'<label class="opt"><input type="checkbox" name="{qid}" value="{k}"><span data-i18n="fc.q.{qid}.options.{k}">{e(v)}</span></label>'
            for k, v in q["options"].items() if k != "none") + "</div>")
    elif typ == "date":
        o.append(f'    <label class="field"><span class="sr" data-i18n="fc.q.{qid}.q">{e(q["q"])}</span><input type="date" name="{qid}"></label>')
    else:
        o.append(f'    <label class="field"><span class="sr" data-i18n="fc.q.{qid}.q">{e(q["q"])}</span>'
                 f'<span class="fcmoney">£<input type="number" inputmode="decimal" min="0" step="0.01" name="{qid}" autocomplete="off"></span></label>')
        o.append(f'    <label class="check"><input type="checkbox" name="{qid}__ns"><span data-i18n="fc.page.amount_not_sure">{e(P["amount_not_sure"])}</span></label>')
    o.append("  </fieldset>")
    return "\n".join(o)

out = ['<!-- BUILD:checker-questions (tools/build_checker_page.py) -->',
       '<section class="stack" id="fc-why" hidden>',
       '  <fieldset class="q" data-q="why" data-type="why">',
       f'    <legend data-i18n="fc.why.heading">{e(W["heading"])}</legend>',
       '    <div class="stack fcopts">']
for b in BOXES:
    var = ' data-var="threshold"' if "{threshold}" in W[b] else ""
    out.append(f'      <label class="opt"><input type="checkbox" name="why" value="{b}"><span data-i18n="fc.why.{b}"{var}>{e(st(W[b]))}</span></label>')
out += ['    </div>', '  </fieldset>', '</section>', '<section class="stack" id="fc-follow" hidden>']
for boxes, qs in GROUPS:
    first = boxes.split("|")[0]
    title = "" if "|" in boxes else f'\n  <h2 data-i18n="fc.why.{first}"{" data-var=\"threshold\"" if "{threshold}" in W[first] else ""}>{e(st(W[first]))}</h2>'
    out.append(f'<div class="stack fcgroup" data-box="{boxes}" hidden>{title}')
    for qid, typ, cond in qs: out.append(question(qid, typ, cond))
    out.append("</div>")
out += ['</section>', '<!-- /BUILD:checker-questions -->']
block = "\n".join(out)

page_path = f"{root}/do-i-need-a-tax-return/index.html"
page = open(page_path).read()
new, n = re.subn(r"<!-- BUILD:checker-questions.*?<!-- /BUILD:checker-questions -->", lambda m: block, page, flags=re.S)
if n != 1: sys.exit("BUILD markers not found in " + page_path)
open(page_path, "w").write(new)
print("questions block rebuilt:", len(block), "characters")
