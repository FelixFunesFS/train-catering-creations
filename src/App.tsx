import { useAdminAppManifest } from "@/hooks/useAdminAppManifest";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, useLocation, useNavigate, Navigate } from "react-router-dom";
import { ThemeProvider } from "@/components/theme-provider";
import { AuthProvider } from "@/hooks/useAuth";
import { ProtectedRoute, StaffRoute } from "@/components/ProtectedRoute";
import { Header } from "@/components/Header";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useScrollToAnchor } from "@/hooks/useScrollToAnchor";
import { lazy, Suspense, useEffect } from "react";

import { useIsMobile } from "@/hooks/use-mobile";
import { HeroVisibilityProvider } from "@/contexts/HeroVisibilityContext";
import { useVisitorTracking } from "@/hooks/useVisitorTracking";
import { useRouteMeta } from "@/hooks/useRouteMeta";

// Critical path - eagerly loaded for LCP
import Index from "./pages/Index";

// Lazy loaded utility components - not critical for initial render
const Footer = lazy(() => import("./components/Footer").then(m => ({ default: m.Footer })));
const MobileActionBar = lazy(() => import("./components/mobile/MobileActionBar").then(m => ({ default: m.MobileActionBar })));

// Lazy loaded pages - CSS code-split for reduced initial bundle
const About = lazy(() => import("./pages/About"));
const SimplifiedMenu = lazy(() => import("./pages/SimplifiedMenu"));
const RequestQuote = lazy(() => import("./pages/RequestQuote"));
const RegularEventQuote = lazy(() => import("./pages/RegularEventQuote"));
const WeddingEventQuote = lazy(() => import("./pages/WeddingEventQuote"));
const Reviews = lazy(() => import("./pages/Reviews"));
const AlternativeGallery = lazy(() => import("./pages/AlternativeGallery"));
const FAQ = lazy(() => import("./pages/FAQ"));
const BusinessCard = lazy(() => import("./pages/BusinessCard"));
const TestEmail = lazy(() => import("./pages/TestEmail"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const TermsConditions = lazy(() => import("./pages/TermsConditions"));
const AdminAuth = lazy(() => import("./pages/AdminAuth"));
const NotFound = lazy(() => import("./pages/NotFound"));
const Portfolio = lazy(() => import("./pages/Portfolio"));

const ApproveEstimate = lazy(() => import("./pages/ApproveEstimate"));
const PaymentSuccess = lazy(() => import("./pages/PaymentSuccess"));
const PaymentCanceled = lazy(() => import("./pages/PaymentCanceled"));
const UnifiedAdminDashboard = lazy(() => import("./pages/UnifiedAdminDashboard"));
const EstimatePrintView = lazy(() => import("./pages/EstimatePrintView"));
const EventEstimateFullViewPage = lazy(() => import("./pages/EventEstimateFullViewPage").then(m => ({ default: m.EventEstimateFullViewPage })));
const CustomerEstimateView = lazy(() => import("./components/customer/CustomerEstimateView").then(m => ({ default: m.CustomerEstimateView })));
const QuoteThankYou = lazy(() => import("./pages/QuoteThankYou"));
const AdminMenuEditPage = lazy(() => import("./pages/AdminMenuEditPage"));
const StaffSchedule = lazy(() => import("./pages/StaffSchedule"));
const AdminGuide = lazy(() => import("./pages/admin/AdminGuide"));
const AlertDetails = lazy(() => import("./pages/admin/AlertDetails"));
const SubmissionFailures = lazy(() => import("./pages/admin/SubmissionFailures"));

// Local SEO landing pages — lazy-loaded to keep home LCP intact
const WeddingsCateringSEO = lazy(() => import("./pages/seo/WeddingsCateringSEO"));
const CorporateCateringSEO = lazy(() => import("./pages/seo/CorporateCateringSEO"));
const MilitaryCateringSEO = lazy(() => import("./pages/seo/MilitaryCateringSEO"));
const PrivateEventsCateringSEO = lazy(() => import("./pages/seo/PrivateEventsCateringSEO"));
const HolidaysCateringSEO = lazy(() => import("./pages/seo/HolidaysCateringSEO"));
const MountPleasantCateringSEO = lazy(() => import("./pages/seo/MountPleasantCateringSEO"));
const DanielIslandCateringSEO = lazy(() => import("./pages/seo/DanielIslandCateringSEO"));
const DowntownCharlestonCateringSEO = lazy(() => import("./pages/seo/DowntownCharlestonCateringSEO"));

// Minimal loading fallback to avoid layout shift
const PageLoader = () => (
  <div className="min-h-[50vh] flex items-center justify-center">
    <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
  </div>
);

// Detect Supabase auth hash fragments and redirect to /admin/auth
function useAuthRedirect() {
  const navigate = useNavigate();
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.includes('access_token=')) return;
    const typeMatch = hash.match(/type=(\w+)/);
    if (!typeMatch) return;
    const type = typeMatch[1];
    if (type === 'recovery') {
      navigate('/admin/auth?mode=recovery', { replace: true });
    } else if (['invite', 'signup', 'magiclink'].includes(type)) {
      navigate('/admin/auth', { replace: true });
    }
  }, [navigate]);
}

