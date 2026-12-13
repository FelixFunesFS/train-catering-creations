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
      {/* Line Items - Flat list without category headers */}
      <div className="space-y-1">
        {sortedLineItems.map((item) => (
          <div
            key={item.id}
            className="flex items-start justify-between py-3 border-b border-border/50 last:border-0"
          >
            <div className="flex-1 min-w-0 pr-4">
              <p className="font-medium text-foreground">
                {item.title}
              </p>
              {item.description && (
                <p className="text-sm text-muted-foreground mt-0.5">
                  {item.description}
                </p>
              )}
              {(item.quantity > 1 || item.category === 'dietary') && (
                <p className="text-xs text-muted-foreground mt-1">
                  {item.quantity} × {formatCurrency(item.unit_price)}
                </p>
              )}
            </div>
            <p className="font-medium text-foreground whitespace-nowrap tabular-nums">
              {formatCurrency(item.total_price)}
            </p>
          </div>
        ))}
      </div>

      {/* Totals Section */}
      <div className="pt-4 border-t-2 border-border space-y-2">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-medium">{formatCurrency(subtotal)}</span>
        </div>
        
        {taxAmount > 0 && (
          <>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Hospitality Tax (2%)</span>
              <span>{formatCurrency(hospitalityTax)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-muted-foreground">Service Tax (7%)</span>
              <span>{formatCurrency(serviceTax)}</span>
            </div>
          </>
        )}
        
        <div className="flex justify-between pt-2 border-t border-border">
          <span className="text-lg font-bold text-foreground">Total</span>
          <span className="text-lg font-bold text-foreground tabular-nums">{formatCurrency(total)}</span>
        </div>
      </div>
    </div>
  );
}
