import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Show, UserButton, useUser } from '@clerk/react';
import {
  Sparkles,
  Upload,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  LogIn,
  LayoutDashboard,
  CreditCard,
  Building2,
  UserCog,
  ShieldCheck,
  BookOpen
} from 'lucide-react';
import type { User } from '../../types';
import type { AuthModalMode } from '../../types/auth.types';
import { useAccessControl } from '../../hooks/useAccessControl';
import { Button } from '../ui/Button';
import { BrandLogo } from '../ui/BrandLogo';
import { cn } from '../../utils/cn';

export type NavbarViewTarget = 'landing' | 'dashboard' | '3d-book' | 'pricing' | 'billing' | 'account';

export interface NavbarProps {
  currentView?: string;
  onNavigate: (view: NavbarViewTarget) => void;
  onUploadClick: () => void;
  onOpenAuth?: (mode: AuthModalMode) => void;
  user?: User | null;
  className?: string;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentView = 'landing',
  onNavigate,
  onUploadClick,
  onOpenAuth,
  className
}) => {
  const { user: clerkUser } = useUser();
  const { isSignedIn, plan, role, activeOrg, canGenerate, canCreateOrg } = useAccessControl();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [hoveredNav, setHoveredNav] = useState<string | null>(null);
  const [activeAnchor, setActiveAnchor] = useState<string | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMobileMenuOpen(false);
        setIsUserMenuOpen(false);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, []);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 14);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (currentView !== 'landing' || typeof IntersectionObserver === 'undefined') {
      setActiveAnchor(null);
      return;
    }
    const sectionIds = ['showcase', 'features', 'how-it-works', 'security', 'pricing'];
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target?.id) {
          setActiveAnchor(visible[0].target.id);
        }
      },
      { rootMargin: '-22% 0px -55% 0px', threshold: [0.1, 0.35] }
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [currentView]);

  const navLinks: Array<{ id: NavbarViewTarget | string; label: string; anchorId?: string }> =
    currentView === 'landing'
      ? [
          { id: 'anchor-showcase', label: 'Showcase', anchorId: 'showcase' },
          { id: 'anchor-features', label: 'Features', anchorId: 'features' },
          { id: 'anchor-how-it-works', label: 'How It Works', anchorId: 'how-it-works' },
          { id: 'anchor-security', label: 'Security', anchorId: 'security' },
          { id: 'anchor-pricing', label: 'Pricing', anchorId: 'pricing' },
          { id: '3d-book' as const, label: '3D Studio' }
        ]
      : [
          { id: 'landing' as const, label: 'Home' },
          { id: '3d-book' as const, label: '3D Studio' },
          ...(isSignedIn ? [{ id: 'dashboard' as const, label: 'My Flipbooks' }] : []),
          ...(isSignedIn ? [{ id: 'billing' as const, label: 'Billing' }] : []),
          { id: 'pricing' as const, label: 'Pricing' }
        ];

  const handleNav = (viewId: string, anchorId?: string) => {
    setIsMobileMenuOpen(false);
    setIsUserMenuOpen(false);
    if (anchorId) {
      if (currentView !== 'landing') {
        onNavigate('landing');
        setTimeout(() => {
          document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth' });
        }, 60);
      } else {
        document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth' });
      }
      return;
    }
    if (
      viewId === 'landing' ||
      viewId === 'dashboard' ||
      viewId === '3d-book' ||
      viewId === 'pricing' ||
      viewId === 'billing' ||
      viewId === 'account'
    ) {
      onNavigate(viewId);
    }
  };

  const displayName = clerkUser?.fullName || clerkUser?.firstName || 'Member';

  return (
    <header
      className={cn(
        'sticky top-0 z-40 w-full transition-all duration-200',
        isScrolled
          ? 'bg-[#FFFFFF]/95 backdrop-blur-md border-b border-slate-200/90 shadow-[0_6px_24px_rgb(15,23,42,0.06)]'
          : 'bg-[#FFFFFF]/88 backdrop-blur-md border-b border-slate-200/75',
        className
      )}
    >
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 xl:px-10">
        <nav
          aria-label="Primary Navigation"
          className="h-[68px] flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-5 xl:gap-7 shrink-0">
            <div className="shrink-0">
              <BrandLogo size="md" onClick={() => handleNav('landing')} />
            </div>

            <div
              onMouseLeave={() => setHoveredNav(null)}
              className="hidden xl:flex items-center gap-1 shrink-0"
            >
              {navLinks.map((link) => {
                const isActive = link.anchorId
                  ? activeAnchor === link.anchorId
                  : currentView === link.id;
                const isHovered = hoveredNav === link.id;
                return (
                  <button
                    key={link.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onMouseEnter={() => setHoveredNav(link.id)}
                    onClick={() => handleNav(link.id, link.anchorId)}
                    className={cn(
                      'relative px-3 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                      isActive
                        ? 'text-[#0145F2] font-bold'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    )}
                  >
                    {isHovered && !isActive && (
                      <motion.span
                        layoutId="flipverse-nav-hover"
                        transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                        className="absolute inset-0 rounded-lg bg-[#EDF1F5]"
                      />
                    )}
                    {isActive && (
                      <motion.span
                        layoutId="flipverse-nav-active"
                        transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                        className="absolute inset-0 rounded-lg bg-[#EEF3FF] border border-[#D6E2FF]"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-1.5">
                      {link.id === '3d-book' && (
                        <Sparkles className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />
                      )}
                      <span>{link.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {isSignedIn && currentView === 'landing' && (
              <button
                type="button"
                onClick={() => handleNav('dashboard')}
                className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 min-h-10 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 hover:border-[#D6E2FF] text-xs font-bold text-[#0F172A] hover:text-[#0145F2] whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
              >
                <BookOpen className="w-3.5 h-3.5 text-[#0145F2] shrink-0" />
                <span>My Flipbooks</span>
              </button>
            )}

            {(!isSignedIn || canGenerate) && currentView !== 'dashboard' && (
              <button
                type="button"
                onClick={onUploadClick}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-10 rounded-lg bg-[#0145F2] hover:bg-[#0037C8] active:scale-[0.98] text-[#FFFFFF] text-xs font-bold whitespace-nowrap shrink-0 shadow-[0_6px_18px_rgba(1,69,242,0.24)] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2] focus-visible:ring-offset-2"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" />
                <span>Upload PDF</span>
              </button>
            )}

            <Show when="signed-in">
              <div className="hidden lg:block h-5 w-px bg-slate-200/90 mx-0.5" aria-hidden="true" />
              <div ref={userMenuRef} className="relative flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsUserMenuOpen((prev) => !prev)}
                  aria-expanded={isUserMenuOpen}
                  aria-haspopup="menu"
                  title="Workspace & Account Menu"
                  className={cn(
                    'hidden lg:inline-flex items-center gap-2 pl-2.5 pr-2.5 py-1.5 min-h-10 rounded-lg border text-xs font-semibold transition whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                    isUserMenuOpen
                      ? 'bg-[#EEF3FF] border-[#D6E2FF] text-[#0145F2]'
                      : 'bg-[#EDF1F5]/75 hover:bg-[#EDF1F5] border-slate-200/80 text-[#0F172A]'
                  )}
                >
                  <ShieldCheck className="w-4 h-4 text-[#0145F2] shrink-0" />
                  <span className="max-w-[140px] truncate font-bold">{displayName}</span>
                  <ChevronDown
                    className={cn(
                      'w-3.5 h-3.5 text-[#64748B] transition-transform duration-150',
                      isUserMenuOpen && 'rotate-180 text-[#0145F2]'
                    )}
                  />
                </button>

                <AnimatePresence>
                  {isUserMenuOpen && (
                    <motion.div
                      role="menu"
                      initial={{ opacity: 0, y: 6, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.98 }}
                      transition={{ duration: 0.15, ease: 'easeOut' }}
                      className="hidden lg:block absolute right-0 top-[calc(100%+10px)] w-64 rounded-lg bg-[#FFFFFF] border border-slate-200/90 shadow-[0_16px_40px_rgba(15,23,42,0.12)] p-2 z-50"
                    >
                      <div className="px-3 py-2 mb-1 rounded-lg bg-[#EDF1F5] border border-slate-200/80">
                        <div className="text-xs font-extrabold text-[#0F172A] truncate">
                          {displayName}
                        </div>
                        <div className="text-[11px] font-semibold text-[#475569] uppercase tracking-wider mt-0.5">
                          {activeOrg ? `${activeOrg.orgName} · ${activeOrg.role}` : `${plan} Plan · ${role || 'viewer'}`}
                        </div>
                      </div>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('dashboard')}
                        className="w-full min-h-10 flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F172A] hover:bg-[#EEF3FF] hover:text-[#0145F2] transition text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                      >
                        <LayoutDashboard className="w-4 h-4 text-[#0145F2] shrink-0" />
                        <span>Workspace Dashboard</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('3d-book')}
                        className="w-full min-h-10 flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F172A] hover:bg-[#EEF3FF] hover:text-[#0145F2] transition text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                      >
                        <Sparkles className="w-4 h-4 text-[#0145F2] shrink-0" />
                        <span>3D Physics Studio</span>
                      </button>

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('billing')}
                        className="w-full min-h-10 flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F172A] hover:bg-[#EEF3FF] hover:text-[#0145F2] transition text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                      >
                        <CreditCard className="w-4 h-4 text-[#0145F2] shrink-0" />
                        <span>Billing &amp; Plan</span>
                      </button>

                      {canCreateOrg && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => handleNav('dashboard')}
                          className="w-full min-h-10 flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F172A] hover:bg-[#EEF3FF] hover:text-[#0145F2] transition text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                        >
                          <Building2 className="w-4 h-4 text-[#0145F2] shrink-0" />
                          <span>Organizations</span>
                        </button>
                      )}

                      <div className="my-1.5 border-t border-slate-200/80" />

                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleNav('account')}
                        className="w-full min-h-10 flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#475569] hover:bg-[#EEF3FF] hover:text-[#0145F2] transition text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                      >
                        <UserCog className="w-4 h-4 text-[#0145F2] shrink-0" />
                        <span>Account &amp; Privacy</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>

                <UserButton
                  appearance={{
                    elements: {
                      avatarBox:
                        'w-8 h-8 rounded-lg ring-1 ring-slate-200 hover:ring-[#0145F2] transition shrink-0'
                    }
                  }}
                />
              </div>
            </Show>

            <Show when="signed-out">
              <div className="hidden sm:flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onOpenAuth?.('signin')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-10 rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 text-xs font-bold text-[#0F172A] hover:text-[#0145F2] whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                >
                  <LogIn className="w-3.5 h-3.5 text-[#0145F2]" />
                  <span>Sign In</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth?.('signup')}
                  className="inline-flex items-center px-3.5 py-2 min-h-10 rounded-lg bg-[#EEF3FF] hover:bg-[#0145F2] border border-[#D6E2FF] text-[#0145F2] hover:text-[#FFFFFF] text-xs font-bold whitespace-nowrap transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
                >
                  Get Started
                </button>
              </div>
            </Show>

            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              className="xl:hidden min-w-[44px] min-h-[44px] p-2 inline-flex items-center justify-center text-[#475569] hover:text-[#0F172A] rounded-lg bg-[#EDF1F5] hover:bg-[#EEF3FF] border border-slate-200/80 transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]"
              aria-label="Toggle Navigation"
              aria-expanded={isMobileMenuOpen}
            >
              {isMobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </nav>

        <AnimatePresence>
          {isMobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="xl:hidden pb-4 pt-2 border-t border-slate-200/80 space-y-1.5"
            >
              {navLinks.map((link) => {
                const isActive = link.anchorId
                  ? activeAnchor === link.anchorId
                  : currentView === link.id;
                return (
                  <button
                    key={link.id}
                    type="button"
                    onClick={() => handleNav(link.id, link.anchorId)}
                    className={cn(
                      'w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-lg text-left text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0145F2]',
                      isActive
                        ? 'bg-[#EEF3FF] border border-[#D6E2FF] text-[#0145F2] font-bold'
                        : 'text-[#475569] hover:bg-[#EDF1F5] hover:text-[#0F172A]'
                    )}
                  >
                    <span className="flex items-center gap-2">
                      {link.id === '3d-book' && <Sparkles className="w-4 h-4 text-[#0145F2]" />}
                      <span>{link.label}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#64748B]" />
                  </button>
                );
              })}

              <Show when="signed-in">
                <div className="pt-2 mt-2 border-t border-slate-200/80 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => handleNav('dashboard')}
                    className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-lg text-left text-sm font-semibold text-[#0F172A] hover:bg-[#EDF1F5] transition"
                  >
                    <span className="flex items-center gap-2">
                      <LayoutDashboard className="w-4 h-4 text-[#0145F2]" />
                      <span>Workspace Dashboard</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#64748B]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('billing')}
                    className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-lg text-left text-sm font-semibold text-[#0F172A] hover:bg-[#EDF1F5] transition"
                  >
                    <span className="flex items-center gap-2">
                      <CreditCard className="w-4 h-4 text-[#0145F2]" />
                      <span>Billing &amp; Plan</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#64748B]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNav('account')}
                    className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-lg text-left text-sm font-semibold text-[#0F172A] hover:bg-[#EDF1F5] transition"
                  >
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#0145F2]" />
                      <span>{displayName}</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#64748B]" />
                  </button>
                </div>
              </Show>

              <Show when="signed-out">
                <div className="pt-2 grid grid-cols-2 gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-lg min-h-11"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      onOpenAuth?.('signin');
                    }}
                  >
                    Sign In
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    className="rounded-lg min-h-11"
                    onClick={() => {
                      setIsMobileMenuOpen(false);
                      onOpenAuth?.('signup');
                    }}
                  >
                    Get Started
                  </Button>
                </div>
              </Show>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </header>
  );
};
