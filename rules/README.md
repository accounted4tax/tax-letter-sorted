# Rules library

One JSON file per HMRC letter type, agreed with Eduard Husaru MAAT. The app reads these to recognise a letter, explain it and decide the appeal route.

| File | Letter |
|---|---|
| sa-late-filing-100.json | SA £100 late filing penalty (SA326D) |
| sa-late-filing-later.json | SA daily, 6-month and 12-month late filing penalties (SA370) |
| sa-late-payment.json | SA late payment penalties (SA370) |
| sa-notice-to-file.json | Notice to file a return (SA316) – explanation only |
| nudge-letters.json | Nudge letters incl. online platform sellers – explanation only |
| p800.json | P800 tax calculation – explanation only |
| simple-assessment.json | Simple Assessment (PA302) – explanation only |
| ct-late-filing.json | Corporation Tax late filing penalty – appeal letter |
| companies-house-late-filing.json | Companies House late filing penalty (not HMRC) – appeal letter |

## "Do I need a tax return?" checker

`filing-check-rules.json` holds every rule for the filing checker in one file: version 1.0, approved by Eduard on 3 December 2026, for 2025-26 and 2026-27. Each rule carries its ID, name, tax years, GOV.UK source, date checked, plain-English explanation, questions, result, limitations, status and version. Fixed rules only – no AI. A tax year missing from `tax_years_approved` is never checked with another year's rules.

Backups: Google Drive › Tax Letter Sorted › Rules library.
