/**
 * When a payment is enough to confirm a booking. Pure: no imports.
 * The first step of the payment plan (the booking deposit, or the whole amount on
 * short notice) must be covered; a token payment below it books nothing.
 */
export interface PlanStep { amount_cents: number; due_date: string | null }

export function bookingDepositCovered(totalPaid: number, invoiceTotal: number, steps: PlanStep[]): boolean {
  if (!(totalPaid > 0) || !(invoiceTotal > 0)) return false;
  const first = [...steps].sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))[0];
  const needed = Math.min(first ? first.amount_cents : invoiceTotal, invoiceTotal);
  return totalPaid >= needed;
}
