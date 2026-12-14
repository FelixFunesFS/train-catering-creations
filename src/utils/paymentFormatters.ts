import { formatCurrency } from './formatters';
/**
 * Shared payment formatting utilities for customer portal
 * Single source of truth for milestone labels, currency formatting, and status logic
 */

export interface Milestone {
  id: string;
  milestone_type: string;
  amount_cents: number;
  percentage: number;
  status: string | null;
  due_date: string | null;
  is_due_now: boolean | null;
}

export interface MilestoneStatus {
  isPaid: boolean;
  isDue: boolean;
  isUpcoming: boolean;
}

/** Same output as every other amount on screen: commas and two decimals. */
export const formatPaymentCurrency = (cents: number): string => formatCurrency(cents);

/**
 * Get human-readable milestone type label
 */
export const getMilestoneLabel = (type: string): string => {
  const labels: Record<string, string> = {
    deposit: 'Booking Deposit',
    combined: 'Booking Deposit',
    milestone: 'Milestone Payment',
    balance: 'Final Balance',
    full: 'Full Payment',
    final: 'Final Balance',
  };
  return labels[type.toLowerCase()] || type.replace('_', ' ');
};

/**
 * Determine milestone payment status
 */
export const getMilestoneStatus = (milestone: Milestone): MilestoneStatus => {
  const isPaid = milestone.status === 'paid';
  const isDue = !isPaid && (
    milestone.is_due_now || 
    (milestone.due_date && new Date(milestone.due_date) <= new Date())
  );
  return { 
    isPaid, 
    isDue, 
    isUpcoming: !isPaid && !isDue 
  };
};

/**
 * Calculate payment progress from milestones
 */
export const calculatePaymentProgress = (
  milestones: Milestone[],
  actualTotalPaid?: number
): {
  amountPaid: number;
  totalAmount: number;
  remaining: number;
  percentComplete: number;
} => {
  const totalAmount = milestones.reduce((sum, m) => sum + m.amount_cents, 0);
  
  // Use transaction-based total if available, fall back to milestone-based
  const amountPaid = actualTotalPaid !== undefined
    ? actualTotalPaid
    : milestones.filter(m => m.status === 'paid').reduce((sum, m) => sum + m.amount_cents, 0);
  
  const remaining = Math.max(0, totalAmount - amountPaid);
  const percentComplete = totalAmount > 0 ? Math.round((amountPaid / totalAmount) * 100) : 0;
  
  return { amountPaid, totalAmount, remaining, percentComplete };
};

/**
 * Find the next milestone that is due or upcoming
 */
export const getNextDueMilestone = (milestones: Milestone[]): Milestone | null => {
  // First look for a milestone that is currently due
  const dueMilestone = milestones.find(m => {
    const { isDue } = getMilestoneStatus(m);
    return isDue;
  });
  
  if (dueMilestone) return dueMilestone;
  
  // Otherwise find the next upcoming one
  return milestones.find(m => m.status !== 'paid') || null;
};

/**
 * Enriched milestone with waterfall-applied balances
 */
export interface EnrichedMilestone extends Milestone {
  appliedCents: number;
  remainingCents: number;
}

/**
 * Calculate per-milestone remaining balances using waterfall logic.
 * Distributes totalPaid across milestones in order (by due_date, then creation order).
 * Mirrors the backend apply-payment-waterfall logic.
 */
export const calculateMilestoneBalances = (
  milestones: Milestone[],
  totalPaid: number
): EnrichedMilestone[] => {
  let remainingPaid = totalPaid;

  return milestones.map(m => {
    const applied = Math.min(m.amount_cents, remainingPaid);
    remainingPaid = Math.max(0, remainingPaid - applied);
    return {
      ...m,
      appliedCents: applied,
      remainingCents: m.amount_cents - applied,
    };
  });
};
