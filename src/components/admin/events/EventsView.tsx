import { EventList } from './EventList';
import { ViewHelpCard } from '../help/ViewHelpCard';

export function EventsView() {
  return (
    <div className="space-y-4">
      <ViewHelpCard viewKey="events" />
      {/* New submissions (pending and under review) open from the status row at the top of the list */}
      <EventList excludeStatuses={['pending', 'under_review']} />
    </div>
  );
}
