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
- [ ] Carry the one-main-action-plus-More pattern and dot pills to Billing, and to the Awaiting deposit and Past due lists.
- [ ] Case-study walkthrough videos (quote request to automatic invoice) - waiting on the owner's choice of format.
- [ ] Check Billing, Reports and Settings screens at tablet widths (not reviewed in Phase 1).
- [ ] Top bar wordmark typography and the sign-in screen restyle.
- [ ] Move the per-screen tips ("Show tips") into the Help button so no tip line sits above the status row.
- [ ] Signed-in check of the admin screens with real data - Phases 1 to 3 were checked with sample data because a live admin session is not available in the test environment.
