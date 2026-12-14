// Pure helpers for the note shown to customers (invoices.notes). No imports: used by the website, the PDF and bun tests.
// Older invoices carry an automatic filler line and a copy of the customer's own request in this field;
// neither is a note written by the caterer, so they are removed before the note is shown.

const FILLER_LINE = /^Catering service for .+ on \d{4}-\d{2}-\d{2}\s*$/;
const REQUESTS_PREFIX = 'Customer requests:';

/** Turns a stored list such as "["bbq-chicken","roasted-turkey"]" into "Bbq Chicken, Roasted Turkey". */
function readableLists(text: string): string {
  return text.replace(/"?\[((?:"[^"\]]*"\s*,?\s*)*)\]"?/g, (_match, inner: string) => {
    const items = [...inner.matchAll(/"([^"]*)"/g)].map((m) =>
      m[1].replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
    );
    return items.length ? items.join(', ') : 'none';
  });
}

function tidy(lines: string[]): string {
  return readableLists(lines.join('\n')).replace(/\n{3,}/g, '\n\n').trim();
}

/** The note without the automatic filler line. Keeps the copied customer request (used by the PDF and print view). */
export function stripAutoNote(notes: string | null | undefined): string {
  if (!notes) return '';
  return tidy(notes.replace(/\r\n/g, '\n').split('\n').filter((line) => !FILLER_LINE.test(line)));
}

/** Only what the caterer wrote: also drops the copied customer request, which the page shows with the event details. */
export function customerFacingNote(notes: string | null | undefined): string {
  if (!notes) return '';
  let lines = notes.replace(/\r\n/g, '\n').split('\n');
  if (lines[0]?.startsWith(REQUESTS_PREFIX)) {
    const filler = lines.findIndex((line) => FILLER_LINE.test(line));
    const blank = lines.findIndex((line) => line.trim() === '');
    const end = filler >= 0 ? filler : blank >= 0 ? blank : lines.length;
    lines = lines.slice(end);
  }
  return tidy(lines.filter((line) => !FILLER_LINE.test(line)));
}
