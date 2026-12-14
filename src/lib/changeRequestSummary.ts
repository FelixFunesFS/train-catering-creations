import { labelMenuItem } from '../../supabase/functions/_shared/menuLabels';

/**
 * Turns the stored details of a customer's change request into plain sentences for the review window.
 * Pure: the note the customer typed is shown separately, so a copy of it here is dropped.
 */

const FIELD_LABELS: Record<string, string> = {
  event_date: 'New date',
  guest_count: 'Guest count',
  location: 'Location',
  start_time: 'Start time',
  contact_name: 'Contact name',
  event_name: 'Event name',
  phone: 'Phone',
  email: 'Email',
};

const MENU_GROUPS: Record<string, string> = {
  proteins: 'Mains',
  appetizers: 'Appetizers',
  sides: 'Sides',
  desserts: 'Desserts',
  drinks: 'Drinks',
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clean = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const words = (key: string) => {
  const s = key.replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** "2026-10-24" → "October 24, 2026", without a Date object so the day never shifts. */
const plainDate = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m && MONTHS[+m[2] - 1] ? `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}` : v;
};

/** "14:30" → "2:30 PM" */
const plainTime = (v: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(v);
  if (!m) return v;
  const h = +m[1];
  return `${h % 12 || 12}:${m[2]} ${h >= 12 ? 'PM' : 'AM'}`;
};

const plainValue = (v: unknown): string => {
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(plainValue).filter(Boolean).join(', ');
  if (isRecord(v)) {
    return Object.entries(v)
      .map(([k, x]) => [words(k), plainValue(x)] as const)
      .filter(([, x]) => x)
      .map(([k, x]) => `${k.toLowerCase()} ${x}`)
      .join(', ');
  }
  return clean(v);
};

const items = (v: unknown) => (Array.isArray(v) ? v.map((i) => labelMenuItem(clean(i))).filter(Boolean) : []);

export function describeRequestedChanges(changes: unknown, customerComments?: string | null): string[] {
  if (!isRecord(changes)) return [];
  const lines: string[] = [];
  const note = clean(customerComments);

  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === '') continue;
    if (key === 'type') continue; // already shown as the request's label

    if (key === 'details') {
      const text = clean(value);
      if (text && text !== note) lines.push(text);
    } else if (key === 'event_date') {
      lines.push(`${FIELD_LABELS[key]}: ${plainDate(clean(value))}`);
    } else if (key === 'start_time') {
      lines.push(`${FIELD_LABELS[key]}: ${plainTime(clean(value))}`);
    } else if (key === 'menu_changes' && isRecord(value)) {
      for (const [group, change] of Object.entries(value)) {
        if (group === 'custom_requests') {
          const text = clean(change);
          if (text && text !== note) lines.push(`Special request: ${text}`);
        } else if (group === 'service_options' && isRecord(change)) {
          for (const [option, on] of Object.entries(change)) lines.push(`${words(option)}: ${plainValue(on)}`);
        } else if (isRecord(change)) {
          const label = MENU_GROUPS[group] ?? words(group);
          const add = items(change.add);
          const remove = items(change.remove);
          if (add.length) lines.push(`${label}: add ${add.join(', ')}`);
          if (remove.length) lines.push(`${label}: remove ${remove.join(', ')}`);
        }
      }
    } else {
      const text = plainValue(value);
      if (text) lines.push(`${FIELD_LABELS[key] ?? words(key)}: ${text}`);
    }
  }
  return lines;
}