const AppContent = () => {
  useAuthRedirect();
  useScrollToAnchor();
  useVisitorTracking(); // Track visitor page views for admin notifications
  useRouteMeta();
  useAdminAppManifest();
  const location = useLocation();
  const isMobile = useIsMobile();
  const isAdminRoute = location.pathname.startsWith('/admin') || location.pathname === '/staff';
  const isQuoteWizardRoute = /^\/request-quote\/(regular|wedding)$/.test(location.pathname);
  // Hide header/footer for full-page event view and quote wizard (all devices)
  const isEventFullView = /^\/admin\/event\/[^/]+$/.test(location.pathname);
  const isEventMenuEdit = /^\/admin\/event\/[^/]+\/menu$/.test(location.pathname);
  const isEstimatePrint = /^\/admin\/estimate-print\/[^/]+$/.test(location.pathname);
  const isPortfolioRoute = location.pathname === '/portfolio' || location.pathname === '/card';
  // Customer token/portal views are transactional: keep only their own quiet footer
  const isCustomerPortalRoute =
    location.pathname === '/estimate' ||
    location.pathname === '/customer-portal' ||
    location.pathname.startsWith('/customer/') ||
    location.pathname.startsWith('/estimate-preview/') ||
    location.pathname.startsWith('/invoice/public/');
  // The customer's estimate page shares the calm, flat surface rules and adds its own navy accent.
  // The payment result pages continue it. None of them shows the site header, footer or phone bar.
  const isPaymentResult = location.pathname === '/payment-success' || location.pathname === '/payment-canceled';
  const isEstimateFolio = location.pathname === '/estimate' || isPaymentResult;
  // Admin and staff screens are flat: the class sits on <body> so dialogs, sheets and menus rendered outside the page match.
  useEffect(() => {
    document.body.classList.toggle('admin-flat', (isAdminRoute && !isEstimatePrint) || isEstimateFolio);
    document.body.classList.toggle('portal-folio', isEstimateFolio);
  }, [isAdminRoute, isEstimatePrint, isEstimateFolio]);
  const hideChrome = isAdminRoute || isEventFullView || isEventMenuEdit || isEstimatePrint || isQuoteWizardRoute || isPortfolioRoute || isEstimateFolio;

  const showMobileActionBar = isMobile && !isAdminRoute && !isQuoteWizardRoute && !isPortfolioRoute && !isEstimateFolio;
  
  return <div className="min-h-screen bg-background font-clean flex flex-col transition-colors duration-300 py-0 my-0">
      {!hideChrome && <Header />}
      <main className={`flex-1 ${!hideChrome ? 'pt-16 lg:pt-[72px]' : ''} ${isAdminRoute ? 'p-0' : 'py-0 my-0'} ${showMobileActionBar ? 'pb-[calc(5rem+env(safe-area-inset-bottom))]' : ''}`}>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route path="/about" element={<About />} />
            <Route path="/menu" element={<SimplifiedMenu />} />
            <Route path="/wedding-menu" element={<Navigate to="/menu" replace />} />
            <Route path="/request-quote" element={<RequestQuote />} />
            <Route path="/request-quote/regular" element={<RegularEventQuote />} />
            <Route path="/request-quote/wedding" element={<WeddingEventQuote />} />
            <Route path="/request-quote/thank-you" element={<QuoteThankYou />} />
            <Route path="/reviews" element={<Reviews />} />
            <Route path="/gallery" element={<AlternativeGallery />} />
            <Route path="/faq" element={<FAQ />} />
            <Route path="/card" element={<BusinessCard />} />
            
            {/* Customer approval deep links (email clients may append trailing slashes) */}
            <Route path="/approve/*" element={<ApproveEstimate />} />
            <Route path="/approve-estimate" element={<ApproveEstimate />} />
            {/* Development routes - remove in production */}
            {process.env.NODE_ENV === 'development' && <Route path="/test-email" element={<TestEmail />} />}
            <Route path="/privacy-policy" element={<PrivacyPolicy />} />
            <Route path="/terms-conditions" element={<TermsConditions />} />
            <Route path="/admin/auth" element={<AdminAuth />} />
            {/* Admin Dashboard and Management - Protected */}
            <Route path="/admin" element={<ProtectedRoute><UnifiedAdminDashboard /></ProtectedRoute>} />
            
            {/* Admin full-viewport event/estimate view - Protected */}
            <Route path="/admin/event/:quoteId" element={<ProtectedRoute><EventEstimateFullViewPage /></ProtectedRoute>} />

             {/* Admin full-viewport menu editor - Protected */}
             <Route path="/admin/event/:quoteId/menu" element={<ProtectedRoute><AdminMenuEditPage /></ProtectedRoute>} />
            
            {/* Admin estimate print route - Protected */}
            <Route path="/admin/estimate-print/:invoiceId" element={<ProtectedRoute><EstimatePrintView /></ProtectedRoute>} />
            <Route path="/admin/guide" element={<ProtectedRoute><AdminGuide /></ProtectedRoute>} />
            <Route path="/admin/alert" element={<ProtectedRoute><AlertDetails /></ProtectedRoute>} />
            <Route path="/admin/submission-failures" element={<ProtectedRoute><SubmissionFailures /></ProtectedRoute>} />
            <Route path="/admin/*" element={<ProtectedRoute><UnifiedAdminDashboard /></ProtectedRoute>} />
            
            {/* Staff Schedule - Protected */}
            <Route path="/staff" element={<StaffRoute><StaffSchedule /></StaffRoute>} />
            
            {/* Customer-facing routes */}
            <Route path="/estimate" element={<CustomerEstimateView />} />
            <Route path="/customer-portal" element={<CustomerEstimateView />} />
            <Route path="/customer/estimate/:token" element={<CustomerEstimateView />} />
            <Route path="/customer/estimate-preview/:invoiceId" element={<CustomerEstimateView />} />
            <Route path="/estimate-preview/:token" element={<CustomerEstimateView />} />
            <Route path="/invoice/public/:invoiceToken" element={<CustomerEstimateView />} />
            <Route path="/payment-success" element={<PaymentSuccess />} />
            <Route path="/payment-canceled" element={<PaymentCanceled />} />
            {/* Portfolio - publicly accessible UX case study */}
            <Route path="/portfolio" element={<Portfolio />} />

            {/* Local SEO landing pages */}
            <Route path="/catering/weddings" element={<WeddingsCateringSEO />} />
            <Route path="/catering/corporate" element={<CorporateCateringSEO />} />
            <Route path="/catering/military" element={<MilitaryCateringSEO />} />
            <Route path="/catering/private-events" element={<PrivateEventsCateringSEO />} />
            <Route path="/catering/holidays" element={<HolidaysCateringSEO />} />
            <Route path="/catering-charleston/mount-pleasant" element={<MountPleasantCateringSEO />} />
            <Route path="/catering-charleston/daniel-island" element={<DanielIslandCateringSEO />} />
            <Route path="/catering-charleston/downtown" element={<DowntownCharlestonCateringSEO />} />

            {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      <Suspense fallback={null}>
        {!hideChrome && !isAdminRoute && !isCustomerPortalRoute && <Footer />}
        {showMobileActionBar && <MobileActionBar />}
      </Suspense>
    </div>;
};
const queryClient = new QueryClient();

// Check for service worker updates on mount — force latest code after publish
function useServiceWorkerUpdate() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.getRegistrations().then(registrations => {
      registrations.forEach(reg => {
        reg.update();
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          window.location.reload();
          return;
        }
        reg.addEventListener('updatefound', () => {
          const newWorker = reg.installing;
          newWorker?.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              newWorker.postMessage({ type: 'SKIP_WAITING' });
              window.location.reload();
            }
          });
        });
      });
    });
  }, []);
}

const App = () => {
  useServiceWorkerUpdate();
  return (
  <QueryClientProvider client={queryClient}>
    <ErrorBoundary>
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange={false}>
        <TooltipProvider>
          <Toaster />
          <Sonner />
          <BrowserRouter future={{
            v7_startTransition: true
          }}>
            <AuthProvider>
              <HeroVisibilityProvider>
                <AppContent />
              </HeroVisibilityProvider>
            </AuthProvider>
          </BrowserRouter>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </QueryClientProvider>
  );
};
export default App;
