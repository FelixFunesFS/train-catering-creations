# Customer estimate page: red footer, centred help, clearer desktop layout

## What I found on the page today

- The footer is a light strip with the copyright on the left and Terms / Privacy on the right. The website's own footer is also light, not red; the red on the website comes from its buttons and banner sections. I will build the red footer you asked for, in the website's brand red.
- "Questions? We're a call away." sits at the bottom of the right-hand column, under the menu, so it reads as part of the menu rather than a closing line for the whole page.
- Headings are inconsistent: "Your menu" is large, "Your event" is one size smaller, and the questions heading is small plain text, although all three are the same level of heading.
- Dish names and their prices have the same size and weight, so nothing leads the eye along a row. The only bold figures should be totals.
- Each menu row can run to three lines (name, description, guests x price), which makes row heights uneven.
- On desktop the left column holds three stacked blocks (Approve, event details, payment plan) and runs taller than the window, so it needs its own scroll.

## Recommended desktop layout

```text
+--------------------------------------------------------------+
| logo + script name |  Prepared for Name                      |  navy heading
|                    |  Event · Date · status                  |
+--------------------------------------------------------------+
| WHEN            | GUESTS & SERVICE | WHERE        | CONTACT  |  event at a glance
| Sat, May 9      | 60 · Full service| Venue, city  | Name     |  (one row, full width)
+--------------------------------------------------------------+
| Estimate total  $2,169.10 |  Your menu                       |
| [ Approve Estimate ]      |  ENTREES                         |
| Request Changes           |  Dish name .............. $000   |
| Download PDF · Terms      |  description · 60 x $18.00       |
|---------------------------|  SIDES                           |
| Payment schedule          |  ...                             |
| 10% · 40% · 50%           |  Subtotal / Tax / Total          |
+--------------------------------------------------------------+
|        Questions? We're a call away.  (centred)              |
|        (843) 970-0265   ·   soultrainseatery@gmail.com       |
+--------------------------------------------------------------+
|  RED FOOTER: script name · family-run line · Terms · Privacy |
+--------------------------------------------------------------+
```

Why this is better than today:

- The event facts move out of the left column into one full-width row under the heading. The customer confirms "right date, right place, right headcount" in one glance before reading anything else.
- The left column then holds only the decision and the payment plan, so it fits the window and stays in view without its own scrollbar.
- The menu keeps the wide right column to itself.
- This is not the earlier layout you rejected: nothing sits on top of the menu and there is no empty space on the left.

If you would rather keep the event details in the left column, say so and I will apply only the footer, the centred help and the type clean-up.

## Steps

1. Footer: brand-red band, white text, everything centred. Script "Soul Train's Eatery", the family-run Charleston line, Terms & Conditions and Privacy Policy links, copyright. Keeps the extra bottom space on phones so the fixed Approve bar never covers it.
2. Help block: move out of the right column into its own centred, full-width closing section above the footer, with a proper heading and the phone and email as large tap targets.
3. Event at a glance: a full-width row of four facts on desktop (when, guests and service, where, contact), two-up on tablets, stacked on phones. Longer details (serving time, vegetarian count, special requests) sit on a second line inside their fact.
4. Left column: total, Approve, Request Changes, then Download PDF and Terms as quiet links, then the payment schedule. Remove the inner scroll once it fits.
5. Type and row clean-up:
   - Three text roles only. Script: brand name (heading and footer). Serif: page heading and section titles, all section titles the same size. Sans: everything else.
   - Dish name medium weight; price regular weight in aligned figures; only Total and Estimate total are semibold.
   - Description and "guests x price" share one muted second line, so rows are one or two lines with even heights.
   - Category labels stay small capitals with a hairline; slightly more space above each group than between rows.
6. Check on desktop (1265x827), tablet and phone: no sideways scroll, left column fits the window, one Approve, footer text readable on red, keyboard focus visible on the red band.
7. Update the saved design note for this page (footer is now red; event facts row).

## Technical details

- Files: `src/components/customer/CustomerEstimateView.tsx`, `EventOverview.tsx`, `EstimateLineItems.tsx`, and the `.portal-folio` rules at the end of `src/index.css`.
- `/estimate` carries `admin-flat`, which overrides `--primary` to slate and blanks the ruby gradients, so the footer uses the `ruby` colour from `tailwind.config.ts` (or a `.portal-folio` scoped token) rather than `bg-primary`. Pick a ruby shade that gives white small text at least 4.5:1.
- Focus outline on the red band: white, 2px, offset, added beside the existing gold rule for the navy band.
- `EventOverview` stays one component; the layout change is CSS only (`grid` at `lg`, `md:grid-cols-2`), keeping the single-tree rule in AGENTS.md. The `aside` loses `lg:max-h` / `lg:overflow-y-auto` if measurement confirms it fits at 827px; otherwise it keeps them as the fallback.
- Section order below `lg` stays driven by `order-*`; the help section and footer are already outside the two-column grid order once moved.
- No change to pricing, approval, payment or terms logic. Existing tests (114) are re-run; no new rule needs a test.
- Memory `design/customer-estimate-page-look.md` and the AGENTS.md `/estimate` rule are updated to match.
