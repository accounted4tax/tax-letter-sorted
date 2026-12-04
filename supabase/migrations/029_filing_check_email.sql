-- Filing checker: emailed explanation (4 Dec 2026)
-- email_type list checked in pg_constraint first; 'filing_check_summary' added.
alter table public.email_log drop constraint if exists email_log_email_type_check;
alter table public.email_log add constraint email_log_email_type_check check (email_type in
  ('appeal_pdf','case_link','payment_link','id_request','ready_to_sign','posted','callback_confirm','help_confirm','hmrc_code_request','appeal_ready','other','filing_check_summary'));
alter table public.email_log add column if not exists filing_check_id uuid references public.filing_checks(id) on delete set null;
alter table public.filing_checks add column if not exists email_sends smallint not null default 0 check (email_sends between 0 and 3);
