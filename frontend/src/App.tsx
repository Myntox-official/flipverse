import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@clerk/react';
import { useQuery } from '@tanstack/react-query';
import type { Flipbook, User, PlanTier, PlanLimits } from '@/types';
import type { AuthModalMode } from '@/types/auth.types';
import { api, getCachedFlipbooks, getCachedPlans, setCachedFlipbooks, setCachedPlans } from '@/services/api';
import { mergeFlipbookUpdate } from '@/utils/flipbookMerge';
import { queryClient, queryKeys } from '@/lib/query-client';
import { ApiRequestError, subscribeHttpClientEvents } from '@/services/rbacApi';
import { AppError } from '@/lib/errors/appError';
import { ERROR_CODES } from '@/lib/errors/errorCodes';
import { useNetworkAndTabSync } from '@/hooks/useNetworkSync';
import { Navbar } from '@/components/layout/Navbar';
import { Footer } from '@/components/layout/Footer';
import { LandingPage } from '@/pages/LandingPage';
import { FeatureErrorBoundary } from '@/components/Errors/ErrorBoundaries';
import {
  AuthErrorPage,
  ConflictResolutionModal,
  ForbiddenPlanPage,
  MaintenancePage,
  NotFoundPage,
  SystemBanners
} from '@/components/Errors/ErrorPages';
import { useRbacContext } from '@/features/auth/hooks/useRbacContext';
import { ProtectedRoute } from '@/features/auth/components/ProtectedRoute';

const AuthModal = lazy(() =>
  import('@/features/auth/components/AuthModal').then((m) => ({ default: m.AuthModal }))
);
const AccountPrivacyPanel = lazy(() =>
  import('@/features/auth/components/AccountPrivacyPanel').then((m) => ({ default: m.AccountPrivacyPanel }))
);
const SignInPage = lazy(() =>
  import('@/features/auth/pages/SignInPage').then((m) => ({ default: m.SignInPage }))
);
const SignUpPage = lazy(() =>
  import('@/features/auth/pages/SignUpPage').then((m) => ({ default: m.SignUpPage }))
);
import { BrandLogo } from '@/components/ui/BrandLogo';
import { FeedbackProvider } from '@/components/feedback/FeedbackProvider';
import { EditorSkeleton, ViewerSkeleton } from '@/components/ui/Skeletons';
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
const InviteAcceptPage = lazy(() =>
  import('@/pages/InviteAcceptPage').then((m) => ({ default: m.InviteAcceptPage }))
);

