import { cn } from '@/lib/utils';

export type Tone = 'neutral' | 'good' | 'warn' | 'bad';

const DOT: Record<Tone, string> = {
  neutral: 'bg-muted-foreground/40',
  good: 'bg-success',
  warn: 'bg-amber-500',
  bad: 'bg-destructive',
};

const GOOD = ['approved', 'confirmed', 'awaiting_payment', 'paid', 'partially_paid', 'payment_pending'];
const BAD = ['cancelled', 'overdue'];

/** Colour only where someone must act or a booking is secured; everything in progress stays neutral. */
export const statusTone = (status: string): Tone => (GOOD.includes(status) ? 'good' : BAD.includes(status) ? 'bad' : 'neutral');

/** Maps the shared (customer-facing) badge colour classes onto an admin tone, so admin never shows tinted fills. */
export const toneFromClasses = (classes: string): Tone =>
  /red|destructive/.test(classes) ? 'bad' : /emerald|green|teal/.test(classes) ? 'good' : /amber|yellow|orange/.test(classes) ? 'warn' : 'neutral';

interface StatusPillProps {
  tone?: Tone;
  title?: string;
  className?: string;
  children: React.ReactNode;
}

/** Quiet status label: neutral outline, a small dot carries the tone, the words carry the meaning. */
export function StatusPill({ tone = 'neutral', title, className, children }: StatusPillProps) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-full border bg-card px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        tone === 'bad' ? 'border-destructive/40 text-destructive' : 'text-foreground',
        className,
      )}
    >
      <span aria-hidden="true" className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOT[tone])} />
      <span className="truncate">{children}</span>
    </span>
  );
}
