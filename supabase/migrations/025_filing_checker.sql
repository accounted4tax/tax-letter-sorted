-- "Do I need a tax return?" checker – tables (Week 1, 3 Dec 2026)
-- Row level security ON, no public policies: only Edge Functions (service role) read or write.
-- No NI number, UTR, bank details or documents are stored for the free check.

-- ---------- approved rule sets (copied from rules/filing-check-rules.json) ----------
create table if not exists public.checker_rule_sets (
  version text primary key,                         -- e.g. '1.0'
  status text not null default 'draft' check (status in ('draft','approved','retired')),
  tax_years text[] not null,                        -- years this set is approved for, e.g. {2025-26,2026-27}
  approved_by text,
  approved_on date,
  rules jsonb not null,                             -- the whole rules file
  created_at timestamptz not null default now(),
  check (status <> 'approved' or (approved_by is not null and approved_on is not null))
);

-- ---------- reference numbers ----------
create sequence if not exists public.filing_check_ref_seq start 1;

-- ---------- one row per checker visit (answers are temporary) ----------
create table if not exists public.filing_checks (
  id uuid primary key default gen_random_uuid(),
  ref text unique not null default ('FC-' || lpad(nextval('public.filing_check_ref_seq')::text, 4, '0')),
  created_at timestamptz not null default now(),
  language text not null default 'en' check (language in ('en','ro','pl','bg','lt','ar','ur')),
  entry_page text not null default 'main' check (entry_page in ('main','side-income','selling-online','ro-main','letter-link')),
  tax_year text not null check (tax_year ~ '^[0-9]{4}-[0-9]{2}$'),
  route text not null default 'checker' check (route in ('checker','not_reviewed_year','missed_returns')),
  answers jsonb not null default '{}'::jsonb,       -- deleted by the clean-up job
  private_token text unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- only if they ask for the emailed summary
  email text,
  marketing_consent boolean not null default false,
  marketing_consent_at timestamptz,
  summary_sent_at timestamptz,
  -- if they buy something
  product text not null default 'free' check (product in ('free','option2','option3','sa_registration','first_return','bundle','mtd','missed_returns')),
  customer_id uuid references public.customers(id) on delete set null,
  case_id uuid references public.cases(id) on delete set null,
  -- retention
  delete_after timestamptz default (now() + interval '30 days'),
  data_deleted_at timestamptz
);
create index if not exists filing_checks_delete_after_idx on public.filing_checks (delete_after) where data_deleted_at is null;

-- ---------- results: which rules version gave which result ----------
create table if not exists public.filing_check_results (
  id uuid primary key default gen_random_uuid(),
  check_id uuid not null references public.filing_checks(id) on delete cascade,
  rules_version text not null references public.checker_rule_sets(version),
  result_type text not null check (result_type in (
    'hmrc_asked_to_file','return_likely','review_recommended','may_need_action',
    'other_reporting_issue','more_info_needed','no_requirement_indicated')),
  rules_applied text[] not null default '{}',       -- e.g. {S0,R1,S3}
  flags text[] not null default '{}',               -- e.g. {cgt_uk_property_60_day}
  reasons jsonb not null default '[]'::jsonb,       -- reason keys shown to the user
  completeness smallint not null check (completeness between 0 and 100), -- how complete the answers are, never "chance of being right"
  created_at timestamptz not null default now()
);
create index if not exists filing_check_results_check_idx on public.filing_check_results (check_id);

alter table public.checker_rule_sets    enable row level security;
alter table public.filing_checks        enable row level security;
alter table public.filing_check_results enable row level security;
