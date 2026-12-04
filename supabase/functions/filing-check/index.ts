// filing-check: "Do I need a tax return?" checker, server side. Fixed rules only – no AI.
//   years  – tax year dropdown (built from today's date) with the default year and each year's route
//   check  – validates the answers, applies the approved rules, saves answers + result (with the rules version used)
//   get    – reopens a saved result from its private link (with the full explanation)
//   email  – emails the full explanation (Brevo), at most 3 times per check; marketing consent is a separate, unticked choice
// Rules come from public.checker_rule_sets (status 'approved'); a year without approved rules is never checked.
import { createClient } from "npm:@supabase/supabase-js@2";
import { runCheck, taxYearOptions, routeForYear, validateAnswers, expandTicks, checkDates } from "./engine.ts";
import { buildExplanation, summaryOf } from "./explain.ts";

const SITE = "https://taxletters.accounted4tax.co.uk";
const PAGE = SITE + "/do-i-need-a-tax-return/";
const SENDER = { name: "Tax Letter Sorted", email: "letters@accounted4tax.co.uk" };

// Wording comes from the site's language files (same text as the page). Falls back to English per section.
async function wording(lang: string) {
  const load = async (x: string) => { try { const r = await fetch(`${SITE}/lang/${x}.json`, { cache: "no-store" }); return r.ok ? await r.json() : {}; } catch { return {}; } };
  const en = await load("en");
  const dict = lang === "en" ? en : await load(lang);
  const fc: Record<string, any> = { ...(en.fc ?? {}) };
  for (const [k, v] of Object.entries(dict.fc ?? {})) fc[k] = (typeof v === "object" && v && !Array.isArray(v)) ? { ...(fc[k] ?? {}), ...(v as object) } : v;
  return fc;
}
async function ruleSetByVersion(version: string): Promise<Record<string, any> | null> {
  const { data } = await db.from("checker_rule_sets").select("version, rules").eq("version", version).single();
  return data ? { ...(data.rules as Record<string, any>), version: data.version } : null;
}

const LANGS = ["en", "ro", "pl", "bg", "lt", "ar", "ur"];
const ENTRY_PAGES = ["main", "side-income", "selling-online", "ro-main", "letter-link"];

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

type Obj = Record<string, any>;

// Approved rule set that covers the year (newest approved version first). No year → newest approved.
async function ruleSetFor(taxYear?: string): Promise<Obj | null> {
  let q = db.from("checker_rule_sets").select("version, rules, tax_years").eq("status", "approved").order("approved_on", { ascending: false }).order("created_at", { ascending: false });
  if (taxYear) q = q.contains("tax_years", [taxYear]);
  const { data } = await q.limit(1);
  const row = data?.[0];
  if (!row) return null;
  return { ...(row.rules as Obj), version: row.version };
}

// What the browser gets back: never the answers themselves.
function publicResult(fc: Obj, r: Obj | null) {
  return {
    ref: fc.ref, tax_year: fc.tax_year, route: fc.route, language: fc.language,
    result: r ? {
      result_type: r.result_type, rules_applied: r.rules_applied, flags: r.flags, reasons: r.reasons,
      completeness: r.completeness, rules_version: r.rules_version, deadlines: r.deadlines ?? undefined,
    } : null,
  };
}

