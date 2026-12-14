# Customer estimate page: shorter heading, left side that stays, terms said once

## What I found

- At your screen size (1265 x 827) the site's top bar plus the navy heading fill 383px, about 46% of the screen, before any scrolling. That is the "half the page" you are seeing.
- In my check the navy heading does scroll away and the slim navy bar replaces it, on the preview and on the live site's current files. I could not reproduce it staying pinned, so the plan below shrinks the heading itself rather than relying only on the scroll behaviour.
- The left side was never made sticky. It is also too tall to stick as it is: 1,580px (event details 691px, payment plan 736px) against a menu column of 949px, so the left side is longer than the content it should sit beside.
- Terms & Conditions appear three times: the "By approving you agree to our Terms & Conditions" line beside Approve, the Terms & Conditions section under the menu, and a Terms & Conditions link in the footer that leads away to the public website.

## Best way to think about it

Each part of the page should have one job:

- Heading: says whose estimate this is. One short band, not a poster.
- Left side: the decision and the money. It stays in view so Approve and the amount due are never more than a glance away.
- Right side: the reading. Event details, menu, note, terms.
- Terms: one sentence of consent where the customer decides, and one place to read the full text. Nothing else.

## Changes

### 1. Heading (desktop and tablet)

- Cut the navy heading from about 311px to about 150px on desktop: brand line, "Prepared for <name>", and the event, date and status on one row.
- Move the thank-you sentence out of the navy band to a quiet line above "Your menu".
- Phones keep the same content, tightened, and the heading still scrolls away.
- The slim navy bar on scroll stays as it is.

### 2. Left side stays in view (desktop only)

- The left side keeps only what the customer acts on: total with Approve and Request Changes, the payment plan, Download PDF, and the phone and email line.
- Event details (date, time, place, guests, service) move to the top of the right side as a compact grid above the menu.
- The left side sticks under the top bars while the menu scrolls. If it is taller than the screen (a long payment history on a small laptop), it scrolls with the page until its end is reached and then holds, so nothing is ever cut off and there is no scroll area inside a scroll area.
- Phones and tablets are unchanged: one column, with the decision bar fixed at the bottom.

### 3. Terms & Conditions, once per job

- Keep the consent sentence beside Approve, shown only while the estimate is waiting for a decision. Tapping it opens the full terms.
- Keep the single Terms & Conditions section under the menu as the place to read them, before and after approval.
- Remove the Terms & Conditions link from this page's footer; Privacy Policy stays.

### 4. Check

- Open the page at 1265 x 827, 1024 and 390 for an estimate awaiting a decision and for an approved one: heading height, left side holding while the menu scrolls, the full left side reachable, one consent line, one terms section, no sideways scroll.
- Run the existing tests.

## Technical details

- `src/components/customer/CustomerEstimateView.tsx`: hero padding and layout at `lg`; move `<EventOverview>` from the `aside` into the right column (keep `max-lg:order-1` so the phone order does not change); `aside` gets `lg:sticky` with `top` set from a CSS variable.
- Sticky offset: `top: min(136px, calc(100vh - var(--rail-h) - 24px))`, with `--rail-h` written by a `ResizeObserver` on the rail. 136px = 72px site header + 48px slim bar + 16px gap. This is the only script in the layout; columns and ordering stay CSS-only as AGENTS.md requires.
- `EventOverview.tsx`: add a wide variant (`lg:grid-cols-2`/`3`) for the right column.
- Footer: drop the `/terms-conditions` link.
- Update the memory "Customer estimate page look" (left side sticks on desktop, event details sit above the menu, terms shown once per job) and record the sticky rule in AGENTS.md.
- Re-record `3-customer-portal-phone.mp4` afterwards; it still shows the removed "Cooked fresh" line.

## Optional ideas

- Captions on all four portfolio clips, as outlined in my last reply.
