import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Calendar, CreditCard, Settings, LogOut, Users, BarChart3, Globe, BookOpen, MoreHorizontal, ChevronRight, MessagesSquare, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/hooks/useAuth';
import { openAdminAssistant } from './help/AdminAssistant';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';

interface NavItem {
  icon: LucideIcon;
  label: string;
  to: string;
  /** Dashboard view (`/admin?view=`) or a page path; one of the two decides the active state. */
  view?: string;
  path?: string;
  /** Shown as a tab in the bottom bar; the rest sit under More. */
  primary?: boolean;
}

const ADMIN_ITEMS: NavItem[] = [
  { icon: Calendar, label: 'Events', to: '/admin?view=events', view: 'events', primary: true },
  { icon: CreditCard, label: 'Billing', to: '/admin?view=billing', view: 'billing', primary: true },
  { icon: BarChart3, label: 'Reports', to: '/admin?view=reports', view: 'reports' },
  { icon: Globe, label: 'Visits', to: '/admin?view=visits', view: 'visits' },
  { icon: Users, label: 'Staff', to: '/staff', path: '/staff', primary: true },
  { icon: Settings, label: 'Settings', to: '/admin?view=settings', view: 'settings' },
];
const GUIDE_ITEM: NavItem = { icon: BookOpen, label: 'Help guide', to: '/admin/guide', path: '/admin/guide' };
const STAFF_ITEMS: NavItem[] = [{ icon: Users, label: 'Schedule', to: '/staff', path: '/staff', primary: true }];

function useAdminNav() {
  const { pathname, search } = useLocation();
  const { userRole, user, signOut } = useAuth();
  /** The assistant is mounted on admin pages only, not on the staff schedule. */
  const hasAssistant = userRole !== 'staff' && pathname !== '/staff';
  const view = new URLSearchParams(search).get('view') || 'events';
  const isStaff = userRole === 'staff';
  const isActive = (item: NavItem) => (item.view ? pathname === '/admin' && view === item.view : pathname === item.path);
  return { items: isStaff ? STAFF_ITEMS : ADMIN_ITEMS, isStaff, isActive, user, signOut, hasAssistant };
}

/** Section links in the top bar, 1024px and up. */
export function AdminTopNav() {
  const { items, isActive } = useAdminNav();
  return (
    <nav aria-label="Admin sections" className="flex items-center gap-1">
      {items.map((item) => {
        const active = isActive(item);
        return (
          <Link
            key={item.label}
            to={item.to}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm transition-colors',
              active ? 'bg-muted font-medium text-primary' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <item.icon className="h-4 w-4" aria-hidden="true" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

const tabClass = 'flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-1 text-xs transition-colors touch-manipulation select-none';

/** Bottom bar below 1024px: the main sections plus More, which holds the rest and Sign out. */
export function AdminBottomNav() {
  const { items, isStaff, isActive, user, signOut, hasAssistant } = useAdminNav();
  const [open, setOpen] = useState(false);
  const primary = items.filter((item) => item.primary);
  const more = isStaff ? [] : [...items.filter((item) => !item.primary), GUIDE_ITEM];
  const moreActive = more.some(isActive);

  return (
    <>
      <nav aria-label="Admin sections" className="pinned-bar fixed inset-x-0 bottom-0 z-50 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden print:hidden">
        <div className="mx-auto grid h-16 max-w-xl" style={{ gridTemplateColumns: `repeat(${primary.length + 1}, minmax(0, 1fr))` }}>
          {primary.map((item) => {
            const active = isActive(item);
            return (
              <Link
                key={item.label}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(tabClass, active ? 'font-medium text-primary' : 'text-muted-foreground hover:text-foreground')}
              >
                <item.icon className="h-5 w-5" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={open}
            className={cn(tabClass, moreActive ? 'font-medium text-primary' : 'text-muted-foreground hover:text-foreground')}
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-2xl px-4 pt-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <div className="mx-auto w-full max-w-md">
            <SheetHeader className="mb-2 space-y-0.5 text-left">
              <SheetTitle className="text-base">More</SheetTitle>
              <SheetDescription className="truncate text-xs">
                {user?.email ? `Signed in as ${user.email}` : 'Your account'}
              </SheetDescription>
            </SheetHeader>
            {more.length > 0 && (
              <ul className="divide-y border-b">
                {more.map((item) => {
                  const active = isActive(item);
                  return (
                    <li key={item.label}>
                      <Link
                        to={item.to}
                        onClick={() => setOpen(false)}
                        aria-current={active ? 'page' : undefined}
                        className={cn('flex min-h-[52px] items-center gap-3 px-1 text-sm', active ? 'font-medium text-primary' : 'text-foreground')}
                      >
                        <item.icon className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                        <span className="flex-1">{item.label}</span>
                        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            {hasAssistant && (
              <button
                type="button"
                onClick={() => { setOpen(false); openAdminAssistant(); }}
                className="flex min-h-[56px] w-full items-center gap-3 border-b px-1 text-left text-sm"
              >
                <MessagesSquare className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <span className="flex-1">
                  <span className="block">Ask the assistant</span>
                  <span className="block text-xs text-muted-foreground">How-to answers, or send a request to the developer</span>
                </span>
                <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => { setOpen(false); signOut(); }}
              className="mt-2 flex min-h-[52px] w-full items-center gap-3 rounded-md px-1 text-sm font-medium text-destructive hover:bg-destructive/5"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
