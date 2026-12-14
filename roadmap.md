# Pricing and menu follow-through
- [x] Remove active Fried Catfish choices; preserve retired selections and Fried Fish.
- [x] Make pricing apply/undo and schedule updates authoritative; verify failure safety with rollback-only database checks.
- [x] Separate resend pricing lock from the original seven-day validity date.
- [x] Run regression and viewport checks; document next-pass blockers and unresolved edge cases.
- [x] Unify package matching and service-specific price anchors; expose dietary context without invented surcharges.
- [x] Resolve menu labels in quote review and client operational descriptions; retain legacy IDs.
- [x] Add regression checks and verify public menu/forms at phone and desktop sizes; fix picker Escape navigating backward.
- [x] Deploy pricing service and document remaining risks and unavailable end-to-end checks.
- [ ] Verify signed-in pricing apply/undo, resend, payment freeze and staff BEO end to end — blocked by externally managed Supabase session access.
- [x] Verify active production pricing rules — 54 active; duplicate generic Chafer Rental rules flagged for owner review.
- [x] Record the next-pass priorities and unresolved checkout/ACH, schedule-generator, delivery, document and history risks in the review.
# Payment plan and documents
- [x] One 10/40/50 plan (31+ 10/40/50, 15-30 50/50, <=14 100%); old 60/40 removed from every generator and the database fallback.
- [x] Emails and invoices use the website's item names.
- [x] Log every estimate email attempt, including failures.
- [ ] Signed-in end-to-end check (send, pay, undo) - needs a live admin session in the preview.
# Admin design review
- [x] Phase 1: tablet fix - events and submissions show cards below 1024px (two-up from 768px) and a table from 1024px that never scrolls sideways; top bar fits at 1024px; cream/amber tinted fills removed across admin; unused event pop-up removed.
- [x] Phase 2: one status row (New submissions, Awaiting deposit, Past due) replaces the stacked banners and the tip box; lists open on tap; first event is above the fold on phones.
- [x] Phase 3: bottom bar is Events, Billing, Staff, More; Reports, Settings, Guide and Sign out sit under More.
- [x] Table density: two-line Customer and Total columns, quiet dot status pills, one main action plus a More menu per event.
- [x] Touch targets of 44px for table actions on touch laptops and landscape tablets.
- [x] Flat surfaces across admin and staff: no raised cards, glows or hover lifts.
- [x] Calm palette: slate buttons, green approve/pay, red only for overdue, failed, cancel and delete; red fills and thick red borders removed.
- [x] Awaiting deposit and Past due lists use one main action plus More and fit phone widths; Clear filters added.
- [x] Past events moved into the filters (Include past events; Timeframe in the phone sheet); phone view switch in words, list count, one total per card.
- [ ] Carry the one-main-action-plus-More pattern and dot pills to Billing.
- [x] Chef hat replaced by a labelled Ask assistant button, also under More on phones.
- [x] Case-study clips with real events: Events on desktop, Events on phone, customer estimate and payment plan (saved in Files, Portfolio clips).
- [x] Case-study clip of the price suggestion steps (clip 4): a replay of the real pricing rules on the test event; nothing was saved to it. A recording of a signed-in session still needs the owner.
- [ ] Check Billing, Reports and Settings screens at tablet widths (not reviewed in Phase 1).
- [ ] Top bar wordmark typography and the sign-in screen restyle.
- [ ] Move the per-screen tips ("Show tips") into the Help button so no tip line sits above the status row.
- [ ] Signed-in check of the admin screens with real data - Phases 1 to 3 were checked with sample data because a live admin session is not available in the test environment.
- [x] Customer estimate page: navy document layout, green Approve, decision bar fixed at the bottom on phones. Payment success/cancel pages and the customer clip (3) still show the old look.

# Website visits history
- [x] Omit PWA/team links and standalone app visits from visitor alerts and busy-spell counts while preserving visit history and customer action alerts.
- [x] Add admin-only, paginated visit history with mobile cards and desktop rows.
- [x] Harden existing geolocation with bounded caching, timeouts and throttling; preserve alert rules.
- [x] Verify indexing and add missing monthly retention; 140 regression tests pass; sample-record pagination and layouts checked at 440, 768, 1024 and 1280px.
- [ ] Live signed-in Website Visits read-back — blocked by externally managed Supabase session access; signed-out protection verified.