const RouteFallback: React.FC = () => (
  <div className="w-full min-h-[50vh] bg-[#EDF1F5] p-6">
    <div className="max-w-6xl mx-auto space-y-4">
      <div className="h-8 w-48 rounded-lg fv-shimmer" />
      <div className="h-64 w-full rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] p-4 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-md fv-shimmer" />
        <div className="rounded-md fv-shimmer" />
        <div className="rounded-md fv-shimmer" />
      </div>
    </div>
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
  | 'signup'
  | 'not-found'
  | 'forbidden'
  | 'auth-error'
  | 'maintenance';

function classifyPathToView(pathname: string): AppView {
  if (pathname === '/' || pathname === '') return 'landing';
  if (pathname.startsWith(APP_ROUTES.BILLING_SUCCESS)) return 'billing-success';
  if (pathname.startsWith(APP_ROUTES.BILLING)) return 'billing';
  if (pathname.startsWith(APP_ROUTES.PRICING)) return 'pricing';
  if (pathname.startsWith(APP_ROUTES.DASHBOARD) || pathname.startsWith('/my-flipbooks')) return 'dashboard';
  if (pathname.startsWith(APP_ROUTES.ACCOUNT)) return 'account';
  if (pathname.startsWith('/3d-book') || pathname.startsWith('/interactive-book')) return '3d-book';
  if (pathname.startsWith('/sign-in')) return 'signin';
  if (pathname.startsWith('/sign-up')) return 'signup';
  if (pathname.startsWith(APP_ROUTES.ERROR_AUTH)) return 'auth-error';
  if (pathname.startsWith(APP_ROUTES.ERROR_FORBIDDEN)) return 'forbidden';
  if (pathname.startsWith(APP_ROUTES.MAINTENANCE)) return 'maintenance';
  if (
    pathname.startsWith('/view/') ||
    pathname.startsWith('/embed/') ||
    pathname.startsWith('/editor/') ||
    pathname.startsWith('/s/') ||
    pathname.startsWith('/read/') ||
    pathname === APP_ROUTES.INVITE_ACCEPT
  ) {
    return 'landing';
  }
  return 'not-found';
}

function parseShareTokenFromPath(pathname: string, search: string = ''): { token: string; embedded: boolean } | null {
  const params = new URLSearchParams(search);
  const queryToken = params.get('token')?.trim();
  const isEmbedFlag = params.get('embed') === '1';

  if (pathname.startsWith('/embed/') && queryToken) {
    return { token: queryToken, embedded: true };
  }
  if (pathname.startsWith('/s/')) {
    const rest = pathname.slice('/s/'.length).split('/')[0];
    return rest ? { token: decodeURIComponent(rest), embedded: isEmbedFlag } : null;
  }
  if (pathname.startsWith('/read/')) {
    const rest = pathname.slice('/read/'.length).split('/')[0];
    return rest ? { token: decodeURIComponent(rest), embedded: isEmbedFlag } : null;
  }
  return null;
}

export function App() {
  const { isLoaded: authLoaded, isSignedIn } = useAuth();
  const {
    profile,
    userId: authUserId,
    scopeKey,
    accessSnapshot,
    activeOrgId,
    setActiveOrgId,
    organizations,
    hasPermission,
    refreshRole: refreshProfile
  } = useRbacContext();
  const prevOrgIdRef = useRef<string | null>(activeOrgId);

  const initialShareMatch =
    typeof window !== 'undefined' ? parseShareTokenFromPath(window.location.pathname, window.location.search) : null;

  const [currentView, setCurrentView] = useState<AppView>(() => {
    if (initialShareMatch) return 'read';
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p === '/admin' || p.startsWith('/admin/')) {
        window.history.replaceState(null, '', '/');
        return 'landing';
      }
      return classifyPathToView(p);
    }
    return 'landing';
  });
  const [activeShareToken, setActiveShareToken] = useState<string | null>(initialShareMatch?.token || null);
  const [isShareEmbedded, setIsShareEmbedded] = useState<boolean>(Boolean(initialShareMatch?.embedded));
  const [directAccessError, setDirectAccessError] = useState<{
    status?: number;
    code?: string;
    message: string;
    returnToPath: string;
    embedded?: boolean;
  } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authModalMounted, setAuthModalMounted] = useState<boolean>(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>('signin');

  const initialCachedBooks = useMemo(() => getCachedFlipbooks(), []);

  const [activeFlipbook, setActiveFlipbook] = useState<Flipbook | null>(null);
  const [activeAnalyticsId, setActiveAnalyticsId] = useState<string | null>(null);
  const [publishingFlipbook, setPublishingFlipbook] = useState<Flipbook | null>(null);
  const [isPricingOpen, setIsPricingOpen] = useState<boolean>(false);
  const [isSlowLoading, setIsSlowLoading] = useState<boolean>(false);
  const [cancelSlowFn, setCancelSlowFn] = useState<(() => void) | undefined>(undefined);
  const [sessionExpiredBanner, setSessionExpiredBanner] = useState<boolean>(false);
  const [maintenanceError, setMaintenanceError] = useState<AppError | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    draft: Flipbook;
    currentVersion?: number;
  } | null>(null);

  const initialPathname = typeof window !== 'undefined' ? window.location.pathname : '/';
  const isInitialDeepLink =
    initialPathname.startsWith('/view/') ||
    initialPathname.startsWith('/embed/') ||
    initialPathname.startsWith('/editor/') ||
    initialPathname === APP_ROUTES.INVITE_ACCEPT;

  const viewNeedsEbooksList =
    (currentView === 'landing' && !isInitialDeepLink) ||
    currentView === 'dashboard' ||
    currentView === 'analytics' ||
    currentView === '3d-book';

  const viewNeedsPlans =
    currentView === 'landing' ||
    currentView === 'dashboard' ||
    currentView === 'pricing' ||
    currentView === 'billing' ||
    currentView === 'account';

  const ebooksQuery = useQuery({
    queryKey: queryKeys.ebooks.list(scopeKey),
    enabled: authLoaded && viewNeedsEbooksList,
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    placeholderData: () => {
      if (isSignedIn && authUserId) {
        return queryClient.getQueryData<Flipbook[]>(queryKeys.ebooks.list(scopeKey)) ?? initialCachedBooks ?? undefined;
      }
      return initialCachedBooks ?? undefined;
    },
    queryFn: () => api.getFlipbooks()
  });

  const plansQuery = useQuery<Record<PlanTier, PlanLimits>>({
    queryKey: queryKeys.plans.all,
    enabled: viewNeedsPlans,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    placeholderData: () => getCachedPlans() ?? undefined,
    queryFn: async () => {
      const p = await api.getPlans();
      setCachedPlans(p);
      return p;
    }
  });

  const flipbooks = useMemo(() => ebooksQuery.data ?? [], [ebooksQuery.data]);
  const flipbooksRef = useRef<Flipbook[]>(flipbooks);
  const currentViewRef = useRef<AppView>(currentView);
  const recordedViewKeyRef = useRef<string | null>(null);

  useEffect(() => {
    flipbooksRef.current = flipbooks;
  }, [flipbooks]);

  useEffect(() => {
    currentViewRef.current = currentView;
  }, [currentView]);
  const plans = plansQuery.data ?? null;
  const isLoading = ebooksQuery.isPending && !ebooksQuery.data;
  const flipbooksError = ebooksQuery.isError
    ? (ebooksQuery.error instanceof Error ? ebooksQuery.error.message : 'Unable to load flipbooks from server.')
    : null;
  const plansError = plansQuery.isError
    ? (plansQuery.error instanceof Error ? plansQuery.error.message : 'Unable to load pricing tiers from server.')
    : null;

  const updateFlipbooksCache = useCallback(
    (updater: (prev: Flipbook[]) => Flipbook[]) => {
      queryClient.setQueryData<Flipbook[]>(queryKeys.ebooks.list(scopeKey), (prev) => {
        const next = updater(prev ?? []);
        setCachedFlipbooks(next);
        return next;
      });
    },
    [scopeKey]
  );

  const applyFlipbookUpdate = useCallback(
    (updated: Flipbook) => {
      updateFlipbooksCache((prev) => {
        const exists = prev.some((f) => f.id === updated.id);
        return exists
          ? prev.map((f) => (f.id === updated.id ? mergeFlipbookUpdate(f, updated) : f))
          : [updated, ...prev];
      });
      queryClient.setQueryData<Flipbook>(queryKeys.ebooks.detail(updated.id), (prev) =>
        mergeFlipbookUpdate(prev, updated)
      );
      setActiveFlipbook((prev) => (prev?.id === updated.id ? mergeFlipbookUpdate(prev, updated) : prev));
      setPublishingFlipbook((prev) => (prev?.id === updated.id ? mergeFlipbookUpdate(prev, updated) : prev));
    },
    [updateFlipbooksCache]
  );

  const { isOnline } = useNetworkAndTabSync({
    onSessionExpired: () => setSessionExpiredBanner(true),
    onOrgSwitched: (orgId) => setActiveOrgId(orgId)
  });

  useEffect(() => {
    subscribeHttpClientEvents({
      onSessionExpired: () => setSessionExpiredBanner(true),
      onServiceUnavailable: (err) => setMaintenanceError(err),
      onSlowLoadingChange: (slow, cancelFn) => {
        setIsSlowLoading(slow);
        setCancelSlowFn(() => cancelFn);
      }
    });
    return () => subscribeHttpClientEvents(null);
  }, []);

  const openAuthModal = (mode: AuthModalMode = 'signin') => {
    setAuthModalMode(mode);
    setAuthModalMounted(true);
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

  const syncRouteForLocation = useCallback(async (path: string, search: string) => {
    if (path.startsWith('/view/')) {
      const id = decodeURIComponent(path.replace('/view/', ''));
      let match: Flipbook | null = flipbooksRef.current.find((f) => f.id === id || f.slug === id) || null;
      if (!match) {
        try {
          match = await queryClient.fetchQuery({
            queryKey: queryKeys.ebooks.detail(id),
            staleTime: 60 * 1000,
            queryFn: () => api.getFlipbookById(id)
          });
        } catch (err: unknown) {
          const apiErr = err instanceof ApiRequestError ? err : null;
          setDirectAccessError({
            status: apiErr?.status,
            code: apiErr?.code,
            message: err instanceof Error ? err.message : 'Unable to access this publication.',
            returnToPath: path,
            embedded: false
          });
          setCurrentView('viewer');
        }
      }
      if (match) {
        setDirectAccessError(null);
        setActiveFlipbook(match);
        setCurrentView('viewer');
        const viewKey = `${path}:${match.id}`;
        if (recordedViewKeyRef.current !== viewKey) {
          recordedViewKeyRef.current = viewKey;
          api.recordAnalytics({ flipbookId: match.id, event: 'view' }).catch(() => {});
        }
      }
    } else if (path.startsWith('/embed/')) {
      const id = decodeURIComponent(path.replace('/embed/', ''));
      let match: Flipbook | null = flipbooksRef.current.find((f) => f.id === id || f.slug === id) || null;
      if (!match) {
        try {
          match = await queryClient.fetchQuery({
            queryKey: queryKeys.ebooks.detail(id),
            staleTime: 60 * 1000,
            queryFn: () => api.getFlipbookById(id)
          });
        } catch (err: unknown) {
          const apiErr = err instanceof ApiRequestError ? err : null;
          setDirectAccessError({
            status: apiErr?.status,
            code: apiErr?.code,
            message: err instanceof Error ? err.message : 'Unable to embed this publication.',
            returnToPath: path + search,
            embedded: true
          });
          setCurrentView('embed');
        }
      }
      if (match) {
        setDirectAccessError(null);
        setActiveFlipbook(match);
        setCurrentView('embed');
        const viewKey = `${path}:${match.id}`;
        if (recordedViewKeyRef.current !== viewKey) {
          recordedViewKeyRef.current = viewKey;
          api.recordAnalytics({ flipbookId: match.id, event: 'view' }).catch(() => {});
        }
      }
    } else if (path.startsWith('/editor/')) {
      const id = path.replace('/editor/', '');
      let match: Flipbook | null = flipbooksRef.current.find((f) => f.id === id || f.slug === id) || null;
      if (!match) {
        match = await queryClient
          .fetchQuery({
            queryKey: queryKeys.ebooks.detail(id),
            staleTime: 60 * 1000,
            queryFn: () => api.getFlipbookById(id)
          })
          .catch(() => null);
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
    } else {
      const classified = classifyPathToView(path);
      if (classified !== 'landing') {
        setCurrentView(classified);
      }
    }
  }, []);

  useEffect(() => {
    if (authLoaded && !isSignedIn) {
      setActiveAnalyticsId(null);
      setPublishingFlipbook(null);
      if (['dashboard', 'editor', 'analytics', 'account'].includes(currentViewRef.current)) {
        setActiveFlipbook(null);
        setCurrentView('landing');
      }
      return;
    }
    if (isSignedIn) {
      setAuthModalOpen(false);
    }
    if (isSignedIn && (currentViewRef.current === 'signin' || currentViewRef.current === 'signup')) {
      const params = new URLSearchParams(window.location.search);
      const returnTo = params.get('returnTo');
      const shareMatch = returnTo ? parseShareTokenFromPath(returnTo.split('?')[0], returnTo.includes('?') ? `?${returnTo.split('?')[1]}` : '') : null;
      if (shareMatch) {
        setActiveShareToken(shareMatch.token);
        setIsShareEmbedded(shareMatch.embedded);
        setDirectAccessError(null);
        setCurrentView('read');
        window.history.replaceState(null, '', returnTo || `/s/${encodeURIComponent(shareMatch.token)}`);
      } else if (returnTo && (returnTo.startsWith('/view/') || returnTo.startsWith('/embed/'))) {
        setDirectAccessError(null);
        window.history.replaceState(null, '', returnTo);
        const [rtPath, rtQuery] = returnTo.split('?');
        void syncRouteForLocation(rtPath, rtQuery ? `?${rtQuery}` : '');
      } else if (returnTo && returnTo.startsWith(APP_ROUTES.PRICING)) {
        setCurrentView('pricing');
        window.history.replaceState(null, '', returnTo);
      } else {
        setCurrentView('dashboard');
        window.history.replaceState(null, '', APP_ROUTES.DASHBOARD);
      }
    }
  }, [authLoaded, isSignedIn, syncRouteForLocation]);

  useEffect(() => {
    const handlePopState = () => {
      const path = window.location.pathname;
      const shareMatch = parseShareTokenFromPath(path, window.location.search);
      if (shareMatch) {
        setActiveShareToken(shareMatch.token);
        setIsShareEmbedded(shareMatch.embedded);
        setDirectAccessError(null);
        setCurrentView('read');
      } else if (path.startsWith('/view/')) {
        const id = path.slice('/view/'.length);
        const match = flipbooksRef.current.find(f => f.id === id || f.slug === id);
        if (match) {
          setDirectAccessError(null);
          setActiveFlipbook(match);
          setCurrentView('viewer');
        }
      } else if (path.startsWith('/embed/')) {
        const id = path.slice('/embed/'.length);
        const match = flipbooksRef.current.find(f => f.id === id || f.slug === id);
        if (match) {
          setDirectAccessError(null);
          setActiveFlipbook(match);
          setCurrentView('embed');
        }
      } else if (path.startsWith('/editor/')) {
        const id = path.slice('/editor/'.length);
        const match = flipbooksRef.current.find(f => f.id === id || f.slug === id);
        if (match) {
          setActiveFlipbook(match);
          setCurrentView('editor');
        }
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
        setIsShareEmbedded(false);
        setDirectAccessError(null);
        setCurrentView(classifyPathToView(path));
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
    const path = window.location.pathname;
    const shareMatch = parseShareTokenFromPath(path, window.location.search);
    if (shareMatch) {
      setActiveShareToken(shareMatch.token);
      setIsShareEmbedded(shareMatch.embedded);
      setDirectAccessError(null);
      setCurrentView('read');
      return;
    }

    if (!authLoaded) return;
    if (prevOrgIdRef.current !== activeOrgId) {
      prevOrgIdRef.current = activeOrgId;
      setActiveFlipbook(null);
      setActiveAnalyticsId(null);
      setPublishingFlipbook(null);
    }

    void syncRouteForLocation(path, window.location.search);
  }, [authLoaded, isSignedIn, activeOrgId, syncRouteForLocation]);

  const handleCreateFlipbook = async (data: Partial<Flipbook>) => {
    if (!isSignedIn) {
      openAuthModal('signin');
      return;
    }
    const created = await api.createFlipbook(data);
    updateFlipbooksCache((prev) => [created, ...prev.filter((f) => f.id !== created.id)]);
    queryClient.setQueryData(queryKeys.ebooks.detail(created.id), created);
    setActiveFlipbook(created);
    if (currentView !== 'dashboard') {
      setCurrentView('editor');
    }
    void refreshProfile().catch(() => {});
  };

  const handleUpdateFlipbook = async (updated: Flipbook, forceOverwrite = false) => {
    try {
      const payload = forceOverwrite ? { ...updated, version: undefined } : updated;
      const saved = await api.updateFlipbook(
        updated.id,
        payload,
        forceOverwrite ? undefined : updated.version
      );
      setPendingConflict(null);
      updateFlipbooksCache((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      queryClient.setQueryData(queryKeys.ebooks.detail(saved.id), saved);
      setActiveFlipbook(saved);
    } catch (err: unknown) {
      if (err instanceof AppError && (err.status === 409 || err.code === ERROR_CODES.CONFLICT_STALE_VERSION)) {
        const curVer = typeof err.meta?.currentVersion === 'number' ? err.meta.currentVersion : undefined;
        setPendingConflict({ draft: updated, currentVersion: curVer });
        return;
      }
      throw err;
    }
  };

  const handleDeleteFlipbook = async (id: string) => {
    updateFlipbooksCache((prev) => prev.filter((f) => f.id !== id));
    queryClient.removeQueries({ queryKey: queryKeys.ebooks.detail(id) });
    queryClient.removeQueries({ queryKey: queryKeys.ebooks.editor(id) });
    if (activeFlipbook?.id === id) {
      setActiveFlipbook(null);
      setCurrentView('dashboard');
    }
    await api.deleteFlipbook(id);
    void refreshProfile().catch(() => {});
  };

  const handleDuplicateFlipbook = async (id: string) => {
    const copy = await api.duplicateFlipbook(id);
    if (copy) {
      updateFlipbooksCache((prev) => [copy, ...prev.filter((f) => f.id !== copy.id)]);
      queryClient.setQueryData(queryKeys.ebooks.detail(copy.id), copy);
      void refreshProfile().catch(() => {});
    }
  };

  if (typeof window !== 'undefined' && window.location.pathname === '/invite/accept') {
    return (
      <Suspense fallback={<RouteFallback />}>
        <InviteAcceptPage
          onGoHome={navigateHome}
          onRequireAuth={(mode, returnTo) => navigateToAuthPage(mode, returnTo)}
        />
      </Suspense>
    );
  }

  if (currentView === 'read' && activeShareToken) {
    return (
      <Suspense fallback={<RouteFallback />}>
        <ShareReaderPage
          token={activeShareToken}
          embedded={isShareEmbedded}
          onGoHome={navigateHome}
          onRequireLogin={(returnToPath) => navigateToAuthPage('signin', returnToPath)}
        />
      </Suspense>
    );
  }

  if ((currentView === 'viewer' || currentView === 'embed') && isLoading && !activeFlipbook && !directAccessError) {
    return <ViewerSkeleton />;
  }

  if (currentView === 'editor' && isLoading && !activeFlipbook) {
    return <EditorSkeleton />;
  }

  if ((currentView === 'viewer' || currentView === 'embed') && directAccessError && !activeFlipbook) {
    const isAuthRequired = directAccessError.status === 401;
    return (
      <div className="min-h-screen bg-[#EDF1F5] flex flex-col">
        {!directAccessError.embedded && (
          <header className="h-16 bg-[#FFFFFF] border-b border-[#DCE3EC] px-6 flex items-center justify-between">
            <BrandLogo size="sm" onClick={navigateHome} />
          </header>
        )}
        <div className="flex-1 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-[#FFFFFF] rounded-lg border border-[#DCE3EC] shadow-card p-8 text-center space-y-4">
            <h2 className="text-xl font-extrabold text-[#0A1128]">
              {isAuthRequired ? 'Sign In Required' : 'Publication Unavailable'}
            </h2>
            <p className="text-xs sm:text-sm text-[#5A657D] leading-relaxed">
              {directAccessError.message}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              {isAuthRequired && (
                <button
                  type="button"
                  onClick={() => navigateToAuthPage('signin', directAccessError.returnToPath)}
                  className="px-4 py-2 rounded-lg bg-[#0145F2] hover:bg-[#0035C0] text-white text-xs font-bold transition"
                >
                  Sign In to Read
                </button>
              )}
              {!directAccessError.embedded && (
                <button
                  type="button"
                  onClick={navigateHome}
                  className="px-4 py-2 rounded-lg border border-[#DCE3EC] bg-[#FFFFFF] hover:bg-[#EDF1F5] text-[#0A1128] text-xs font-bold transition"
                >
                  Return to Flipverse
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (currentView === 'viewer' && activeFlipbook) {
    const canShareActiveViewerBook = Boolean(
      authenticatedUser &&
        !authenticatedUser.isSuspended &&
        (activeFlipbook.orgId
          ? hasPermission('ebook:share')
          : activeFlipbook.userId === authenticatedUser.id && hasPermission('ebook:share'))
    );
    return (
      <Suspense fallback={<RouteFallback />}>
        <div className="w-screen h-screen overflow-hidden">
          <FlipbookViewer
            flipbook={activeFlipbook}
            onShare={canShareActiveViewerBook ? () => setPublishingFlipbook(activeFlipbook) : undefined}
          />
          {publishingFlipbook && (
            <PublishModal
              flipbook={publishingFlipbook}
              isOpen={true}
              onClose={() => setPublishingFlipbook(null)}
              onFlipbookUpdated={applyFlipbookUpdate}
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
      <Suspense fallback={<EditorSkeleton />}>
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
            onFlipbookSync={(updated) => {
              updateFlipbooksCache((prev) =>
                prev.some((f) => f.id === updated.id)
                  ? prev.map((f) => (f.id === updated.id ? updated : f))
                  : [updated, ...prev]
              );
              queryClient.setQueryData(queryKeys.ebooks.detail(updated.id), updated);
              if (activeFlipbook?.id === updated.id) {
                setActiveFlipbook(updated);
              }
            }}
            onDuplicated={(copy) => {
              updateFlipbooksCache((prev) => [copy, ...prev.filter((f) => f.id !== copy.id)]);
            }}
            onPublish={() => setPublishingFlipbook(activeFlipbook)}
            onBack={() => setCurrentView('dashboard')}
            userPlan={currentUserPlan}
          />
          {publishingFlipbook && (
            <PublishModal
              flipbook={publishingFlipbook}
              isOpen={true}
              onClose={() => setPublishingFlipbook(null)}
              onFlipbookUpdated={applyFlipbookUpdate}
            />
          )}
        </ProtectedRoute>
        <ConflictResolutionModal
        isOpen={Boolean(pendingConflict)}
        itemTitle={pendingConflict?.draft.title}
        currentVersion={pendingConflict?.currentVersion}
        onClose={() => setPendingConflict(null)}
        onReloadLatest={async () => {
          if (!pendingConflict) return;
          const id = pendingConflict.draft.id;
          setPendingConflict(null);
          const fresh = await api.getFlipbookById(id).catch(() => null);
          if (fresh) {
            updateFlipbooksCache((prev) => prev.map((f) => (f.id === fresh.id ? fresh : f)));
            queryClient.setQueryData(queryKeys.ebooks.detail(fresh.id), fresh);
            setActiveFlipbook(fresh);
          }
        }}
        onOverwriteMine={() => {
          if (!pendingConflict) return;
          void handleUpdateFlipbook(pendingConflict.draft, true);
        }}
      />

      {authModalMounted && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={authModalOpen}
            mode={authModalMode}
            onClose={() => setAuthModalOpen(false)}
            onSwitchMode={setAuthModalMode}
          />
        </Suspense>
      )}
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
      <Suspense fallback={<RouteFallback />}>
        <SignInPage
          onBackHome={navigateHome}
          onSwitchToSignUp={() => navigateToAuthPage('signup')}
        />
      </Suspense>
    );
  }

  if (currentView === 'signup') {
    return (
      <Suspense fallback={<RouteFallback />}>
        <SignUpPage
          onBackHome={navigateHome}
          onSwitchToSignIn={() => navigateToAuthPage('signin')}
        />
      </Suspense>
    );
  }

  return (
    <FeedbackProvider>
      <div className="min-h-screen flex flex-col bg-[#EDF1F5] text-[#0A1128] font-sans selection:bg-[#E0E8FF] selection:text-[#0145F2]">

      <Navbar
        currentView={
          currentView === 'viewer'
            ? 'dashboard'
            : currentView === 'not-found' || currentView === 'forbidden' || currentView === 'auth-error' || currentView === 'maintenance'
              ? 'landing'
              : currentView
        }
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

      <SystemBanners
        isOffline={!isOnline}
        isSlowLoading={isSlowLoading}
        sessionExpired={sessionExpiredBanner}
        onCancelSlow={cancelSlowFn}
        onReauth={() => navigateToAuthPage('signin', window.location.pathname + window.location.search)}
        onDismissSessionBanner={() => setSessionExpiredBanner(false)}
      />

      <main className="flex-1">
        {(currentView === 'maintenance' || (maintenanceError && currentView === 'landing' && flipbooksError)) && (
          <MaintenancePage
            message={maintenanceError?.message}
            requestId={maintenanceError?.requestId}
            onRetry={() => {
              setMaintenanceError(null);
              void ebooksQuery.refetch();
            }}
          />
        )}

        {currentView === 'not-found' && (
          <NotFoundPage
            isSignedIn={Boolean(isSignedIn)}
            path={typeof window !== 'undefined' ? window.location.pathname : undefined}
            onGoDashboard={() => {
              window.history.pushState(null, '', APP_ROUTES.DASHBOARD);
              setCurrentView('dashboard');
            }}
            onGoHome={navigateHome}
          />
        )}

        {currentView === 'forbidden' && (
          <ForbiddenPlanPage
            onUpgrade={() => {
              window.history.pushState(null, '', APP_ROUTES.PRICING);
              setCurrentView('pricing');
            }}
            onGoBack={() => {
              if (isSignedIn) {
                window.history.pushState(null, '', APP_ROUTES.DASHBOARD);
                setCurrentView('dashboard');
              } else {
                navigateHome();
              }
            }}
          />
        )}

        {currentView === 'auth-error' && (
          <AuthErrorPage
            redirectTo={
              typeof window !== 'undefined'
                ? (new URLSearchParams(window.location.search).get('redirectTo') ?? undefined)
                : '/'
            }
            onSignIn={(safeRedirect) => navigateToAuthPage('signin', safeRedirect)}
            onGoHome={navigateHome}
          />
        )}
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
              setIsShareEmbedded(false);
              setDirectAccessError(null);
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
            onRetry={() => void ebooksQuery.refetch()}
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
              <FeatureErrorBoundary featureName="Workspace Dashboard" onGoHome={navigateHome}>
                <Suspense fallback={<RouteFallback />}>
                  <DashboardView
                  flipbooks={flipbooks}
                  user={authenticatedUser}
                  plans={plans}
                  isLoading={isLoading}
                  error={flipbooksError}
                  onRetry={() => void ebooksQuery.refetch()}
                  onSelectFlipbook={(fb) => {
                    setActiveFlipbook(fb);
                    setCurrentView('viewer');
                  }}
                  onEditFlipbook={(fb) => {
                    setActiveFlipbook(fb);
                    setCurrentView('editor');
                  }}
                  onFlipbookUpdated={applyFlipbookUpdate}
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
              </FeatureErrorBoundary>
            )}
          </ProtectedRoute>
        )}

        {currentView === 'analytics' && activeAnalyticsId && (
          <ProtectedRoute
            onOpenAuth={openAuthModal}
            onGoToLibrary={navigateHome}
          >
            <FeatureErrorBoundary featureName="Analytics" onGoHome={navigateHome}>
              <Suspense fallback={<RouteFallback />}>
                <AnalyticsView
                  flipbookId={activeAnalyticsId}
                  onBack={() => setCurrentView('dashboard')}
                />
              </Suspense>
            </FeatureErrorBoundary>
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
            <FeatureErrorBoundary featureName="Billing & Subscriptions" onGoHome={navigateHome}>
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
            </FeatureErrorBoundary>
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
            <FeatureErrorBoundary featureName="Account & Privacy" onGoHome={navigateHome}>
              <Suspense fallback={<RouteFallback />}>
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
              </Suspense>
            </FeatureErrorBoundary>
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

      <ConflictResolutionModal
        isOpen={Boolean(pendingConflict)}
        itemTitle={pendingConflict?.draft.title}
        currentVersion={pendingConflict?.currentVersion}
        onClose={() => setPendingConflict(null)}
        onReloadLatest={async () => {
          if (!pendingConflict) return;
          const id = pendingConflict.draft.id;
          setPendingConflict(null);
          const fresh = await api.getFlipbookById(id).catch(() => null);
          if (fresh) {
            updateFlipbooksCache((prev) => prev.map((f) => (f.id === fresh.id ? fresh : f)));
            queryClient.setQueryData(queryKeys.ebooks.detail(fresh.id), fresh);
            setActiveFlipbook(fresh);
          }
        }}
        onOverwriteMine={() => {
          if (!pendingConflict) return;
          void handleUpdateFlipbook(pendingConflict.draft, true);
        }}
      />

      {authModalMounted && (
        <Suspense fallback={null}>
          <AuthModal
            isOpen={authModalOpen}
            mode={authModalMode}
            onClose={() => setAuthModalOpen(false)}
            onSwitchMode={setAuthModalMode}
          />
        </Suspense>
      )}

      {publishingFlipbook && (
        <Suspense fallback={null}>
          <PublishModal
            flipbook={publishingFlipbook}
            isOpen={true}
            onClose={() => setPublishingFlipbook(null)}
            onFlipbookUpdated={(updated) => {
              updateFlipbooksCache((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
              queryClient.setQueryData(queryKeys.ebooks.detail(updated.id), updated);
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
    </FeedbackProvider>
  );
}

export default App;