Deno.serve(async (req) => {
  const { data: settings } = await db.from("app_settings").select("*").eq("id", 1).single();
  const origin = req.headers.get("origin") ?? "";
  const okOrigin = (settings?.allowed_origins ?? []).includes(origin) || origin.startsWith("http://localhost");
  const cors = {
    "Access-Control-Allow-Origin": okOrigin ? origin : "https://taxletters.accounted4tax.co.uk",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Vary": "Origin",
  };
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply(405, { error: "method" });
  if (!okOrigin) return reply(403, { error: "origin" });

  let body: Obj;
  try { body = await req.json(); } catch { return reply(400, { error: "bad_request" }); }
  if (!settings?.live && (!settings?.preview_code || body.preview !== settings.preview_code)) return reply(403, { error: "closed" });

  const today = new Date();
  try {
    // ---------- tax year dropdown ----------
    if (body.action === "years") {
      const rs = await ruleSetFor();
      return reply(200, { today: today.toISOString().slice(0, 10), years: taxYearOptions(today, rs) });
    }

    // ---------- run a check ----------
    if (body.action === "check") {
      const taxYear = String(body.tax_year ?? "");
      const language = LANGS.includes(String(body.language)) ? String(body.language) : "en";
      const entryPage = ENTRY_PAGES.includes(String(body.entry_page)) ? String(body.entry_page) : "main";
      const rs = await ruleSetFor(taxYear);
      const route = routeForYear(taxYear, today, rs);
      if (!route) return reply(400, { error: "tax_year" });

      // Missed returns and years without approved rules: no check is run, the page shows that route.
      if (route !== "checker") {
        const { data: fc, error } = await db.from("filing_checks")
          .insert({ tax_year: taxYear, language, entry_page: entryPage, route, answers: {} })
          .select("ref, tax_year, route, language, private_token").single();
        if (error) throw new Error("save:" + error.message);
        return reply(200, { ...publicResult(fc, null), link: fc.private_token });
      }

      const v = validateAnswers(body.answers);
      const x = expandTicks(v.answers);
      const errors = [...v.errors, ...x.errors, ...checkDates(x.answers, today)];
      if (errors.length) return reply(400, { error: "answers", details: errors.slice(0, 10) });
      const answers = x.answers;

      const result = runCheck(rs!, taxYear, answers, today);
      const { data: fc, error } = await db.from("filing_checks")
        .insert({ tax_year: taxYear, language, entry_page: entryPage, route, answers })
        .select("id, ref, tax_year, route, language, private_token").single();
      if (error) throw new Error("save:" + error.message);
      const { error: e2 } = await db.from("filing_check_results").insert({
        check_id: fc.id, rules_version: result.rules_version, result_type: result.result_type,
        rules_applied: result.rules_applied, flags: result.flags, reasons: result.reasons, completeness: result.completeness,
      });
      if (e2) throw new Error("save_result:" + e2.message);
      return reply(200, { ...publicResult(fc, result), summary: summaryOf(result), link: fc.private_token });
    }

    // ---------- reopen from the private link ----------
    if (body.action === "get") {
      const token = String(body.link ?? "");
      if (!/^[0-9a-f]{40,80}$/.test(token)) return reply(400, { error: "bad_request" });
      const { data: fc } = await db.from("filing_checks").select("id, ref, tax_year, route, language, data_deleted_at").eq("private_token", token).single();
      if (!fc || fc.data_deleted_at) return reply(404, { error: "not_found" });
      const { data: r } = await db.from("filing_check_results").select("*").eq("check_id", fc.id).order("created_at", { ascending: false }).limit(1);
      let row = r?.[0] ?? null;
      if (row) {
        const rs = await ruleSetFor(fc.tax_year);
        const yr = rs?.tax_years_approved?.[fc.tax_year];
        if (yr) row = { ...row, deadlines: { register_by: yr.register_by, paper_return_due: yr.paper_return_due, online_return_and_payment_due: yr.online_return_and_payment_due } };
      }
      if (!row) return reply(200, publicResult(fc, null));
      const rs = await ruleSetByVersion(row.rules_version);
      const words = await wording(fc.language);
      const ex = buildExplanation({ result: { ...row, tax_year: fc.tax_year }, rules: rs ?? {}, fc: words, lang: "en",
        yearLabel: rs?.tax_years_approved?.[fc.tax_year]?.label ?? fc.tax_year, site: SITE, link: PAGE + "#r=" + token });
      const { html: _h, text: _t, subject: _s, ...explanation } = ex;
      return reply(200, { ...publicResult(fc, row), summary: summaryOf(row), explanation });
    }

    // ---------- email the full explanation ----------
    if (body.action === "email") {
      const token = String(body.link ?? "");
      const email = String(body.email ?? "").trim().toLowerCase();
      if (!/^[0-9a-f]{40,80}$/.test(token)) return reply(400, { error: "bad_request" });
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return reply(400, { error: "bad_email" });
      const marketing = body.marketing === true;
      const { data: fc } = await db.from("filing_checks").select("id, ref, tax_year, language, email_sends, data_deleted_at").eq("private_token", token).single();
      if (!fc || fc.data_deleted_at) return reply(404, { error: "not_found" });
      if ((fc.email_sends ?? 0) >= 3) return reply(429, { error: "limit" });
      const { data: rr } = await db.from("filing_check_results").select("*").eq("check_id", fc.id).order("created_at", { ascending: false }).limit(1);
      const row = rr?.[0];
      if (!row) return reply(404, { error: "not_found" });
      const key = Deno.env.get("BREVO_API_KEY");
      if (!key) throw new Error("brevo_not_configured");
      const rs = await ruleSetByVersion(row.rules_version);
      const words = await wording(fc.language);
      const ex = buildExplanation({ result: { ...row, tax_year: fc.tax_year }, rules: rs ?? {}, fc: words, lang: "en",
        yearLabel: rs?.tax_years_approved?.[fc.tax_year]?.label ?? fc.tax_year, site: SITE, link: PAGE + "#r=" + token });
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ sender: SENDER, to: [{ email }], subject: ex.subject, htmlContent: ex.html, textContent: ex.text, tags: ["filing_check_summary"] }),
      });
      const j = await res.json().catch(() => ({}));
      await db.from("email_log").insert({ filing_check_id: fc.id, recipient: email, email_type: "filing_check_summary",
        provider_message_id: j.messageId ?? null, status: res.ok ? "sent" : "failed" });
      if (!res.ok) throw new Error("brevo_" + res.status);
      const upd: Record<string, unknown> = { email, summary_sent_at: new Date().toISOString(), email_sends: (fc.email_sends ?? 0) + 1 };
      if (marketing) { upd.marketing_consent = true; upd.marketing_consent_at = new Date().toISOString(); }
      await db.from("filing_checks").update(upd).eq("id", fc.id);
      return reply(200, { sent: true });
    }

    return reply(400, { error: "action" });
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    // No answers or personal data in the log – only the action and the error.
    await db.from("audit_log").insert({ actor: "system", action: "filing_check_error", detail: { action: body.action, error: msg.slice(0, 300) } });
    return reply(500, { error: "server" });
  }
});
