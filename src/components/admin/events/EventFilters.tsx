import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export type StatusFilter = 'all' | 'pending' | 'confirmed' | 'completed' | 'cancelled';
export type ServiceTypeFilter = 'all' | 'delivery-only' | 'delivery-setup' | 'full-service';
export type SortBy = 'submitted' | 'date' | 'name' | 'event' | 'guests' | 'status' | 'payment_status' | 'invoice' | 'total' | 'edited';
export type SortOrder = 'asc' | 'desc';

/** Whether finished, fully paid events are in the list. `forced` is on while a search or status filter already includes them. */
export interface PastFilter {
  included: boolean;
  forced: boolean;
  count: number;
  onChange: (include: boolean) => void;
}

interface EventFiltersProps {
  statusFilter: StatusFilter;
  setStatusFilter: (value: StatusFilter) => void;
  serviceTypeFilter: ServiceTypeFilter;
  setServiceTypeFilter: (value: ServiceTypeFilter) => void;
  sortBy: SortBy;
  setSortBy: (value: SortBy) => void;
  sortOrder: SortOrder;
  setSortOrder: (value: SortOrder) => void;
  past: PastFilter;
  /** Shown as "Clear filters" only while a search, filter or non-default sort is on. */
  onClear?: () => void;
}

const statusOptions: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: 'Pending' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

const sortOptions = [
  { value: 'date:asc', label: 'Event date (soonest)' },
  { value: 'date:desc', label: 'Event date (latest)' },
  { value: 'submitted:desc', label: 'Submitted (newest)' },
  { value: 'submitted:asc', label: 'Submitted (oldest)' },
];

export function EventFilters({
  statusFilter,
  setStatusFilter,
  serviceTypeFilter,
  setServiceTypeFilter,
  sortBy,
  setSortBy,
  sortOrder,
  setSortOrder,
  past,
  onClear,
}: EventFiltersProps) {
  const current = `${sortBy}:${sortOrder}`;
  const isPreset = sortOptions.some(o => o.value === current);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select
        value={isPreset ? current : undefined}
        onValueChange={(v) => {
          const [by, order] = v.split(':');
          setSortBy(by as SortBy);
          setSortOrder(order as SortOrder);
        }}
      >
        <SelectTrigger className="w-[170px] h-8 text-xs [@media(pointer:coarse)]:h-10" aria-label="Sort events">
          <SelectValue placeholder="Custom sort" />
        </SelectTrigger>
        <SelectContent>
          {sortOptions.map(o => (
            <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
      {/* Status filter pills (phones use the filter sheet instead) */}
      <div className="flex flex-wrap gap-1">
        {statusOptions.map((option) => (
          <Button
            key={option.value}
            variant={statusFilter === option.value ? 'default' : 'outline'}
            size="sm"
            className="h-7 text-xs [@media(pointer:coarse)]:h-10"
            onClick={() => setStatusFilter(option.value)}
          >
            {option.label}
          </Button>
        ))}
      </div>

      {/* Service Type Dropdown */}
      <Select value={serviceTypeFilter} onValueChange={(v) => setServiceTypeFilter(v as ServiceTypeFilter)}>
        <SelectTrigger className="w-[140px] h-8 text-xs [@media(pointer:coarse)]:h-10" aria-label="Filter by service type">
          <SelectValue placeholder="Service Type" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Services</SelectItem>
          <SelectItem value="delivery-only">Delivery Only</SelectItem>
          <SelectItem value="delivery-setup">Delivery + Setup</SelectItem>
          <SelectItem value="full-service">Full-Service</SelectItem>
        </SelectContent>
      </Select>
      {(past.included || past.count > 0) && (
        <Button
          variant={past.included ? 'default' : 'outline'}
          size="sm"
          aria-pressed={past.included}
          disabled={past.forced}
          title={past.forced ? 'Past events are always included while you search or filter by status' : undefined}
          className="h-8 text-xs [@media(pointer:coarse)]:h-10"
          onClick={() => past.onChange(!past.included)}
        >
          Include past events{!past.included && past.count > 0 ? ` (${past.count})` : ''}
        </Button>
      )}
      {onClear && (
        <Button variant="ghost" size="sm" onClick={onClear}
          className="h-8 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground [@media(pointer:coarse)]:h-10">
          <X className="h-3.5 w-3.5" /> Clear filters
        </Button>
      )}
    </div>
  );
}
