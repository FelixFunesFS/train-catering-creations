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

// Reading groups for the customer; rows keep their saved order inside each group.
const GROUP_OF: Record<string, string> = {
  package: 'Meal', proteins: 'Meal', protein: 'Meal', dietary: 'Meal',
  appetizers: 'Appetizers',
  sides: 'Sides', side: 'Sides',
  beverages: 'Drinks and desserts', desserts: 'Drinks and desserts',
  service: 'Service and supplies', service_addon: 'Service and supplies', supplies: 'Service and supplies', equipment: 'Service and supplies',
};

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

  const groups = useMemo(() => {
    const out: { label: string; items: LineItem[] }[] = [];
    for (const item of sortedLineItems) {
      const label = GROUP_OF[item.category] ?? 'Other';
      const group = out.find(g => g.label === label);
      if (group) group.items.push(item);
      else out.push({ label, items: [item] });
    }
    return out;
  }, [sortedLineItems]);

  // Calculate tax breakdown using same method as email template for consistency
  // 2% hospitality tax + 7% service tax = 9% total
  const hospitalityTax = Math.round(subtotal * 0.02);
  const serviceTax = Math.round(subtotal * 0.07);

  return (
    <div className="space-y-3">
      {/* Line items under small group headings (shown only when there is more than one group); rows are kept
          tight so a typical menu and its totals fit one desktop screen beside the summary column */}
      <div className="space-y-3">
        {groups.map((group) => (
          <div key={group.label}>
            {groups.length > 1 && (
              <h3 className="border-b border-border pb-1 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">{group.label}</h3>
            )}
            <div>
            {group.items.map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-4 py-2 lg:py-1.5 border-b border-border/50 last:border-0"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    {item.title}
                    {(item.quantity > 1 || item.category === 'dietary') && (
                      <span className="ml-2 whitespace-nowrap text-xs font-normal tabular-nums text-muted-foreground">
                        {item.quantity} × {formatCurrency(item.unit_price)}
                      </span>
                    )}
                  </p>
                  {item.description && (
                    <p className="text-[13px] leading-snug text-muted-foreground">
                      {item.description}
                    </p>
                  )}
                </div>
                <p className="text-sm font-medium text-foreground whitespace-nowrap tabular-nums">
                  {formatCurrency(item.total_price)}
                </p>
              </div>
            ))}
            </div>
          </div>
        ))}
      </div>

      {/* Totals Section */}
      <div className="pt-3 border-t-2 border-border space-y-1.5">
        <div className="flex justify-between text-sm">
          <span className="text-muted-foreground">Subtotal</span>
          <span className="font-medium tabular-nums">{formatCurrency(subtotal)}</span>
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
          <span className="text-base font-semibold text-foreground">Total</span>
          <span className="text-base font-semibold text-foreground tabular-nums">{formatCurrency(total)}</span>
        </div>
      </div>
    </div>
  );
}
