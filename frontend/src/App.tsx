import React, { Suspense, lazy, useState, useEffect, useMemo, useRef } from 'react';
import { useAuth } from '@clerk/react';
import type { Flipbook, User, PlanTier, PlanLimits } from '@/types';
import type { AuthModalMode } from '@/types/auth.types';
import { api } from '@/services/api';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { LandingPage } from '@/pages/LandingPage';
import {
  useProfile,
  useRbacContext,
  AuthModal,
  ProtectedRoute,
  AccountPrivacyPanel,
  SignInPage,
  SignUpPage
} from '@/features/auth';
import { BrandLogo } from '@/components/ui/BrandLogo';
import { BillingDunningBanner } from '@/components/Billing/BillingDunningBanner';
import { APP_ROUTES } from '@/constants/routes';

const DashboardView = lazy(() =>
  import('@/components/Dashboard/DashboardView').then((m) => ({ default: m.DashboardView }))
);
const EditorStudio = lazy(() =>
  import('@/components/Editor/EditorStudio').then((m) => ({ default: m.EditorStudio }))
);
const FlipbookViewer = lazy(() =>
  import('@/components/FlipbookViewer/FlipbookViewer').then((m) => ({ default: m.FlipbookViewer }))
);
const AnalyticsView = lazy(() =>
  import('@/components/Analytics/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const PublishModal = lazy(() =>
  import('@/components/Publishing/PublishModal').then((m) => ({ default: m.PublishModal }))
);
const PricingModal = lazy(() =>
  import('@/components/SaaS/PricingModal').then((m) => ({ default: m.PricingModal }))
);
const InteractiveBookDemo = lazy(() =>
  import('@/components/InteractiveBook/InteractiveBookDemo').then((m) => ({ default: m.InteractiveBookDemo }))
);
const ShareReaderPage = lazy(() =>
  import('@/pages/ShareReaderPage').then((m) => ({ default: m.ShareReaderPage }))
);
const BillingPage = lazy(() =>
  import('@/pages/BillingPage').then((m) => ({ default: m.BillingPage }))
);
const BillingSuccessPage = lazy(() =>
  import('@/pages/BillingSuccessPage').then((m) => ({ default: m.BillingSuccessPage }))
);
const PricingPage = lazy(() =>
  import('@/pages/PricingPage').then((m) => ({ default: m.PricingPage }))
);

const RouteFallback: React.FC = () => (
  <div className="w-full min-h-[50vh] flex items-center justify-center p-8">
    <div className="w-8 h-8 border-2 border-[#0145F2] border-t-transparent rounded-full animate-spin" />
  </div>
);

type AppView =
  | 'landing'
  | 'dashboard'
  | 'editor'
  | 'viewer'
  | 'analytics'
  | 'pricing'
  | 'billing'
  | 'billing-success'
  | 'embed'
  | '3d-book'
  | 'account'
  | 'read'
  | 'signin'
  | 'signup';

function parseShareTokenFromPath(pathname: string): string | null {
  if (pathname.startsWith('/s/')) {
    const rest = pathname.slice('/s/'.length).split('/')[0];
    return rest ? decodeURIComponent(rest) : null;
  }
  if (pathname.startsWith('/read/')) {
    const rest = pathname.slice('/read/'.length).split('/')[0];
    return rest ? decodeURIComponent(rest) : null;
  }
  return null;
}

export function App() {
  const { isLoaded: authLoaded, isSignedIn } = useAuth();
  const {
    profile,
    accessSnapshot,
    activeOrgId,
    organizations,
    hasPermission,
    refreshRole: refreshProfile
  } = useRbacContext();
  const prevOrgIdRef = useRef<string | null>(activeOrgId);

  const initialShareToken = typeof window !== 'undefined' ? parseShareTokenFromPath(window.location.pathname) : null;

  const [currentView, setCurrentView] = useState<AppView>(() => {
    if (initialShareToken) return 'read';
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p === '/admin' || p.startsWith('/admin/')) {
        window.history.replaceState(null, '', '/');
        return 'landing';
      }
      if (p.startsWith(APP_ROUTES.BILLING_SUCCESS)) return 'billing-success';
      if (p.startsWith(APP_ROUTES.BILLING)) return 'billing';
      if (p.startsWith(APP_ROUTES.PRICING)) return 'pricing';
      if (p.startsWith(APP_ROUTES.DASHBOARD) || p.startsWith('/my-flipbooks')) return 'dashboard';
      if (p.startsWith('/sign-in')) return 'signin';
      if (p.startsWith('/sign-up')) return 'signup';
    }
    return 'landing';
  });
  const [activeShareToken, setActiveShareToken] = useState<string | null>(initialShareToken);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('signin');

  const [flipbooks, setFlipbooks] = useState<Flipbook[]>([]);
  const [plans, setPlans] = useState<Record<PlanTier, PlanLimits> | null>(null);

  const [activeFlipbook, setActiveFlipbook] = useState<Flipbook | null>(null);
  const [activeAnalyticsId, setActiveAnalyticsId] = useState<string | null>(null);
  const [publishingFlipbook, setPublishingFlipbook] = useState<Flipbook | null>(null);
  const [isPricingOpen, setIsPricingOpen] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [flipbooksError, setFlipbooksError] = useState<string | null>(null);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const openAuthModal = (mode: AuthModalMode = 'signin') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  };

  const navigateToAuthPage = (mode: AuthModalMode, returnTo?: string) => {
    setAuthModalOpen(false);
    setCurrentView(mode);
    const base = mode === 'signin' ? '/sign-in' : '/sign-up';
    const targetPath = returnTo ? `${base}?returnTo=${encodeURIComponent(returnTo)}` : base;
    if (window.location.pathname + window.location.search !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  };

  const navigateHome = () => {
    setActiveShareToken(null);
    setCurrentView('landing');
    if (window.location.pathname !== '/') {
      window.history.pushState(null, '', '/');
    }
  };

  useEffect(() => {
    if (authLoaded && !isSignedIn) {
      setActiveAnalyticsId(null);
      setPublishingFlipbook(null);
      if (['dashboard', 'editor', 'analytics', 'account'].includes(currentView)) {
        setActiveFlipbook(null);
        setCurrentView('landing');
      }
      return;
    }
    if (isSignedIn && authModalOpen) {
      setAuthModalOpen(false);
    }
    if (isSignedIn && (currentView === 'signin' || currentView === 'signup')) {
      const params = new URLSearchParams(window.location.search);
      const returnTo = params.get('returnTo');
      const token = returnTo ? parseShareTokenFromPath(returnTo) : null;
      if (token) {
        setActiveShareToken(token);
        setCurrentView('read');
        window.history.replaceState(null, '', `/s/${encodeURIComponent(token)}`);
      } else if (returnTo && returnTo.startsWith(APP_ROUTES.PRICING)) {
        setCurrentView('pricing');
        window.history.replaceState(null, '', returnTo);
      } else {
        setCurrentView('dashboard');
        window.history.replaceState(null, '', APP_ROUTES.DASHBOARD);
      }
    }
  }, [authLoaded, isSignedIn, authModalOpen, currentView]);

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      const token = parseShareTokenFromPath(path);
      if (token) {
        setActiveShareToken(token);
        setCurrentView('read');
      } else if (path === '/admin' || path.startsWith('/admin/')) {
        window.history.replaceState(null, '', '/');
        setCurrentView(isSignedIn ? 'dashboard' : 'landing');
      } else if (path.startsWith(APP_ROUTES.BILLING_SUCCESS)) {
        setCurrentView('billing-success');
      } else if (path.startsWith(APP_ROUTES.BILLING)) {
        setCurrentView('billing');
      } else if (path.startsWith(APP_ROUTES.PRICING)) {
        setCurrentView('pricing');
      } else if (path.startsWith(APP_ROUTES.DASHBOARD) || path.startsWith('/my-flipbooks')) {
        setCurrentView('dashboard');
      } else if (path.startsWith(APP_ROUTES.ACCOUNT)) {
        setCurrentView('account');
      } else if (path.startsWith('/sign-in')) {
        setCurrentView('signin');
      } else if (path.startsWith('/sign-up')) {
        setCurrentView('signup');
      } else {
        setActiveShareToken(null);
        setCurrentView('landing');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isSignedIn]);

  const authenticatedUser: User | null = useMemo(() => {
    if (!isSignedIn || !profile) return null;
    return {
      id: profile.id,
      name: profile.fullName,
      email: profile.email,
      role: profile.role,
      plan: profile.planTier,
      isSuspended: profile.isSuspended,
      ebooksGeneratedCount: profile.ebooksGeneratedCount,
      storageUsedBytes: profile.storageUsedBytes,
      flipbooksCreated: flipbooks.length,
      billingCycle: profile.billingCycle
    };
  }, [isSignedIn, profile, flipbooks.length]);

  useEffect(() => {
    if (!authLoaded) return;
    if (prevOrgIdRef.current !== activeOrgId) {
      prevOrgIdRef.current = activeOrgId;
      setFlipbooks([]);
      setActiveFlipbook(null);
      setActiveAnalyticsId(null);
      setPublishingFlipbook(null);
    }
    const initApp = async () => {
      setIsLoading(true);
      setFlipbooksError(null);
      setPlansError(null);
      try {
        const [booksRes, plansRes] = await Promise.allSettled([
          api.getFlipbooks(),
          api.getPlans()
        ]);

        const fetchedBooks = booksRes.status === 'fulfilled' ? booksRes.value : [];
        if (booksRes.status === 'fulfilled') {
          setFlipbooks(fetchedBooks || []);
        } else {
          setFlipbooks([]);
          setFlipbooksError(booksRes.reason?.message || 'Unable to load flipbooks from server.');
        }

        if (plansRes.status === 'fulfilled') {
          setPlans(plansRes.value);
        } else {
          setPlans(null);
          setPlansError(plansRes.reason?.message || 'Unable to load pricing tiers from server.');
        }

        const path = window.location.pathname;
        if (path.startsWith('/read/') || path.startsWith('/s/')) {
          const tok = parseShareTokenFromPath(path);
          if (tok) {
            setActiveShareToken(tok);
            setCurrentView('read');
          }
        } else if (path.startsWith('/view/')) {
          const id = path.replace('/view/', '');
          let match: Flipbook | null = (fetchedBooks || []).find(f => f.id === id || f.slug === id) || null;
          if (!match) {
            match = await api.getFlipbookById(id).catch(() => null);
          }
          if (match) {
            setActiveFlipbook(match);
            setCurrentView('viewer');
            api.recordAnalytics({ flipbookId: match.id, event: 'view' }).catch(() => {});
          }
        } else if (path.startsWith('/embed/')) {
          const id = path.replace('/embed/', '');
          let match: Flipbook | null = (fetchedBooks || []).find(f => f.id === id || f.slug === id) || null;
          if (!match) {
            match = await api.getFlipbookById(id).catch(() => null);
          }
          if (match) {
            setActiveFlipbook(match);
            setCurrentView('embed');
            api.recordAnalytics({ flipbookId: match.id, event: 'view' }).catch(() => {});
          }
        } else if (path.startsWith('/editor/')) {
          const id = path.replace('/editor/', '');
          let match: Flipbook | null = (fetchedBooks || []).find(f => f.id === id || f.slug === id) || null;
          if (!match) {
            match = await api.getFlipbookById(id).catch(() => null);
          }
          if (match) {
            setActiveFlipbook(match);
            setCurrentView('editor');
          }
        } else if (path.startsWith('/3d-book') || path.startsWith('/interactive-book')) {
          setCurrentView('3d-book');
        } else if (path.startsWith('/sign-in')) {
          setCurrentView('signin');
        } else if (path.startsWith('/sign-up')) {
          setCurrentView('signup');
        }
      } catch (e) {
        console.error('Initialization error', e);
      } finally {
        setIsLoading(false);
      }
    };

    initApp();
  }, [authLoaded, isSignedIn, profile?.role, activeOrgId, reloadNonce]);

  const handleCreateFlipbook = async (data: Partial<Flipbook>) => {
    if (!isSignedIn) {
      openAuthModal('signin');
      return;
    }
    const created = await api.createFlipbook(data);
    setFlipbooks(prev => [created, ...prev]);
    setActiveFlipbook(created);
    if (currentView !== 'dashboard') {
      setCurrentView('editor');
    }
    await refreshProfile().catch(() => {});
  };

  const handleUpdateFlipbook = async (updated: Flipbook) => {
    const saved = await api.updateFlipbook(updated.id, updated);
    setFlipbooks(prev => prev.map(f => (f.id === saved.id ? saved : f)));
    setActiveFlipbook(saved);
  };

  const handleDeleteFlipbook = async (id: string) => {
    await api.deleteFlipbook(id);
    setFlipbooks(prev => prev.filter(f => f.id !== id));
    if (activeFlipbook?.id === id) {
      setActiveFlipbook(null);
      setCurrentView('dashboard');
    }
    await refreshProfile().catch(() => {});
  };

  const handleDuplicateFlipbook = async (id: string) => {
    const copy = await api.duplicateFlipbook(id);
    if (copy) {
      setFlipbooks(prev => [copy, ...prev]);
      await refreshProfile().catch(() => {});
    }
  };

  if (currentView === 'read' && activeShareToken) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <ShareReaderPage
          token={activeShareToken}
          onGoHome={navigateHome}
          onRequireLogin={(returnToPath) => navigateToAuthPage('signin', returnToPath)}
        />
      </Suspense>
    );
  }

  if ((isLoading || !authLoaded) && !activeFlipbook) {
    return (
      <div className="w-screen h-screen flex flex-col items-center justify-center bg-[#EDF1F5] space-y-5">
        <BrandLogo size="xl" className="animate-pulse" />
        <div className="w-48 h-1.5 bg-[#DCE3EC] rounded-lg overflow-hidden">
          <div className="w-full h-full bg-[#0145F2] rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (currentView === 'viewer' && activeFlipbook) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <div className="w-screen h-screen overflow-hidden">
          <FlipbookViewer
            flipbook={activeFlipbook}
            onShare={() => setPublishingFlipbook(activeFlipbook)}
          />
          {publishingFlipbook && (
            <PublishModal
              flipbook={publishingFlipbook}
              isOpen={true}
              onClose={() => setPublishingFlipbook(null)}
            />
          )}
        </div>
      </Suspense>
    );
  }

  if (currentView === 'embed' && activeFlipbook) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <div className="w-full h-screen overflow-hidden">
          <FlipbookViewer flipbook={activeFlipbook} />
        </div>
      </Suspense>
    );
  }

  if (currentView === 'editor' && activeFlipbook) {
    const currentUserPlan = authenticatedUser && plans ? plans[authenticatedUser.plan] : undefined;
    const orgMembershipRole = activeFlipbook.orgId
      ? organizations.find((o) => o.id === activeFlipbook.orgId)?.role || null
      : null;
    const canEditActiveBook = activeFlipbook.orgId
      ? orgMembershipRole === 'editor' || orgMembershipRole === 'admin'
      : hasPermission('ebook:edit');
    return (
      <Suspense fallback={<RouteFallback />}>
        <ProtectedRoute
          onOpenAuth={openAuthModal}
          allowedRoles={['editor', 'admin']}
          authorized={canEditActiveBook}
          onGoToLibrary={navigateHome}
          fallbackTitle="Sign In to Edit Publications"
        >
          <EditorStudio
            flipbook={activeFlipbook}
            onSave={handleUpdateFlipbook}
            onPublish={() => setPublishingFlipbook(activeFlipbook)}
            onBack={() => setCurrentView('dashboard')}
            userPlan={currentUserPlan}
          />
          {publishingFlipbook && (
            <PublishModal
              flipbook={publishingFlipbook}
              isOpen={true}
              onClose={() => setPublishingFlipbook(null)}
              onFlipbookUpdated={(updated) => {
                setFlipbooks(prev => prev.map(f => (f.id === updated.id ? updated : f)));
                setActiveFlipbook(updated);
                setPublishingFlipbook(updated);
              }}
            />
          )}
        </ProtectedRoute>
        <AuthModal
          isOpen={authModalOpen}
          mode={authModalMode}
          onClose={() => setAuthModalOpen(false)}
          onSwitchMode={setAuthModalMode}
        />
      </Suspense>
    );
  }

  if (currentView === '3d-book') {
    const firstPublicToken = flipbooks.find((f) => f.defaultShareToken)?.defaultShareToken || null;
    return (
      <Suspense fallback={<RouteFallback />}>
        <InteractiveBookDemo
          onBackToApp={() => setCurrentView(isSignedIn ? 'dashboard' : 'landing')}
          readerToken={firstPublicToken}
          flipbooks={flipbooks}
          onOpenReader={(tok) => {
            setActiveShareToken(tok);
            setCurrentView('read');
            window.history.pushState(null, '', `/s/${encodeURIComponent(tok)}`);
          }}
        />
      </Suspense>
    );
  }

  if (currentView === 'signin') {
    return (
      <SignInPage
        onBackHome={navigateHome}
        onSwitchToSignUp={() => navigateToAuthPage('signup')}
      />
    );
  }

  if (currentView === 'signup') {
    return (
      <SignUpPage
        onBackHome={navigateHome}
        onSwitchToSignIn={() => navigateToAuthPage('signin')}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#EDF1F5] text-[#0A1128] font-sans selection:bg-[#E0E8FF] selection:text-[#0145F2]">

      <Navbar
        currentView={currentView === 'viewer' ? 'dashboard' : currentView}
        onNavigate={(view) => {
          if (view === 'pricing') {
            window.history.pushState(null, '', APP_ROUTES.PRICING);
            setCurrentView('pricing');
          } else if (view === 'billing') {
            window.history.pushState(null, '', APP_ROUTES.BILLING);
            setCurrentView('billing');
          } else if (view === 'dashboard') {
            window.history.pushState(null, '', APP_ROUTES.DASHBOARD);
            setCurrentView('dashboard');
          } else if (view === 'account') {
            window.history.pushState(null, '', APP_ROUTES.ACCOUNT);
            setCurrentView('account');
          } else if (view === 'landing') {
            navigateHome();
          } else {
            setCurrentView(view);
          }
        }}
        onUploadClick={() => {
          if (isSignedIn) {
            setCurrentView('dashboard');
          } else {
            openAuthModal('signin');
          }
        }}
        onOpenAuth={navigateToAuthPage}
        user={authenticatedUser}
      />

      {isSignedIn && (
        <BillingDunningBanner
          billingStatus={accessSnapshot?.user.billingStatus}
          orgBillingStatus={accessSnapshot?.organization?.billingStatus}
          orgName={accessSnapshot?.organization?.orgName}
          onOpenBilling={() => {
            window.history.pushState(null, '', APP_ROUTES.BILLING);
            setCurrentView('billing');
          }}
        />
      )}

      <main className="flex-1">
        {currentView === 'landing' && (
          <LandingPage
            onOpenDashboard={() => {
              if (isSignedIn) setCurrentView('dashboard');
              else openAuthModal('signin');
            }}
            onSelectFlipbook={(fb) => {
              setActiveFlipbook(fb);
              setCurrentView('viewer');
            }}
            onEditFlipbook={(fb) => {
              setActiveFlipbook(fb);
              setCurrentView('editor');
            }}
            onOpenShareToken={(token) => {
              setActiveShareToken(token);
              setCurrentView('read');
              window.history.pushState(null, '', `/s/${encodeURIComponent(token)}`);
            }}
            onCreateFlipbook={handleCreateFlipbook}
            onOpenPricing={() => (isSignedIn ? setIsPricingOpen(true) : openAuthModal('signup'))}
            flipbooks={flipbooks}
            plans={plans}
            isLoading={isLoading}
            flipbooksError={flipbooksError}
            plansError={plansError}
            onRetry={() => setReloadNonce(n => n + 1)}
          />
        )}

        {currentView === 'dashboard' && (
          <ProtectedRoute
            onOpenAuth={openAuthModal}
            onGoToLibrary={navigateHome}
            fallbackTitle="Workspace Sign In"
            fallbackDescription="Sign in to access your organizations, invitations, shared books, and workspace."
          >
            {authenticatedUser && (
              <Suspense fallback={<RouteFallback />}>
                <DashboardView
                  flipbooks={flipbooks}
                  user={authenticatedUser}
                  plans={plans}
                  isLoading={isLoading}
                  error={flipbooksError}
                  onRetry={() => setReloadNonce(n => n + 1)}
                  onSelectFlipbook={(fb) => {
                    setActiveFlipbook(fb);
                    setCurrentView('viewer');
                  }}
                  onEditFlipbook={(fb) => {
                    setActiveFlipbook(fb);
                    setCurrentView('editor');
                  }}
                  onFlipbookUpdated={(updated) => {
                    setFlipbooks(prev => prev.map(f => (f.id === updated.id ? updated : f)));
                    if (activeFlipbook?.id === updated.id) setActiveFlipbook(updated);
                  }}
                  onViewAnalytics={(fb) => {
                    setActiveAnalyticsId(fb.id);
                    setCurrentView('analytics');
                  }}
                  onShareFlipbook={(fb) => setPublishingFlipbook(fb)}
                  onCreateFlipbook={handleCreateFlipbook}
                  onDeleteFlipbook={handleDeleteFlipbook}
                  onDuplicateFlipbook={handleDuplicateFlipbook}
                  onOpenPricing={() => setIsPricingOpen(true)}
                  onOpenBilling={() => {
                    window.history.pushState(null, '', APP_ROUTES.BILLING);
                    setCurrentView('billing');
                  }}
                  onOpenPlayground={() => setCurrentView('3d-book')}
                  onGoHome={navigateHome}
                />
              </Suspense>
            )}
          </ProtectedRoute>
        )}

        {currentView === 'analytics' && activeAnalyticsId && (
          <ProtectedRoute
            onOpenAuth={openAuthModal}
            onGoToLibrary={navigateHome}
          >
            <Suspense fallback={<RouteFallback />}>
              <AnalyticsView
                flipbookId={activeAnalyticsId}
                onBack={() => setCurrentView('dashboard')}
              />
            </Suspense>
          </ProtectedRoute>
        )}

        {currentView === 'pricing' && (
          <Suspense fallback={<RouteFallback />}>
            <PricingPage
              onBack={() => {
                if (isSignedIn) {
                  window.history.pushState(null, '', APP_ROUTES.DASHBOARD);
                  setCurrentView('dashboard');
                } else {
                  navigateHome();
                }
              }}
              onRequireAuth={(plan, interval) =>
                navigateToAuthPage(
                  'signup',
                  `${APP_ROUTES.PRICING}?intent=checkout&plan=${encodeURIComponent(plan)}&interval=${encodeURIComponent(interval)}`
                )
              }
              onBillingSuccess={() => {
                window.history.pushState(null, '', APP_ROUTES.BILLING_SUCCESS);
                setCurrentView('billing-success');
              }}
              onOpenBilling={() => {
                window.history.pushState(null, '', APP_ROUTES.BILLING);
                setCurrentView('billing');
              }}
            />
          </Suspense>
        )}

        {currentView === 'billing' && (
          <ProtectedRoute onOpenAuth={openAuthModal} onGoToLibrary={navigateHome}>
            <Suspense fallback={<RouteFallback />}>
              <BillingPage
                onBackToDashboard={() => {
                  window.history.pushState(null, '', APP_ROUTES.DASHBOARD);
                  setCurrentView('dashboard');
                }}
                onBillingSuccess={() => {
                  window.history.pushState(null, '', APP_ROUTES.BILLING_SUCCESS);
                  setCurrentView('billing-success');
                }}
                onOpenPricing={() => {
                  window.history.pushState(null, '', APP_ROUTES.PRICING);
                  setCurrentView('pricing');
                }}
              />
            </Suspense>
          </ProtectedRoute>
        )}

        {currentView === 'billing-success' && (
          <ProtectedRoute onOpenAuth={openAuthModal} onGoToLibrary={navigateHome}>
            <Suspense fallback={<RouteFallback />}>
              <BillingSuccessPage
                onGoToDashboard={() => {
                  window.history.pushState(null, '', APP_ROUTES.DASHBOARD);
                  setCurrentView('dashboard');
                }}
                onGoToBilling={() => {
                  window.history.pushState(null, '', APP_ROUTES.BILLING);
                  setCurrentView('billing');
                }}
              />
            </Suspense>
          </ProtectedRoute>
        )}

        {currentView === 'account' && (
          <ProtectedRoute onOpenAuth={openAuthModal}>
            <AccountPrivacyPanel
              onBack={() => {
                window.history.pushState(null, '', APP_ROUTES.DASHBOARD);
                setCurrentView('dashboard');
              }}
              onOpenBilling={() => {
                window.history.pushState(null, '', APP_ROUTES.BILLING);
                setCurrentView('billing');
              }}
              onOpenPricing={() => {
                window.history.pushState(null, '', APP_ROUTES.PRICING);
                setCurrentView('pricing');
              }}
            />
          </ProtectedRoute>
        )}
      </main>

      {currentView === 'landing' && (
        <Footer
          onNavigate={(view) => {
            if (view === 'landing') {
              navigateHome();
            } else if (view === 'dashboard') {
              window.history.pushState(null, '', APP_ROUTES.DASHBOARD);
              setCurrentView('dashboard');
            } else if (view === 'pricing') {
              window.history.pushState(null, '', APP_ROUTES.PRICING);
              setCurrentView('pricing');
            } else if (view === 'billing') {
              window.history.pushState(null, '', APP_ROUTES.BILLING);
              setCurrentView('billing');
            } else if (view === 'account') {
              window.history.pushState(null, '', APP_ROUTES.ACCOUNT);
              setCurrentView('account');
            }
          }}
          onOpenAuth={navigateToAuthPage}
        />
      )}

      <AuthModal
        isOpen={authModalOpen}
        mode={authModalMode}
        onClose={() => setAuthModalOpen(false)}
        onSwitchMode={setAuthModalMode}
      />

      {publishingFlipbook && (
        <Suspense fallback={null}>
          <PublishModal
            flipbook={publishingFlipbook}
            isOpen={true}
            onClose={() => setPublishingFlipbook(null)}
            onFlipbookUpdated={(updated) => {
              setFlipbooks(prev => prev.map(f => (f.id === updated.id ? updated : f)));
              setPublishingFlipbook(updated);
              if (activeFlipbook?.id === updated.id) setActiveFlipbook(updated);
            }}
          />
        </Suspense>
      )}

      {authenticatedUser && isPricingOpen && (
        <Suspense fallback={null}>
          <PricingModal
            isOpen={isPricingOpen}
            onClose={() => setIsPricingOpen(false)}
            currentUser={authenticatedUser}
            onPlanUpdated={() => {
              refreshProfile().catch(() => {});
            }}
            onBillingSuccess={() => {
              window.history.pushState(null, '', APP_ROUTES.BILLING_SUCCESS);
              setCurrentView('billing-success');
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
