import { useMemo } from 'react';
import { formatCurrency } from '@/utils/formatters';

interface LineItem {
  id: string;
  title: string;
  description: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  category: string;
  sort_order?: number;
  created_at?: string;
}

interface EstimateLineItemsProps {
  lineItems: LineItem[];
  subtotal: number;
  taxAmount: number;
  total: number;
}

/** Items typed on separate lines in the editor read as one comma-separated list. */
const listText = (text: string) =>
  text.split(/\s*\n+\s*/).map((part) => part.replace(/,$/, '')).filter(Boolean).join(', ');

export function EstimateLineItems({ lineItems, subtotal, taxAmount, total }: EstimateLineItemsProps) {
  // Sort line items by sort_order first, then created_at for stable ordering
  // This matches the email template and admin view ordering
  const sortedLineItems = useMemo(() => {
    return [...lineItems].sort((a, b) => {
      const sortOrderA = a.sort_order ?? 999999;
      const sortOrderB = b.sort_order ?? 999999;
      if (sortOrderA !== sortOrderB) return sortOrderA - sortOrderB;
      // Secondary sort by created_at
      const createdAtA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const createdAtB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return createdAtA - createdAtB;
    });
  }, [lineItems]);

  // Calculate tax breakdown using same method as email template for consistency
  // 2% hospitality tax + 7% service tax = 9% total
  const hospitalityTax = Math.round(subtotal * 0.02);
  const serviceTax = Math.round(subtotal * 0.07);

  return (
    <div className="space-y-4">
      {/* One plain list in the saved order. The dish name and what is in it sit on the left; the price and how it
          was reached (guests × rate) sit together on the right; only totals are bold. */}
      <div>
        {sortedLineItems.map((item) => (
          <div
            key={item.id}
            className="flex items-start justify-between gap-6 border-b border-border/50 py-2 first:pt-0 last:border-0"
          >
            <div className="flex-1 min-w-0">
              <p className="text-[15px] font-medium leading-snug text-foreground">{item.title}</p>
              {item.description && (
                <p className="max-w-prose text-sm leading-snug text-muted-foreground">{listText(item.description)}</p>
              )}
            </div>
            <div className="shrink-0 text-right tabular-nums whitespace-nowrap">
              <p className="text-[15px] leading-snug text-foreground">{formatCurrency(item.total_price)}</p>
              {(item.quantity > 1 || item.category === 'dietary') && (
                <p className="text-xs leading-snug text-muted-foreground">
                  {item.quantity} × {formatCurrency(item.unit_price)}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Totals Section */}
      <div className="pt-3 border-t-2 border-border space-y-1.5">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="tabular-nums">{formatCurrency(subtotal)}</span>
        </div>
        
        {taxAmount > 0 && (
          <>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Hospitality Tax (2%)</span>
              <span className="tabular-nums">{formatCurrency(hospitalityTax)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Service Tax (7%)</span>
              <span className="tabular-nums">{formatCurrency(serviceTax)}</span>
            </div>
          </>
        )}
        
        <div className="flex justify-between pt-3 border-t border-border">
          <span className="text-lg font-semibold text-foreground">Total</span>
          <span className="text-lg font-semibold text-foreground tabular-nums">{formatCurrency(total)}</span>
        </div>
      </div>
    </div>
  );
}
