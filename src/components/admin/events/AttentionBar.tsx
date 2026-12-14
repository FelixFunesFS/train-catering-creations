import type { ReactNode } from 'react';
import { ChevronDown, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export type AttentionKey = 'submissions' | 'changes' | 'awaiting' | 'overdue';

export interface AttentionItem {
  key: AttentionKey;
  label: string;
  count: number;
  detail: string;
  icon: LucideIcon;
  tone: 'neutral' | 'warning' | 'danger';
  /** Opens its list even at a count of zero (for example, to read answered requests). */
  openable?: boolean;
}

const toneText: Record<AttentionItem['tone'], string> = {
  neutral: 'text-foreground',
  warning: 'text-amber-700 dark:text-amber-400',
  danger: 'text-destructive',
};

interface AttentionBarProps {
  items: AttentionItem[];
  active: AttentionKey | null;
  onToggle: (key: AttentionKey) => void;
}

/** One compact row of what needs attention; each count opens its list below. */
export function AttentionBar({ items, active, onToggle }: AttentionBarProps) {
  return (
    <div role="group" aria-label="Needs attention" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
      {items.map((item) => {
        const hasItems = item.count > 0;
        const canOpen = hasItems || !!item.openable;
        const open = canOpen && active === item.key;
        return (
          <button
            key={item.key}
            type="button"
            disabled={!canOpen}
            aria-expanded={open}
            aria-controls={open ? 'attention-panel' : undefined}
            onClick={() => onToggle(item.key)}
            className={cn(
              'flex min-h-[60px] min-w-0 items-center gap-3 bg-card px-3 py-2.5 text-left transition-colors sm:px-4',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              canOpen ? 'hover:bg-muted active:bg-muted' : 'cursor-default',
              open && 'bg-muted',
            )}
          >
            <item.icon
              className={cn('hidden h-5 w-5 shrink-0 sm:block', hasItems ? toneText[item.tone] : 'text-muted-foreground/60')}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-2">
                <span className={cn('text-xl font-semibold leading-none tabular-nums', hasItems ? toneText[item.tone] : 'text-muted-foreground')}>
                  {item.count}
                </span>
                <span className={cn('text-[11px] font-medium leading-tight sm:truncate sm:text-sm', !hasItems && 'text-muted-foreground')}>
                  {item.label}
                </span>
              </span>
              <span className="mt-1 hidden truncate text-xs text-muted-foreground md:block">{item.detail}</span>
            </span>
            {canOpen && (
              <ChevronDown
                className={cn('hidden h-4 w-4 shrink-0 text-muted-foreground transition-transform sm:block', open && 'rotate-180')}
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

interface AttentionPanelProps {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
}

/** The list a status-row count opens. */
export function AttentionPanel({ title, description, onClose, children }: AttentionPanelProps) {
  return (
    <section id="attention-panel" aria-label={title} className="rounded-lg border bg-card">
      <div className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        </div>
        <Button variant="ghost" size="sm" className="h-9 shrink-0 gap-1 px-2 text-xs" onClick={onClose}>
          <X className="h-4 w-4" aria-hidden="true" /> Hide
        </Button>
      </div>
      <div className="p-3 sm:p-4">{children}</div>
    </section>
  );
}
