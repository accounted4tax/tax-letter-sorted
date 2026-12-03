-- Filing checker: answers kept 14 days (Eduard, 3 Dec 2026), not 30.
alter table public.filing_checks alter column delete_after set default (now() + interval '14 days');
