import { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { LogOut } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { AdminTopNav, AdminBottomNav } from './AdminNav';
import { AdminHelpButton } from './help/AdminHelpButton';
import { AdminAssistant } from './help/AdminAssistant';
import { OfflineNotice } from './OfflineNotice';

interface AdminLayoutProps {
  children: ReactNode;
}

export function AdminLayout({ children }: AdminLayoutProps) {
  const { signOut } = useAuth();
  const location = useLocation();
  const isStaffPage = location.pathname === '/staff';

  return (
    <div className="min-h-screen bg-background">
      {/* Solid bar pinned with `fixed` (not `sticky`) on its own layer, with a spacer below: on iPhones a sticky bar is re-placed on every scroll frame and shakes. */}
      <header className="pinned-bar print:hidden fixed inset-x-0 top-0 z-50 border-b bg-background pt-[env(safe-area-inset-top)]">
        <div className="container mx-auto flex h-16 flex-col justify-center px-4">
          <div className="flex items-center justify-between">
            <Link to={isStaffPage ? '/staff' : '/admin'} aria-label={isStaffPage ? 'Staff home' : 'Admin home'} className="flex items-center gap-2.5">
              <img 
                src="/lovable-uploads/e9a7fbdd-021d-4e32-9cdf-9a1f20d396e9.png" 
                alt="Soul Train's Eatery" 
                className="h-8 w-8 rounded-full object-cover"
              />
              <div>
                <h1 className="font-script font-bold text-lg sm:text-xl leading-tight">Soul Train's Eatery</h1>
                <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
                  {isStaffPage ? 'Staff Portal' : 'Admin Dashboard'}
                </p>
              </div>
            </Link>
            
            <div className="flex items-center gap-1">
              {!isStaffPage && <AdminAssistant />}
              <div className="hidden lg:flex items-center gap-1">
              <AdminTopNav />
              <AdminHelpButton />
              <Button
                variant="ghost"
                size="sm"
                onClick={signOut}
                className="gap-2"
                aria-label="Sign out"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden min-[1200px]:inline">Sign Out</span>
              </Button>
              </div>
            </div>
          </div>
        </div>
      </header>
      <div aria-hidden="true" className="print:hidden h-[calc(env(safe-area-inset-top)+4rem+1px)]" />
      <OfflineNotice />

      <AdminBottomNav />

      <main className="flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-[env(safe-area-inset-bottom)] overflow-x-clip">
        {children}
      </main>
    </div>
  );
}
