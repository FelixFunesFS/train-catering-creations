import { useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';

const subscribe = (cb: () => void) => {
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
};

/** Tells the team plainly when the device has no connection, instead of letting saves fail silently. */
export function OfflineNotice() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="print:hidden border-b bg-card">
      <p className="container mx-auto flex items-center gap-2 px-4 py-2 text-sm">
        <WifiOff className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
        <span><span className="font-medium">You're offline.</span> What you see may be out of date, and changes won't save until the connection is back.</span>
      </p>
    </div>
  );
}
